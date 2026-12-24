import db from './database/schema';
import {playback} from './recorder';

type Player={steam:string;frags?:number;damage?:number;alive:boolean;traded:boolean;opening:boolean;opened?:boolean;team?:number;clutch?:number;assists?:number;kills?:number;deaths?:number};
export type Round={map:string;n:number;players:Player[];winner?:number|null;complete:boolean;observed:boolean;ct?:number;
  kills?:{team:number;first:boolean;spot:number[]}[]};
/** `duels` are the opening duels won and played. Values without enough data are null. */
export type Stats={adr:number|null;kast:number|null;duels:[number,number]};
type Sum={damage:number;rounds:number;kast:number;observed:number;won:number;played:number;kills:number;deaths:number;maps:number};

/** Adds up the recorded rounds of one map. */
function add(total:Map<string,Sum>,rounds:Round[]){
  const last=new Map<string,Player>();
  for(const round of rounds){
    // Rounds recorded before the victim was saved do not say who lost the opening duel.
    const duel=round.players.some(p=>p.opened);
    const prior=rounds.find(r=>r.n===round.n-1);
    for(const p of round.players){
      const sum=total.get(p.steam)??{damage:0,rounds:0,kast:0,observed:0,won:0,played:0,kills:0,deaths:0,maps:0};
      total.set(p.steam,sum);
      last.set(p.steam,p);
      if(!round.complete)continue;
      if(Number.isFinite(p.damage)){sum.damage+=p.damage!;sum.rounds++;}
      if(!round.observed)continue;
      const assists=prior?prior.players.find(v=>v.steam===p.steam)?.assists??Infinity:round.n===1?0:Infinity;
      sum.observed++;
      if(p.alive||p.traded||p.frags||(p.assists||0)>assists)sum.kast++;
      if(duel&&p.opening)sum.won++;
      if(duel&&(p.opening||p.opened))sum.played++;
    }
  }
  for(const [steam,p] of last){
    const sum=total.get(steam)!;
    sum.kills+=p.kills||0;sum.deaths+=p.deaths||0;sum.maps++;
  }
}
const adr=(s:Sum)=>s.rounds?Math.round(s.damage/s.rounds):null;
const kast=(s:Sum)=>s.observed?Math.round(s.kast*100/s.observed):null;
const read=(rows:{data:string}[])=>rows.map(r=>JSON.parse(r.data) as Round);

/** Players who won a round alone against at least two, by round. */
const clutchesOf=(rounds:Round[])=>Object.fromEntries(rounds.flatMap(r=>{
  const p=r.players.find(p=>p.team===r.winner&&(p.clutch??0)>1);
  return p?[[r.n,{id:p.steam,count:p.clutch!}]]:[];
}));

/** Every kill of the map for the kill map: the round, the team that got it, 1 for the first kill of the round, and where the victim fell.
    Short, because it travels with the game data. */
const spotsOf=(rounds:Round[])=>rounds.flatMap(r=>(r.kills??[]).map(k=>[r.n,k.team,k.first?1:0,...k.spot]));

/** The round worth a replay: an ace, a round won alone or many kills, otherwise the latest one. Only the last half counts, in which the sides are the same.
    `filmed` are the rounds that have a track. */
export function bestRound(rounds:Round[],filmed:number[]){
  const last=rounds[rounds.length-1],turned=rounds.map(r=>r.ct===last.ct).lastIndexOf(false);
  const half=rounds.slice(turned+1).filter(r=>filmed.includes(r.n));
  const worth=(r:Round)=>Math.max(0,...r.players.filter(p=>p.team===r.winner).map(p=>{
    const frags=p.frags??0,clutch=p.clutch??0;
    return frags>=5?20:clutch>1?10+clutch:frags>2?frags:0;
  }));
  return half.reduce<Round|undefined>((best,r)=>best&&worth(best)>worth(r)?best:r,undefined)?.n;
}

type MapNumbers={stats:Record<string,Stats>;clutches:ReturnType<typeof clutchesOf>;kills:number[][];replay?:number};
const cache=new Map<string,MapNumbers&{key:string}>();
export const forgetStats=(id:string)=>cache.delete(id);
/** Numbers for the map being played, from its finished rounds. `key` changes whenever a round may have been recorded. */
export function mapStats(id:string,map:string,key:string):MapNumbers{
  const old=cache.get(id);
  if(old?.key===key)return {stats:old.stats,clutches:old.clutches,kills:old.kills,replay:old.replay};
  const total=new Map<string,Sum>();
  const rounds=read(db.prepare('SELECT data FROM rounds WHERE match_id=? AND map=? ORDER BY n').all(id,map) as {data:string}[]);
  add(total,rounds);
  const stats=Object.fromEntries([...total].map(([steam,s])=>[steam,{adr:adr(s),kast:kast(s),duels:[s.won,s.played]} as Stats]));
  const clutches=clutchesOf(rounds),kills=spotsOf(rounds);
  const replay=bestRound(rounds,db.prepare('SELECT n FROM tracks WHERE match_id=? AND map=?').pluck().all(id,map) as number[]);
  cache.set(id,{key,stats,clutches,kills,replay});
  return {stats,clutches,kills,replay};
}

/** Numbers from every map recorded in the event of this match. Without an event, from this match alone.
    A match played from a recording counts only for itself, and there in place of the real one. */
export function eventStats(id:string){
  const rows=db.prepare(`SELECT r.match_id,r.map,r.data FROM rounds r JOIN matches m ON m.id=r.match_id
    WHERE m.id=? OR (m.tournament_id=(SELECT tournament_id FROM matches WHERE id=?) AND m.id<>?) ORDER BY r.match_id,r.map,r.n`)
    .all(id,id,id===playback.id?playback.source:playback.id) as {match_id:string;map:string;data:string}[];
  const maps=new Map<string,{data:string}[]>();
  for(const row of rows){
    const key=row.match_id+'/'+row.map;
    maps.set(key,[...(maps.get(key)??[]),row]);
  }
  const total=new Map<string,Sum>();
  for(const list of maps.values())add(total,read(list));
  return Object.fromEntries([...total].map(([steam,s])=>[steam,{maps:s.maps,adr:adr(s),kast:kast(s),kd:Math.round(s.kills*100/Math.max(1,s.deaths))/100}]));
}

/** Where players stood ten seconds after the buy time in every recorded round on a map, by Steam ID and side.
    A match played from a recording takes the place of the real one, as in the numbers of the event. */
export function startsOf(id:string,map:string,players:string[]){
  const rows=db.prepare(`SELECT json_extract(p.value,'$.steam') AS steam, json_extract(p.value,'$.side') AS side, json_extract(p.value,'$.positions."10"') AS spot
    FROM rounds r, json_each(r.data,'$.players') p
    WHERE r.map=? AND r.match_id IS NOT ? AND steam IN (SELECT value FROM json_each(?)) AND spot IS NOT NULL`)
    .all(map,id===playback.id?playback.source:playback.id,JSON.stringify(players)) as {steam:string;side:string;spot:string}[];
  const starts:Record<string,Record<string,number[][]>>={};
  for(const {steam,side,spot} of rows)((starts[steam]??={})[side]??=[]).push(JSON.parse(spot));
  return starts;
}
