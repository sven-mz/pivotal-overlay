import {title,withTeams} from './database/matches';
import db from './database/schema';
import {playback} from './recorder';
import type {Program} from './production';

/** Game data younger than this shows which match is being played. */
const FRESH=15000;
/** How long a finished match stays on the fixed link before the next one is announced. */
export const FAREWELL=5*60000;

/** A live match without game data for this long was abandoned. Breaks between maps are shorter. */
export const ABANDONED=60*60000;

/** What the server knows about a match besides the database. `seen` is the time of its last game data. */
type Known=(match:string)=>{seen?:number;held:boolean;program?:Program};

/** The matches that are being played, without abandoned ones. */
export function onAir(known:Known,now=Date.now()) {
  const rows=db.prepare(`SELECT m.id,${title} name,(SELECT 1000*strftime('%s',max(updated_at)) FROM match_maps WHERE match_id=m.id AND status<>'upcoming') played
    FROM ${withTeams} WHERE m.status='live' AND m.id<>?`).all(playback.id) as {id:string;name:string;played:number|null}[];
  return rows.filter(m=>known(m.id).held||now-Math.max(known(m.id).seen??0,m.played??0)<ABANDONED);
}

/** The match the fixed OBS link shows. `previous` stays as long as possible, so two running matches never alternate. */
export function pickCurrent(previous:string|null,now:number,known:Known):string|null {
  const rows=db.prepare(`SELECT m.id,m.status,json_extract(r.snapshot,'$.received') ended,
    (SELECT 1000*strftime('%s',max(updated_at)) FROM match_maps WHERE match_id=m.id AND status<>'upcoming') played FROM matches m LEFT JOIN results r ON r.match_id=m.id
    WHERE m.id<>? ORDER BY m.match_date IS NULL,m.match_date,m.id`).all(playback.id) as {id:string;status:string;ended:number|null;played:number|null}[];
  const old=rows.find(m=>m.id===previous);
  const fresh=(m:{id:string;status:string})=>m.status!=='completed'&&now-(known(m.id).seen??-Infinity)<FRESH;
  // The last score is stored, so this also holds right after a restart of the server.
  // Only played maps count: saving the match or its veto does not bring an abandoned match back.
  const running=(m:{id:string;status:string;played:number|null})=>m.status==='live'&&now-Math.max(known(m.id).seen??0,m.played??0)<ABANDONED;
  // Score recovery stops the game data, but the show goes on with the same match.
  if(old&&(fresh(old)||known(old.id).held))return old.id;
  const playing=rows.filter(fresh).sort((a,b)=>known(b.id).seen!-known(a.id).seen!)[0];
  if(playing)return playing.id;
  if(old&&running(old))return old.id;
  const done=rows.filter(m=>m.status==='completed').sort((a,b)=>(b.ended??0)-(a.ended??0));
  const last=old?.status==='completed'?old:done[0];
  if(last){
    const p=known(last.id).program;
    // A scene taken by hand, such as Thanks for watching, is never cut off.
    const taken=!!p?.scene&&(!p.seconds||now<p.takenAt+p.seconds*1000);
    if(now-(last.ended??0)<FAREWELL||last===old&&taken)return last.id;
  }
  const live=rows.filter(m=>m.status==='live').reverse();
  return (live.find(running)??rows.find(m=>m.status==='upcoming')??live.find(m=>m===old)??live[0]??last)?.id??null;
}
