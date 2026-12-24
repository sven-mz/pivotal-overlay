import db from './database/schema';
import { playback } from './recorder';

/** Steam IDs in the last game data of a match. The server fills this in, because it holds that data. */
export const game: { players: (match: string) => string[] } = { players: () => [] };

type Known = { steam_id: string | null; team_id: number | null };
const live = `FROM matches m JOIN teams a ON a.id = m.team1_id JOIN teams b ON b.id = m.team2_id WHERE m.status = 'live' AND m.id <> ?`;
/** The live matches of these events, for the operator, or null. */
export function liveIn(events: number[]) {
  const rows = db.prepare(`SELECT DISTINCT a.name || ' vs ' || b.name ${live} AND m.tournament_id IN (SELECT value FROM json_each(?)) ORDER BY 1`)
    .pluck().all(playback.id, JSON.stringify(events)) as string[];
  return rows.length ? rows.join(', ') : null;
}
/** The live matches that show this HUD, or null. Events whose template lost its folder show Pivotal One. */
export function liveWith(hud: number) {
  const rows = db.prepare(`SELECT DISTINCT a.name || ' vs ' || b.name ${live} AND coalesce(
    (SELECT t.hud_id FROM tournaments e JOIN hud_templates t ON t.hud_id = e.hud_id AND t.available = 1 WHERE e.id = m.tournament_id),
    (SELECT id FROM huds WHERE slug = 'pivotal-one')) = ? ORDER BY 1`).pluck().all(playback.id, hud) as string[];
  return rows.length ? rows.join(', ') : null;
}
/** Tells for a player which live match they are in: on its server, or in one of its teams. */
export function liveMatches() {
  const rows = (db.prepare(`SELECT m.id, m.team1_id one, m.team2_id two, a.name || ' vs ' || b.name name ${live}`)
    .all(playback.id) as { id: string; one: number; two: number; name: string }[]).map(m => ({ ...m, on: new Set(game.players(m.id)) }));
  return (p: Known) => (rows.find(m => p.steam_id && m.on.has(p.steam_id)) ?? rows.find(m => p.team_id && [m.one, m.two].includes(p.team_id)))?.name ?? null;
}
