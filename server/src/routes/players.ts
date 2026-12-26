import { Router, Request, Response } from 'express';
import db from '../database/schema';
import { changedError, changedSince, deleteError, goneError } from '../database/changed';
import { answerBulk, BadRow, diff, type Plan } from '../database/bulk';
import { liveMatches } from '../onAir';
import { dropUploads, imageError, imagesFit } from '../database/uploads';
import { playback } from '../recorder';

const router = Router();

function validCamera(value: unknown) {
  if (!value) return true;
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}

const cameraError = 'Use an HTTP(S) camera URL without credentials.';
const isSteam = (v: unknown) => typeof v === 'string' && /^765611\d{11}$/.test(v);
const steamError = 'A Steam ID has 17 digits and starts with 765611.';
const country = (v: unknown) => typeof v === 'string' && v.trim().slice(0, 64) || null;
/** The fields of the form that every save writes, in the order of both queries. */
const basics = ({ steam_id, first_name, last_name, nickname, picture_url, team_id }: Record<string, any>) =>
  [steam_id, first_name || '', last_name || '', nickname.trim(), picture_url || null, team_id || null];
function saveFailed(res: Response, error: any, action: 'create' | 'update') {
  if (error.message?.includes('UNIQUE constraint failed')) return res.status(409).json({ error: 'Player with this Steam ID already exists' });
  return res.status(500).json({ error: `Failed to ${action} player` });
}
const picture = (id: unknown) => db.prepare('SELECT picture_url FROM players WHERE id = ?').pluck().get(id);

type Known = { id: number; steam_id: string | null; team_id: number | null; team_name: string | null; is_coach: number; nickname: string };
const teamGone = (id: unknown) => !!id && !db.prepare('SELECT 1 FROM teams WHERE id = ?').get(id);
const teamError = 'This team no longer exists. Choose another one.';
/** What saving changes for a player in a live match, or undefined if nothing. Linking a new profile is no change. */
function liveChange(row: Known, body: { steam_id?: string; team_id?: unknown; is_coach?: unknown }) {
  const effects = [
    row.steam_id && (body.steam_id || '') !== row.steam_id && 'With another Steam ID the HUD loses the name, photo and camera of this player.',
    row.team_id && (Number(body.team_id) || null) !== row.team_id && 'With another team the line-ups on the HUD change.',
    'is_coach' in body && !!body.is_coach !== !!row.is_coach && (body.is_coach ? 'A coach is hidden from the HUD.' : 'The HUD shows this player again, because they are no longer a coach.'),
  ].filter(Boolean);
  const match = effects.length ? liveMatches()(row) : null;
  return match ? `This player is in the live match ${match}. ${effects.join(' ')}` : undefined;
}

// Get all players with team info
/** The invented players of a rehearsal, with negative ids, only show in its own match. */
router.get('/', (req: Request, res: Response) => {
  try {
    const players = db.prepare(`
      SELECT
        p.*,
        t.name as team_name,
        t.short_name as team_short_name
      FROM players p
      LEFT JOIN teams t ON p.team_id = t.id
      WHERE p.id>0 OR ?
      ORDER BY p.last_name, p.first_name
    `).all(Number(req.query.match===playback.id));
    const live = liveMatches();
    res.json((players as Known[]).map(p => ({ ...p, live: live(p) })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch players' });
  }
});

// Get single player
router.get('/:id', (req: Request, res: Response) => {
  try {
    const player = db.prepare(`
      SELECT
        p.*,
        t.name as team_name,
        t.short_name as team_short_name
      FROM players p
      LEFT JOIN teams t ON p.team_id = t.id
      WHERE p.id = ?
    `).get(req.params.id);

    if (!player) {
      return res.status(404).json({ error: 'Player not found' });
    }
    res.json(player);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch player' });
  }
});

/** Where a player stood shortly after the buy time, in every recorded round, and the maps to draw it on.
    `at` holds the position by seconds into the round. Rounds played again from a recording do not count twice. */
router.get('/:id/positions', (req: Request, res: Response) => {
  try {
    const player = db.prepare('SELECT steam_id FROM players WHERE id = ?').get(req.params.id) as {steam_id:string|null}|undefined;
    if (!player) return res.status(404).json({ error: 'Player not found' });
    const rows = db.prepare(`
      SELECT r.match_id AS match, r.map, r.n, json_extract(p.value,'$.side') AS side, json_extract(p.value,'$.positions') AS at
      FROM rounds r, json_each(r.data,'$.players') p
      WHERE json_extract(p.value,'$.steam') = ? AND json_extract(p.value,'$.positions') IS NOT NULL AND r.match_id <> ?
      ORDER BY r.match_id, r.map, r.n
    `).all(player.steam_id, playback.id) as {match:string;map:string;n:number;side:string;at:string}[];
    const maps = db.prepare(`SELECT name, display_name, radar_url, radar_lower_url, pos_x, pos_y, scale, threshold, zones
      FROM cs2_maps WHERE name IN (SELECT value FROM json_each(?)) ORDER BY display_name`).all(JSON.stringify(rows.map(r => r.map)));
    res.json({ maps, rounds: rows.map(r => ({ ...r, at: JSON.parse(r.at) })) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch positions' });
  }
});

// Create player
router.post('/', (req: Request, res: Response) => {
  try {
    if (!validCamera(req.body.camera_url)) return res.status(400).json({ error: cameraError });
    const { steam_id, nickname, picture_url, team_id } = req.body;

    if (!steam_id || !String(nickname ?? '').trim()) {
      return res.status(400).json({ error: 'Steam ID and nickname are required' });
    }

    if (!isSteam(steam_id)) return res.status(400).json({ error: steamError });
    if (!imagesFit(picture_url)) return res.status(400).json({ error: imageError });

    if (teamGone(team_id)) return res.status(400).json({ error: teamError });

    const result = db.prepare(`
      INSERT INTO players (steam_id, first_name, last_name, nickname, picture_url, team_id, camera_url, is_coach, country)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...basics(req.body), req.body.camera_url || null, Number(!!req.body.is_coach), country(req.body.country));

    const player = db.prepare('SELECT * FROM players WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json(player);
  } catch (error: any) {
    saveFailed(res, error, 'create');
  }
});

type Row = {steam_id?:string;nickname:string;first_name?:string;last_name?:string;country?:string;team_id?:number|null;is_coach?:boolean};
const text = (v: unknown, max: number) => v == null || (typeof v === 'string' && v.length <= max);
const full = (id: number) => db.prepare('SELECT p.*, t.name team_name FROM players p LEFT JOIN teams t ON t.id = p.team_id WHERE p.id = ?').get(id) as Known & Record<string, string>;
/** Creates or updates many players at once. Profiles are found by Steam ID. A profile without one is linked when its nickname
    is unique in the same team, or among all players when the row names no team. Without `overwrite`, names in existing profiles are kept. */
function saveAll(rows: Row[], overwrite: boolean): Plan {
  const plan: Plan = { created: 0, updated: 0, changes: [] }, seen = new Set<number>(), live = liveMatches();
  for (const r of rows) {
    const steam = r.steam_id || null, team = r.team_id || null, nickname = r.nickname.trim();
    let found = steam ? db.prepare('SELECT id FROM players WHERE steam_id=?').get(steam) as {id:number}|undefined : undefined;
    if (!found) {
      const all = overwrite && !team;
      const same = db.prepare(`SELECT id FROM players WHERE nickname=? COLLATE NOCASE AND id>0 ${all ? '' : 'AND team_id IS ?'}${steam ? ' AND steam_id IS NULL' : ''}`)
        .all(nickname, ...(all ? [] : [team])) as {id:number}[];
      if (same.length === 1) found = same[0];
      else if (same.length && !steam && overwrite) throw new BadRow(`${same.length} players are called ${nickname}. Add the team or the Steam ID. Nothing was saved.`);
    }
    const coach = typeof r.is_coach === 'boolean' ? Number(r.is_coach) : null;
    let id = found?.id;
    if (id !== undefined) {
      if (overwrite && seen.has(id)) throw new BadRow(nickname + ' is in the list twice. Nothing was saved.');
      const old = full(id), match = live(old);
      const set = (v?: string) => overwrite && v?.trim() ? v.trim() : null;
      db.prepare(`UPDATE players SET steam_id=COALESCE(steam_id,?), nickname=COALESCE(?,nickname), first_name=COALESCE(?,first_name),
        last_name=COALESCE(?,last_name), country=COALESCE(?,country), team_id=COALESCE(?,team_id), is_coach=COALESCE(?,is_coach),
        updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(steam, set(r.nickname), set(r.first_name), set(r.last_name), set(r.country), team, coach, id);
      plan.updated++;
      const now = full(id), text = diff([['nickname', old.nickname, now.nickname], ['first name', old.first_name, now.first_name], ['last name', old.last_name, now.last_name],
        ['Steam ID', old.steam_id, now.steam_id], ['country', old.country, now.country], ['team', old.team_name, now.team_name],
        ['coach', old.is_coach ? 'yes' : 'no', now.is_coach ? 'yes' : 'no']]);
      if (text) plan.changes.push(`${old.nickname}${match ? ', in a live match' : ''}: ${text}`);
    } else {
      id = Number(db.prepare('INSERT INTO players (steam_id,nickname,first_name,last_name,country,team_id,is_coach) VALUES (?,?,?,?,?,?,?)')
        .run(steam, nickname, r.first_name?.trim() || '', r.last_name?.trim() || '', r.country?.trim() || null, team, coach ?? 0).lastInsertRowid);
      plan.created++;
    }
    seen.add(id);
  }
  return plan;
}
router.post('/bulk', (req: Request, res: Response) => {
  const rows = req.body?.players as Row[];
  if (!Array.isArray(rows) || !rows.length || rows.length > 300) return res.status(400).json({ error: 'Send 1 to 300 players.' });
  const teams = new Set(db.prepare('SELECT id FROM teams').pluck().all());
  const bad = rows.findIndex(r => !r || typeof r.nickname !== 'string' || !r.nickname.trim() || r.nickname.length > 64 ||
    (r.steam_id && !isSteam(r.steam_id)) || (r.team_id && !teams.has(r.team_id)) ||
    ![r.first_name, r.last_name, r.country].every(v => text(v, 64)));
  if (bad >= 0) return res.status(400).json({ error: 'Check nickname, Steam ID and team of player ' + (bad + 1) + '. Nothing was saved.' });
  const ids = rows.map(r => r.steam_id).filter(Boolean);
  if (new Set(ids).size !== ids.length) return res.status(400).json({ error: 'A Steam ID appears twice. Nothing was saved.' });
  return answerBulk(req, res, () => saveAll(rows, req.body.overwrite === true), 'player');
});

// Update player
router.put('/:id', (req: Request, res: Response) => {
  try {
    if (!validCamera(req.body.camera_url)) return res.status(400).json({ error: cameraError });
    const { steam_id, nickname, picture_url, team_id } = req.body;

    if (!imagesFit(picture_url)) return res.status(400).json({ error: imageError });
    const row = db.prepare('SELECT * FROM players WHERE id = ?').get(req.params.id) as Known | undefined;
    if (!row) return res.status(404).json(goneError('player'));
    if (changedSince(row, req.body.was)) return res.status(409).json(changedError);
    // An ID from before this check may stay until somebody corrects it.
    if (steam_id && steam_id !== row.steam_id && !isSteam(steam_id)) return res.status(400).json({ error: steamError });
    if (!String(nickname ?? '').trim()) return res.status(400).json({ error: 'Enter a nickname.' });
    if (teamGone(team_id)) return res.status(400).json({ error: teamError });
    const question = req.body.live !== true && liveChange(row, req.body);
    // Scripts send no `live` and are not asked.
    if (question && 'live' in req.body) return res.status(409).json({ error: question, live: true });
    const before = picture(req.params.id);

    db.prepare(`
      UPDATE players
      SET steam_id = NULLIF(?, ''), first_name = ?, last_name = ?, nickname = ?,
          picture_url = ?, team_id = ?, camera_url = CASE WHEN ? THEN ? ELSE camera_url END,
          is_coach = COALESCE(?, is_coach), country = CASE WHEN ? THEN ? ELSE country END, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(...basics(req.body), Number("camera_url" in req.body), req.body.camera_url || null,
      "is_coach" in req.body ? Number(!!req.body.is_coach) : null,
      Number('country' in req.body), country(req.body.country), req.params.id);
    dropUploads(db, [before]);

    const player = db.prepare('SELECT * FROM players WHERE id = ?').get(req.params.id);
    res.json(player);
  } catch (error: any) {
    saveFailed(res, error, 'update');
  }
});

// Delete player
router.delete('/:id', (req: Request, res: Response) => {
  try {
    const row = db.prepare('SELECT p.*, t.name team_name FROM players p LEFT JOIN teams t ON t.id = p.team_id WHERE p.id = ?').get(req.params.id) as Known | undefined;
    if (!row) return res.status(404).json(goneError('player'));
    if (changedSince({ ...row, live: liveMatches()(row) }, req.body?.was)) return res.status(409).json(deleteError);
    const before = picture(req.params.id);
    db.prepare('DELETE FROM players WHERE id = ?').run(req.params.id);
    dropUploads(db, [before]);
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete player' });
  }
});

export default router;
