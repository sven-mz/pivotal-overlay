import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../database/schema';
import { changedError, changedSince, goneError } from '../database/changed';
import { playback } from '../recorder';
import { matchExists } from '../database/matches';
import { hudSettings } from '../database/hudTemplates';
import { observerKeys } from '../observerKeys';

const router = Router();

// Stored in UTC, in the same format as CURRENT_TIMESTAMP. Undefined means invalid.
export function matchDate(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return undefined;
  const date = new Date(value);
  return isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 19).replace('T', ' ');
}

type Input = { date: string | null; team1: number; team2: number; event: number | null; format: string; ends: number };
/** What the form of a match sent, or why it cannot be saved like this. HTML forms send the ids as text. */
function readMatch({ team1_id, team2_id, tournament_id, format, match_date, decides_event }: Record<string, any>): Input | { error: string } {
  const date = matchDate(match_date), team1 = parseInt(team1_id, 10), team2 = parseInt(team2_id, 10);
  const event = tournament_id ? parseInt(tournament_id, 10) : null;
  if (date === undefined) return { error: 'Invalid match date' };
  if (isNaN(team1) || isNaN(team2)) return { error: 'Invalid team IDs' };
  if (team1 === team2) return { error: 'Team 1 and Team 2 must be different' };
  if (format && !['BO1', 'BO3', 'BO5'].includes(format)) return { error: 'Format must be BO1, BO3, or BO5' };
  if (event !== null && isNaN(event)) return { error: 'Invalid tournament ID' };
  return { date, team1, team2, event, format: format || 'BO3', ends: decides_event ? 1 : 0 };
}

const MATCH_SELECT = `
  SELECT
    m.*,
    t1.name as team1_name,
    t1.short_name as team1_short_name,
    t1.logo_url as team1_logo_url,
    t2.name as team2_name,
    t2.short_name as team2_short_name,
    t2.logo_url as team2_logo_url,
    tour.name as tournament_name,
    h.id hud_id,h.name hud_name,h.component hud_component,${hudSettings} hud_settings,
    coalesce(o.hidden,'[]') hud_hidden,
    rules.name ruleset_name,coalesce(m.rules_rounds,rules.max_regulation_rounds) max_regulation_rounds,
    coalesce(m.rules_overtime,rules.overtime_rounds_per_side) overtime_rounds_per_side,
    h.blocks_json as template_blocks_json
  FROM matches m
  JOIN teams t1 ON m.team1_id = t1.id
  JOIN teams t2 ON m.team2_id = t2.id
  LEFT JOIN tournaments tour ON m.tournament_id = tour.id
  LEFT JOIN huds h ON h.id=coalesce(
    (SELECT hud_id FROM hud_templates WHERE hud_id=tour.hud_id AND available=1),
    (SELECT id FROM huds WHERE slug='pivotal-one'))
  LEFT JOIN hud_options o ON o.hud_id=h.id
  LEFT JOIN rulesets rules ON rules.id=tour.ruleset_id
`;

/** What an event sets for its matches. Without an event the standard counts. */
const setupOf = (event: number | null) => db.prepare(`SELECT h.id hud, h.name hud_name,
    coalesce(r.max_regulation_rounds,24) rounds, coalesce(r.overtime_rounds_per_side,3) overtime,
    (SELECT group_concat(sponsor_id) FROM (SELECT sponsor_id FROM assignments WHERE tournament_id=tour.id ORDER BY sponsor_id)) sponsors
  FROM (SELECT ? id) e LEFT JOIN tournaments tour ON tour.id=e.id
  LEFT JOIN huds h ON h.id=coalesce(
    (SELECT hud_id FROM hud_templates WHERE hud_id=tour.hud_id AND available=1),
    (SELECT id FROM huds WHERE slug='pivotal-one'))
  LEFT JOIN rulesets r ON r.id=tour.ruleset_id`).get(event) as { hud: number; hud_name: string; rounds: number; overtime: number; sponsors: string | null };
/** What another event changes in a live match, or undefined if nothing. */
function eventChange(match: { tournament_id: number | null; rules_rounds: number | null; rules_overtime: number | null }, event: number | null) {
  const old = setupOf(match.tournament_id), next = setupOf(event);
  const effects = [
    old.hud !== next.hud && `Its HUD in OBS changes to ${next.hud_name}.`,
    ((match.rules_rounds ?? old.rounds) !== next.rounds || (match.rules_overtime ?? old.overtime) !== next.overtime)
      && `Then ${next.rounds} regulation rounds and ${next.overtime} overtime rounds per side count, so the present map may end at another score.`,
    old.sponsors !== next.sponsors && 'Its sponsors change too.',
  ].filter(Boolean);
  return effects.length ? 'This match is live. ' + effects.join(' ') : undefined;
}

// Get all matches with team info: live, then the next upcoming, then the latest completed
router.get('/', (_req: Request, res: Response) => {
  try {
    // Completed matches count from their last game data. Those without any use the planned date.
    const matches = db.prepare(`${MATCH_SELECT}
      WHERE m.id<>? ORDER BY CASE m.status WHEN 'live' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END,
        CASE WHEN m.status='upcoming' THEN m.match_date END,
        CASE WHEN m.status='completed' THEN coalesce(
          (SELECT json_extract(snapshot,'$.received')/1000 FROM results WHERE match_id=m.id),
          CAST(strftime('%s',coalesce(m.match_date,m.updated_at)) AS INTEGER)) END DESC,
        m.match_date DESC`).all(playback.id);
    res.json(matches);
  } catch (error: any) {
    console.error('Error fetching matches:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch matches' });
  }
});

// Get single match
router.get('/:id', (req: Request, res: Response) => {
  try {
    const match = db.prepare(`${MATCH_SELECT} WHERE m.id = ?`).get(req.params.id);

    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    res.json(match);
  } catch (error: any) {
    console.error('Error fetching match:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch match' });
  }
});

// Create match
router.post('/', (req: Request, res: Response) => {
  try {
    if (!req.body.team1_id || !req.body.team2_id) return res.status(400).json({ error: 'Team 1 and Team 2 are required' });
    const input = readMatch(req.body);
    if ('error' in input) return res.status(400).json(input);
    const matchId = uuidv4();

    db.prepare(`
      INSERT INTO matches (id, team1_id, team2_id, tournament_id, decides_event, format, match_date)
      VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))
    `).run(matchId, input.team1, input.team2, input.event, input.ends, input.format, input.date);

    // One veto step for each active map
    const poolCount = db.prepare('SELECT COUNT(*) FROM cs2_maps WHERE in_active_pool = 1').pluck().get() as number;
    if (poolCount > 0) {
      const insertMatchMap = db.prepare(`
        INSERT INTO match_maps (match_id, veto_number, status)
        VALUES (?, ?, 'upcoming')
      `);

      for (let i = 1; i <= poolCount; i++) {
        insertMatchMap.run(matchId, i);
      }
    }

    const match = db.prepare(`${MATCH_SELECT} WHERE m.id = ?`).get(matchId);

    res.status(201).json(match);
  } catch (error: any) {
    console.error('Error creating match:', error);
    const message = error.message || 'Failed to create match';
    res.status(500).json({ error: message });
  }
});

// Update match
router.put('/:id', (req: Request, res: Response) => {
  try {
    const { status } = req.body, input = readMatch(req.body);
    if ('error' in input) return res.status(400).json(input);
    if (status && !['upcoming', 'live', 'completed'].includes(status)) {
      return res.status(400).json({ error: 'Status must be upcoming, live, or completed' });
    }

    const current=db.prepare('SELECT * FROM matches WHERE id=?').get(req.params.id) as any;
    if(!current) return res.status(404).json(goneError('match'));
    if(changedSince(current,req.body.was)) return res.status(409).json(changedError);
    if(current.status!=='upcoming' && ((status==='upcoming'||(current.status==='completed' && status==='live'))||
       current.team1_id!==input.team1 || current.team2_id!==input.team2 || current.format!==input.format))
      return res.status(409).json({error:'Use Director recovery before resetting or changing a played series.'});
    // A result belongs to team 1 or team 2, so it would count for the wrong one.
    if((current.team1_id!==input.team1 || current.team2_id!==input.team2 || current.format!==input.format) &&
       db.prepare("SELECT 1 FROM match_maps WHERE match_id=? AND status<>'upcoming'").get(req.params.id))
      return res.status(409).json({error:'This match has map results. Remove them before you change the teams or the format.'});
    if (input.event !== current.tournament_id) {
      if (input.event && !db.prepare('SELECT 1 FROM tournaments WHERE id=?').get(input.event))
        return res.status(400).json({ error: 'This event no longer exists. Choose another one.' });
      const question = current.status === 'live' && req.body.live !== true && eventChange(current, input.event);
      if (question) return res.status(409).json({ error: question, live: true });
    }
    db.prepare(`
      UPDATE matches
      SET team1_id = ?, team2_id = ?, tournament_id = ?, decides_event = ?,
          format = ?, status = COALESCE(?, status), match_date = COALESCE(?, match_date), updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(input.team1, input.team2, input.event, input.ends, input.format, status || null, input.date, req.params.id);

    const match = db.prepare(`${MATCH_SELECT} WHERE m.id = ?`).get(req.params.id);

    res.json(match);
  } catch (error: any) {
    console.error('Error updating match:', error);
    res.status(500).json({ error: error.message || 'Failed to update match' });
  }
});

// Delete match
router.delete('/:id', (req: Request, res: Response) => {
  try {
    // `status` is what the page showed. A match that went live meanwhile stays until the operator has seen that.
    if (req.query.status !== undefined && req.query.status !== 'live' &&
        matchExists(req.params.id, 'live'))
      return res.status(409).json({ error: 'This match is live by now. Check it and delete it again.' });
    // Which station has its keys is deleted with it.
    observerKeys.leave(String(req.params.id));
    db.prepare('DELETE FROM matches WHERE id = ?').run(req.params.id);
    res.status(204).send();
  } catch (error: any) {
    console.error('Error deleting match:', error);
    res.status(500).json({ error: error.message || 'Failed to delete match' });
  }
});

export default router;
