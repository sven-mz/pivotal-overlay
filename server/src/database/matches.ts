import db from './schema';

export const matchExists=(match:unknown)=>!!db.prepare('SELECT 1 FROM matches WHERE id=?').get(match);
/** "Alpha vs Beta", for texts about a match. With `status`, only while the match has it. */
export function matchName(match:string,status?:'live') {
  return db.prepare(`SELECT a.name||' vs '||b.name FROM matches m JOIN teams a ON a.id=m.team1_id JOIN teams b ON b.id=m.team2_id
    WHERE m.id=? AND (? IS NULL OR m.status=?)`).pluck().get(match,status??null,status??null) as string|undefined;
}
