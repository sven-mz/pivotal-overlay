import db from './schema';

/** For queries that name matches: the matches `m` with their teams, and "Alpha vs Beta" from that. */
export const withTeams='matches m JOIN teams a ON a.id=m.team1_id JOIN teams b ON b.id=m.team2_id',title="a.name||' vs '||b.name";

type Status='live';
/** With `status`, only while the match has it. */
export const matchExists=(match:unknown,status:Status|null=null)=>
  !!db.prepare('SELECT 1 FROM matches WHERE id=? AND (? IS NULL OR status=?)').get(match,status,status);
export const matchName=(match:string,status:Status|null=null)=>
  db.prepare(`SELECT ${title} FROM ${withTeams} WHERE m.id=? AND (? IS NULL OR m.status=?)`).pluck().get(match,status,status) as string|undefined;
