import {matchExists} from './database/matches';
import db from './database/schema';
import {switched,type applyMap} from './matchEngine';
import {playback} from './recorder';
import {addRehearsal,rehearsal,removeRehearsal} from './rehearsal';

/* ---------- The copy of a match that a recording is played in ---------- */

export type GameMap=Parameters<typeof applyMap>[1];
type Row={id:number;map_id:number|null;status:string;team1_score:number;team2_score:number;winner_team:number|null};
/** How the match stands at a moment. `rounds` names the ones that were played by then. */
export type Standing={status:string;rows:Row[];rounds:Set<string>};
export type Round={map:string;n:number;data:string;track:Buffer|null};

const id=playback.id;
/** A match of the user, not the one that plays the recording. */
export const ownMatch=(match:unknown)=>typeof match==='string'&&match!==id&&matchExists(match);
export const removeCopy=()=>{db.prepare('DELETE FROM matches WHERE id=?').run(id);removeRehearsal();};

export const copyMatch=db.transaction((source:string)=>{
  removeCopy();
  if(source===rehearsal)return addRehearsal(id);
  db.prepare(`INSERT INTO matches(id,team1_id,team2_id,tournament_id,decides_event,format,match_date,rules_rounds,rules_overtime)
    SELECT ?,team1_id,team2_id,tournament_id,decides_event,format,match_date,rules_rounds,rules_overtime FROM matches WHERE id=?`).run(id,source);
});
/** The veto of the real match. Maps played before the recorded one keep their results. False when `first` is not in it. */
export const copyMaps=db.transaction((source:string,first:string)=>{
  const rows=db.prepare(`SELECT mm.id,mm.status,mm.veto_type,c.name FROM match_maps mm LEFT JOIN cs2_maps c ON c.id=mm.map_id
    WHERE match_id=? ORDER BY map_number IS NULL,map_number,veto_number`).all(source) as {id:number;status:string;veto_type:string|null;name:string|null}[];
  const at=rows.findIndex(r=>r.name===first&&r.veto_type!=='ban');
  if(at<0)return false;
  rows.forEach((r,i)=>{
    const kept=i<at&&r.status==='completed'&&r.veto_type!=='ban';
    db.prepare(`INSERT INTO match_maps(match_id,map_id,map_number,veto_number,veto_type,veto_team,team1_started_as,status,team1_score,team2_score,winner_team)
      SELECT ?,map_id,map_number,veto_number,veto_type,veto_team,team1_started_as,${kept?'status,team1_score,team2_score,winner_team':"'upcoming',0,0,NULL"}
      FROM match_maps WHERE id=?`).run(id,r.id);
    if(kept)db.prepare('INSERT OR IGNORE INTO rounds SELECT ?,map,n,data FROM rounds WHERE match_id=? AND map=?').run(id,source,r.name);
    if(kept)db.prepare('INSERT OR IGNORE INTO tracks SELECT ?,map,n,data FROM tracks WHERE match_id=? AND map=?').run(id,source,r.name);
  });
  return true;
});
/** Without a fitting veto the maps are taken from the recording. Known players show which side team 1 is on. */
export function addMap(map:GameMap,players:unknown){
  const known=db.prepare(`SELECT p.team_id=m.team1_id FROM players p JOIN matches m ON m.id=? AND p.team_id IN (m.team1_id,m.team2_id) WHERE p.steam_id=?`).pluck();
  let ct=0;
  for(const [steam,p] of Object.entries((players??{}) as Record<string,{team?:string}|null>)){
    const first=known.get(id,steam) as number|undefined;
    if(first!==undefined&&(p?.team==='CT'||p?.team==='T'))ct+=(p.team==='CT')===!!first?1:-1;
  }
  const side=(ct>=0)!==switched(map.round,24,3)?'CT':'T';
  db.prepare('INSERT OR IGNORE INTO cs2_maps(name,display_name,in_active_pool) VALUES (?,?,0)').run(map.name,map.name.replace(/^de_/,''));
  const n=1+(db.prepare('SELECT COUNT(*) FROM match_maps WHERE match_id=?').pluck().get(id) as number);
  db.prepare(`INSERT INTO match_maps(match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
    VALUES (?,(SELECT id FROM cs2_maps WHERE name=?),?,?,'pick',?)`).run(id,map.name,n,n,side);
}

export const standing=():Standing=>({status:db.prepare('SELECT status FROM matches WHERE id=?').pluck().get(id) as string,
  rows:db.prepare('SELECT id,map_id,status,team1_score,team2_score,winner_team FROM match_maps WHERE match_id=?').all(id) as Row[],
  rounds:new Set(db.prepare("SELECT map||'/'||n FROM rounds WHERE match_id=?").pluck().all(id) as string[])});
export const playedRounds=()=>
  db.prepare('SELECT r.map,r.n,r.data,t.data AS track FROM rounds r LEFT JOIN tracks t USING(match_id,map,n) WHERE r.match_id=? ORDER BY r.rowid').all(id) as Round[];
/** Puts the match back to an earlier moment. `all` are the rounds of the whole recording. */
export const rewind=db.transaction(({status,rows,rounds}:Standing,all:Round[])=>{
  db.prepare('UPDATE matches SET status=? WHERE id=?').run(status,id);
  for(const r of rows)db.prepare('UPDATE match_maps SET map_id=?,status=?,team1_score=?,team2_score=?,winner_team=? WHERE id=?')
    .run(r.map_id,r.status,r.team1_score,r.team2_score,r.winner_team,r.id);
  // Maps that a later part of the recording added.
  const later=db.prepare('SELECT id FROM match_maps WHERE match_id=?').pluck().all(id) as number[];
  for(const row of later)if(!rows.some(r=>r.id===row))db.prepare("UPDATE match_maps SET status='upcoming',team1_score=0,team2_score=0,winner_team=NULL WHERE id=?").run(row);
  db.prepare('DELETE FROM rounds WHERE match_id=?').run(id);
  for(const r of all)if(rounds.has(r.map+'/'+r.n)){
    db.prepare('INSERT INTO rounds VALUES (?,?,?,?)').run(id,r.map,r.n,r.data);
    if(r.track)db.prepare('INSERT INTO tracks VALUES (?,?,?,?)').run(id,r.map,r.n,r.track);
  }
});
