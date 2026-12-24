import {gunzipSync,gzipSync} from 'node:zlib';
import db from './database/schema';

/** The way of something through a round: seconds from its start, x, y and z, for players also the direction in degrees.
    Whatever stands still has only the first and the last moment. */
type Path=number[][];
type Walker={steam:string;name:string;side:string;path:Path;died?:number};
/** `open` is when a smoke stands. A fire has flames instead of a path. */
type Thrown={type:string;path:Path;end:number;open?:number;flames?:number[][]};
type Bomb={t:number;state:string;by?:string;spot:number[]};
/** Everything the replay of a round shows, `length` seconds long. */
export type Track={length:number;players:Walker[];grenades:Thrown[];bomb:Bomb[]};
/** A track that is still being recorded. `air` are the grenades in the game right now. */
export type Tape=Track&{walkers:Map<string,Walker>;air:Map<string,Thrown>;last:number};
type Entry={team:string;name:string;position?:string;forward?:string;state?:Record<string,number>};
type Grenade={type?:string;position?:string;effecttime?:string;flames?:Record<string,string>};
type Source={bomb?:{state?:string;player?:string;position?:string};grenades?:Record<string,Grenade|null>};

/** Seconds between two moments. The replay moves everyone evenly in between. */
const STEP=.25;
/** A round never lasts this long. Without an end, such as on a practice server, nothing more is kept. */
const LONGEST=600;
const shown=['smoke','inferno','firebomb','flashbang','frag'];

/** A position of CS2, such as "-1693.53, 687.11, -47.97", in whole units. */
export const spotOf=(position?:string)=>{
  const spot=position?.split(',').map(v=>Math.round(Number(v)));
  return spot?.length===3&&spot.every(Number.isFinite)?spot:undefined;
};
/** Steps of five degrees, so a hand that shakes a little does not count as a move. */
function facing(forward?:string){
  const [x,y]=forward?.split(',').map(Number)??[];
  return Number.isFinite(x)&&Number.isFinite(y)?Math.round(Math.atan2(y,x)*36/Math.PI)*5:0;
}
const still=(a:number[],b:number[])=>a.every((v,i)=>!i||v===b[i]);
function add(path:Path,point:number[]){
  const [a,b]=path.slice(-2);
  if(b&&still(a,b)&&still(b,point))b[0]=point[0];else path.push(point);
}

export const newTape=():Tape=>({length:0,players:[],grenades:[],bomb:[],walkers:new Map(),air:new Map(),last:-Infinity});
/** Adds what is on the map `at` seconds into the round. `end` takes the last moment, however short the time since the one before. */
export function film(tape:Tape,p:Source,roster:[string,Entry][],at:number,end=false){
  if(at>LONGEST)return;
  const t=Math.round(at*100)/100,due=end||t-tape.last>=STEP;
  for(const [steam,v] of roster){
    let one=tape.walkers.get(steam);
    const alive=(v.state?.health??0)>0;
    // A death is kept at once, so it fits the kill.
    if(one?.died!==undefined||(!one&&!alive)||(alive&&!due))continue;
    const spot=spotOf(v.position)??one?.path[one.path.length-1]?.slice(1,4);
    if(!spot)continue;
    if(!one){one={steam,name:v.name,side:v.team,path:[]};tape.walkers.set(steam,one);tape.players.push(one);}
    add(one.path,[t,...spot,alive?facing(v.forward):one.path[one.path.length-1]?.[4]??0]);
    if(!alive)one.died=t;
  }
  tape.length=t;
  if(!due)return;
  tape.last=t;
  const seen=p.grenades??{};
  for(const [id,g] of tape.air)if(!seen[id]){g.end=t;tape.air.delete(id);}
  for(const [id,g] of Object.entries(seen)){
    if(!g?.type||!shown.includes(g.type))continue;
    let one=tape.air.get(id);
    if(!one){one={type:g.type,path:[],end:t};tape.air.set(id,one);tape.grenades.push(one);}
    one.end=t;
    if(g.type==='inferno'){
      one.path[0]??=[t];
      const flames=Object.values(g.flames??{}).flatMap(f=>{const spot=spotOf(f);return spot?[spot]:[];});
      if(flames.length>=(one.flames?.length??0))one.flames=flames;
      continue;
    }
    const spot=spotOf(g.position),open=Number(g.effecttime);
    if(spot)add(one.path,[t,...spot]);
    if(g.type==='smoke'&&open>0)one.open??=Math.max(0,Math.round((t-open)*100)/100);
  }
  const spot=spotOf(p.bomb?.position),state=p.bomb?.state;
  if(!state||!spot)return;
  const last=tape.bomb[tape.bomb.length-1] as Bomb|undefined,by=state==='carried'||state==='planting'?p.bomb!.player:undefined;
  // A dropped bomb still falls and rolls. Only the place where it stays counts.
  if(last?.state===state&&last.by===by)last.spot=spot;else tape.bomb.push({t,state,by,spot});
}

export function installTracks(){
  // Kept apart from the rounds, because the numbers read all of those again and again. A round that is deleted takes its track along.
  db.exec(`CREATE TABLE IF NOT EXISTS tracks (match_id TEXT, map TEXT, n INTEGER, data BLOB NOT NULL, PRIMARY KEY(match_id,map,n),
    FOREIGN KEY(match_id,map,n) REFERENCES rounds(match_id,map,n) ON DELETE CASCADE)`);
}
/** Saves the track of a round that is in the table of rounds. */
export function saveTrack(id:string,map:string,n:number,{length,players,grenades,bomb}:Tape){
  db.prepare('INSERT OR REPLACE INTO tracks VALUES (?,?,?,?)').run(id,map,n,gzipSync(JSON.stringify({length,players,grenades,bomb})));
}
type Row={ct:1|2;winner:1|2|null;score:number[];ending?:string;began?:number;kills?:{at:number;killer?:string;victim:string;team:1|2}[]};
/** A round to play back: its track, how it ended, and its kills in seconds from the start. */
export function replay(id:string,map:string,n:number){
  const row=db.prepare('SELECT r.data AS round,t.data AS track FROM tracks t JOIN rounds r USING(match_id,map,n) WHERE match_id=? AND map=? AND n=?')
    .get(id,map,n) as {round:string;track:Buffer}|undefined;
  if(!row)return undefined;
  const {ct,winner,score,ending,began=0,kills=[]}=JSON.parse(row.round) as Row;
  const track=JSON.parse(gunzipSync(row.track).toString()) as Track;
  return {...track,map,n,ct,winner,score,ending,
    // The round is decided at the end of the track. Whoever dies later does not explain it.
    kills:kills.map(({at,killer,victim,team})=>({at:Math.max(0,at-began)/1000,killer,victim,team})).filter(k=>k.at<=track.length+.05)};
}
