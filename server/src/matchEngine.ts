import db from './database/schema';

interface MapState {
  name: string;
  phase: string;
  round: number;
  team_ct: { score: number };
  team_t: { score: number };
}

export function validMap(map: MapState) {
  return typeof map?.name === 'string' && map.name.length > 0 && map.name.length <= 128 &&
    ['warmup','live','intermission','timeout_ct','timeout_t','gameover'].includes(map.phase) &&
    [map.round, map.team_ct?.score, map.team_t?.score].every(n => Number.isSafeInteger(n) && n >= 0);
}

// GSI round indexes start at zero. Each new overtime continues on the
// sides that ended the previous period, swapping only at its midpoint.
export function switched(round: number, regulation: number, ot: number) {
  if (round < regulation) return round >= regulation / 2;
  const half = Math.floor((round - regulation) / ot);
  return half % 4 === 0 || half % 4 === 3;
}

// The round being played. CS2 can raise the index while a round is over, before or after
// the score and before players change sides.
const playing = new Map<string, {map:string, round:number}>();
function roundOf(id: string, map: MapState, phase?: string) {
  const done = map.team_ct.score + map.team_t.score;
  if (map.phase === 'gameover') return Math.max(0, done - 1);
  if (phase !== 'over' && (map.phase !== 'intermission' || phase === 'freezetime')) {
    playing.set(id, {map:map.name, round:map.round});
    return map.round;
  }
  const last = playing.get(id);
  return last?.map === map.name && (last.round === done || last.round === done - 1) ? last.round : Math.max(0, done - 1);
}

// Maps whose result was removed. CS2 keeps sending the old result until the map starts again.
const removed = new Set<string>();
// Matches whose last packet looked like the restart after a knife round. One such packet alone can be late data.
const restarting = new Set<string>();

/** A lower score that keeps coming, which is a round restored from a backup. One that comes and goes is late data of a second CS2. */
const lower = new Map<string, {map:string, since:number, last:number, packets:number}>();
const RESTORED = 3000;
function wentBack(id: string, map: string, now: number) {
  const old = lower.get(id);
  // CS2 repeats its state every second, so a longer gap says that the one before was something else.
  const seen = old?.map === map && now - old.last < 5000 ? {...old, last:now, packets:old.packets+1} : {map, since:now, last:now, packets:1};
  lower.set(id, seen);
  return seen.packets >= 3 && now - seen.since >= RESTORED;
}
// Rounds that a restore took away. A new server starts at 0:0 before the backup is loaded, so they may be needed again.
type Taken = {n:number, data:string, track:Buffer|null};
const taken = new Map<string, Map<number, Taken>>();
function takeRounds(id: string, map: string, after: number) {
  const rows = db.prepare('SELECT r.n, r.data, t.data AS track FROM rounds r LEFT JOIN tracks t USING(match_id,map,n) WHERE match_id=? AND map=? AND n>?')
    .all(id, map, after) as Taken[];
  const key = id+'/'+map, kept = taken.get(key) ?? new Map<number, Taken>();
  for (const row of rows) kept.set(row.n, row);
  taken.set(key, kept);
  db.prepare('DELETE FROM rounds WHERE match_id=? AND map=? AND n>?').run(id, map, after);
}
function returnRounds(id: string, map: string, upTo: number) {
  for (const {n, data, track} of taken.get(id+'/'+map)?.values() ?? []) {
    if (n > upTo || !db.prepare('INSERT OR IGNORE INTO rounds VALUES (?,?,?,?)').run(id, map, n, data).changes) continue;
    if (track) db.prepare('INSERT OR REPLACE INTO tracks VALUES (?,?,?,?)').run(id, map, n, track);
  }
}

const winsNeeded = (format: string) => format === 'BO1' ? 1 : format === 'BO3' ? 2 : 3;

type Row = {id:number, map_id:number|null, name:string|null, display_name:string|null, veto_type:string|null, veto_team:number|null, status:string,
  team1_started_as:string|null, team1_score:number, team2_score:number, winner_team:number|null, map_number:number|null};
/** The maps of a match in the order they are played. */
const rowsOf = (id: string) => db.prepare(`SELECT mm.*, c.name, c.display_name FROM match_maps mm LEFT JOIN cs2_maps c ON c.id=mm.map_id
  WHERE match_id=? ORDER BY map_number IS NULL, map_number, veto_number`).all(id) as Row[];
/** The map that takes the game data. */
function activeOf(rows: Row[]) {
  const playable = rows.filter(r => r.veto_type !== 'ban');
  const scheduled = playable.filter(r => r.veto_type || r.map_number != null || r.name);
  return scheduled.find(r => r.status === 'live') ?? scheduled.find(r => r.status === 'upcoming')
    ?? playable.find(r => !r.name && !r.veto_type && r.status === 'upcoming');
}
/** The map that was finished last, unless a later one has begun. */
const lastDone = (rows: Row[]) => {
  const last = rows.filter(r => r.veto_type !== 'ban' && r.status !== 'upcoming').pop();
  return last?.status === 'completed' && last.name ? last : undefined;
};
const titled = (name: string) => db.prepare('SELECT display_name FROM cs2_maps WHERE name=?').pluck().get(name) as string|undefined ?? name.replace(/^de_/, '');

/** Why the data of a map was ignored, where the operator can solve it with one button. `urgent` when it is not just a warmup or somebody practising. */
export type Wrong = {kind:'other'|'again', map:string, name:string, text:string, urgent:boolean};
export function mismatch(id: string, map: MapState): Wrong|undefined {
  if (map.phase === 'gameover') return;
  const rows = rowsOf(id), name = titled(map.name), done = lastDone(rows), played = map.phase !== 'warmup';
  if (done?.name === map.name) return played ? {kind:'again', map:map.name, name, urgent:map.round > 0,
    text:name+' is played again, but it already has a result.'} : undefined;
  if (rows.some(r => r.name === map.name && r.status !== 'upcoming') ||
    (db.prepare('SELECT status FROM matches WHERE id=?').pluck().get(id)) === 'completed') return;
  const next = activeOf(rows);
  if (next?.status !== 'upcoming' || !next.name || next.name === map.name) return;
  return {kind:'other', map:map.name, name, urgent:played, text:'CS2 has '+name+' loaded, but '+titled(next.name)+' is next in the veto.'};
}

/** Puts a map in the place of the next one, because CS2 plays it. Throws with a message for the operator. */
export const playInstead = db.transaction((id: string, name: string) => {
  const rows = rowsOf(id), next = activeOf(rows), other = rows.find(r => r.name === name);
  if (next?.status !== 'upcoming' || !next.name) throw Error('A map of this match is already being played.');
  if (other?.id === next.id) return;
  if (other && other.status !== 'upcoming') throw Error('This map was already played.');
  const set = db.prepare('UPDATE match_maps SET map_id=?, veto_type=?, veto_team=?, team1_started_as=?, updated_at=CURRENT_TIMESTAMP WHERE id=?');
  const write = (row: Row, from: Row) => set.run(from.map_id, from.veto_type, from.veto_team, from.team1_started_as, row.id);
  // Two maps in the wrong order change places with all that belongs to them.
  if (other && other.veto_type !== 'ban') { write(next, other); write(other, next); return; }
  if (!other) db.prepare('INSERT OR IGNORE INTO cs2_maps (name,display_name,in_active_pool) VALUES (?,?,0)').run(name, titled(name));
  // No map may be in the veto twice, so a banned one takes the map that is not played.
  const map_id = other?.map_id ?? db.prepare('SELECT id FROM cs2_maps WHERE name=?').pluck().get(name) as number;
  if (other) write(other, {...other, map_id:next.map_id});
  write(next, {...next, map_id});
});

/** Opens the map that was finished last again, at the score before its last round. CS2 then sets the score itself. */
export const reopen = db.transaction((id: string, rowId: number) => {
  const row = lastDone(rowsOf(id));
  if (!row || row.id !== rowId) throw Error('Only the map that was finished last can be opened again.');
  const a = Math.max(0, row.team1_score - (row.winner_team === 1 ? 1 : 0)), b = Math.max(0, row.team2_score - (row.winner_team === 2 ? 1 : 0));
  db.prepare("UPDATE match_maps SET status='live', team1_score=?, team2_score=?, winner_team=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?").run(a, b, row.id);
  db.prepare("UPDATE matches SET status='live', updated_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
  db.prepare('DELETE FROM results WHERE match_id=?').run(id);
  takeRounds(id, row.name!, a+b);
  lower.delete(id);
  // Until the round is loaded CS2 still says that the map is over.
  removed.add(id+'/'+row.name);
});

export const applyMap = db.transaction((id: string, map: MapState, phase?: string, now = Date.now()) => {
  if (map.phase !== 'gameover') removed.delete(id+'/'+map.name);
  else if (removed.has(id+'/'+map.name)) return null;
  const match = db.prepare(`SELECT m.status, m.format, coalesce(m.rules_rounds,t.max_regulation_rounds) AS regulation,
    coalesce(m.rules_overtime,t.overtime_rounds_per_side) AS ot, coalesce(m.rules_rounds/2+1,t.rounds_to_win) AS target
    FROM matches m LEFT JOIN tournaments tour ON tour.id=m.tournament_id LEFT JOIN rulesets t ON t.id=tour.ruleset_id WHERE m.id=?`).get(id) as
    {status:string, format:string, regulation:number, ot:number, target:number} | undefined;
  if (!match || match.status === 'completed') return null;

  const rows = rowsOf(id);
  if (rows.some(r => r.name === map.name && (r.status === 'completed' || r.veto_type === 'ban'))) return null;
  const playable = rows.filter(r => r.veto_type !== 'ban');
  const active = activeOf(rows);
  if (!active || (active.name && active.name !== map.name)) return null;

  const regulation = match.regulation || 24;
  const ot = match.ot || 3;
  const ct = map.team_ct.score, t = map.team_t.score;
  const final = map.phase === 'gameover';
  const round = roundOf(id, map, phase);
  const side = (active.team1_started_as === 'T') !== switched(round, regulation, ot) ? 'T' : 'CT';
  if (map.phase === 'warmup') return active.status === 'live' ? null : side;
  const [a,b] = side === 'CT' ? [ct,t] : [t,ct];
  // A knife round counts as a round until the match starts again at 0:0. Any other lower score has to last.
  const again = !final && active.status === 'live' && a+b === 0 && map.round === 0 && active.team1_score + active.team2_score === 1;
  const restarted = again && restarting.has(id);
  if (again) restarting.add(id); else restarting.delete(id);
  const before = active.team1_score + active.team2_score, back = a+b < before && !restarted;
  if (back && (final || active.status !== 'live' || !wentBack(id, map.name, now))) return null;
  lower.delete(id);
  if (back) takeRounds(id, map.name, a+b);
  // In a normal round the score only rises when it is over.
  else if (active.status === 'live' && a+b > before && (a+b > before+1 || phase === 'freezetime')) returnRounds(id, map.name, a+b);
  if (!final && active.status === 'live' && a === active.team1_score && b === active.team2_score) return side;
  if (final) {
    const target = a+b <= regulation ? match.target || regulation/2+1 :
      regulation/2 + Math.floor((a+b-regulation-1)/(2*ot))*ot + ot + 1;
    if (Math.max(a,b) !== target || Math.abs(a-b) < 2) return null;
  }

  if (!active.name) {
    db.prepare('INSERT OR IGNORE INTO cs2_maps (name,display_name,in_active_pool) VALUES (?,?,0)')
      .run(map.name, map.name.replace(/^de_/, ''));
  }
  // A map whose result was removed starts again, so its old rounds must not count for the new ones.
  if ((active.status === 'upcoming' || restarted) && !final && a+b === 0) {
    taken.delete(id+'/'+map.name);
    db.prepare('DELETE FROM rounds WHERE match_id=? AND map=?').run(id, map.name);
  }
  const winner = final ? (a>b ? 1 : 2) : null;
  db.prepare(`UPDATE match_maps SET map_id=(SELECT id FROM cs2_maps WHERE name=?),
    status=?, team1_score=?, team2_score=?, winner_team=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`)
    .run(map.name, final ? 'completed' : 'live', a, b, winner, active.id);
  const won = winner && 1 + playable.filter(r => r.status === 'completed' && r.winner_team === winner).length >= winsNeeded(match.format);
  if (won || match.status === 'upcoming') {
    db.prepare('UPDATE matches SET status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?')
      .run(won ? 'completed' : 'live', id);
  }
  return side;
});

/** Sets the result of a map by hand, or removes it when `winner` is null. The match status follows.
    Returns the name of the map. Throws with a message for the operator. */
export const setResult = db.transaction((id: string, rowId: number, winner: 1|2|null, a: number, b: number) => {
  const match = db.prepare('SELECT status, format FROM matches WHERE id=?').get(id) as {status:string, format:string};
  const row = db.prepare(`SELECT mm.status, mm.veto_type, c.name FROM match_maps mm LEFT JOIN cs2_maps c ON c.id=mm.map_id
    WHERE mm.id=? AND mm.match_id=?`).get(rowId, id) as {status:string, veto_type:string|null, name:string|null} | undefined;
  if (!row?.name || row.veto_type === 'ban') throw Error('Choose a map that is played and save the veto first.');
  if (!winner && row.status !== 'completed') throw Error('This map has no result.');
  // CS2 always fills the first open map. An open map before a played one would catch the game data of the later one.
  if (!winner) {
    const order = db.prepare(`SELECT id, status FROM match_maps WHERE match_id=? AND coalesce(veto_type,'')<>'ban'
      ORDER BY map_number IS NULL, map_number, veto_number`).all(id) as {id:number, status:string}[];
    if (order.slice(order.findIndex(r => r.id === rowId) + 1).some(r => r.status !== 'upcoming'))
      throw Error('Remove the results of later maps first.');
  }
  const decided = () => (db.prepare(`SELECT COUNT(*) FROM match_maps WHERE match_id=? AND status='completed' AND winner_team IS NOT NULL
    GROUP BY winner_team`).pluck().all(id) as number[]).some(n => n >= winsNeeded(match.format));
  const before = decided();
  db.prepare('UPDATE match_maps SET status=?, team1_score=?, team2_score=?, winner_team=?, updated_at=CURRENT_TIMESTAMP WHERE id=?')
    .run(winner ? 'completed' : 'upcoming', winner ? a : 0, winner ? b : 0, winner, rowId);
  // A match that was completed by hand stays completed. Only one that its maps had decided is opened again.
  const played = db.prepare("SELECT 1 FROM match_maps WHERE match_id=? AND status<>'upcoming'").get(id);
  const status = decided() ? 'completed' : before && match.status === 'completed' ? played ? 'live' : 'upcoming' : match.status;
  if (status !== match.status) db.prepare('UPDATE matches SET status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(status, id);
  if (winner) removed.delete(id+'/'+row.name);
  else removed.add(id+'/'+row.name);
  return row.name;
});
