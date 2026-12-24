import type {CS2GameState,CS2Player,CS2Weapon} from '../types/gamestate.ts';
import type {MatchMap} from '../types/catalog.ts';
import {notice} from '../huds/pivotal-one/callouts.ts';
import {bombTimes,swaps} from '../huds/pivotal-one/rounds.ts';

export type Side='CT'|'T';
type Rules={reg:number;half:number};
export type BoardPlayer={id:string;name:string;alive:boolean;health:number;armor:number;helmet:boolean;money?:number;kit:boolean;bomb:boolean;
  weapon?:string;kills:number;deaths:number;assists:number;adr:number|null;kast:number|null;watched:boolean};
export type BoardTeam={side:Side;score:number;timeouts?:number;alive:number;equipment:number;players:BoardPlayer[]};

/** What a player holds. Grenades, knife and bomb say little, so the gun is shown instead. */
function gun(p:CS2Player):CS2Weapon|undefined{
  const items=Object.values(p.weapons||{});
  // Only firearms. A Zeus, melee weapons or a healthshot are never shown.
  const guns=items.filter(w=>['Pistol','Rifle','SniperRifle','Shotgun','Machine Gun','Submachine Gun'].includes(w.type)&&w.name!=='weapon_taser');
  return guns.find(w=>w.state==='active')||guns.find(w=>w.type!=='Pistol')||guns[0];
}

/** Both teams with their players, team 1 first, whichever side it plays. */
export function board(game:CS2GameState):BoardTeam[]{
  return [0,1].map(i=>{
    const side:Side=(game.team1Side==='T')!==Boolean(i)?'T':'CT';
    const stats=side==='CT'?game.map?.team_ct:game.map?.team_t;
    const members=Object.entries(game.allplayers||{}).filter(([,p])=>p.team===side&&p.state);
    const players=members.map(([id,p])=>({id,name:p.name,alive:p.state.health>0,health:p.state.health,armor:p.state.armor,helmet:!!p.state.helmet,
      money:p.state.money,kit:!!p.state.defusekit,bomb:Object.values(p.weapons||{}).some(w=>w.type==='C4'),weapon:gun(p)?.name,
      kills:p.match_stats?.kills??0,deaths:p.match_stats?.deaths??0,assists:p.match_stats?.assists??0,
      adr:game.stats?.[id]?.adr??null,kast:game.stats?.[id]?.kast??null,watched:game.player?.steamid===id}))
      .sort((a,b)=>b.kills-a.kills||a.deaths-b.deaths||a.name.localeCompare(b.name));
    return {side,score:stats?.score??0,timeouts:stats?.timeouts_remaining,alive:players.filter(p=>p.alive).length,
      equipment:members.reduce((n,[,p])=>n+(p.state.health>0?p.state.equip_value||0:0),0),players};
  });
}

/** The player who did the most on this map: by damage per round, or by kills until that is known. */
export function topPlayer(teams:BoardTeam[]):BoardPlayer|undefined{
  const [best]=teams.flatMap(t=>t.players).sort((a,b)=>(b.adr??-1)-(a.adr??-1)||b.kills-a.kills||a.deaths-b.deaths);
  return best&&(best.kills>0||best.adr)?best:undefined;
}

/** Maps won by each team and the score of every finished map. */
export function seriesOf(maps:Pick<MatchMap,'id'|'map_name'|'map_display_name'|'status'|'winner_team'|'team1_score'|'team2_score'>[]){
  const done=maps.filter(m=>m.status==='completed'&&m.winner_team);
  return {wins:[1,2].map(n=>done.filter(m=>m.winner_team===n).length),
    maps:done.map(m=>({id:m.id,name:m.map_display_name||m.map_name,score:m.team1_score+' : '+m.team2_score}))};
}

/** Seconds as "1:05". */
export const clock=(seconds:number)=>{const s=Math.ceil(seconds);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};

export type Ending='elimination'|'bomb'|'defuse'|'time';
export type RoundResult={n:number;winner?:0|1;ending?:Ending};
/** Rounds of the map in halves, with the team that won each: 0 for team 1. Overtimes follow as they are reached.
    `startedAs` is team 1's side in round 1, so the result does not depend on when CS2 swaps the players. */
export function roundHalves(map:NonNullable<CS2GameState['map']>,startedAs:Side,{reg,half}:Rules):RoundResult[][]{
  const lengths=[reg/2,reg/2];
  const reached=Math.max(map.phase==='gameover'?0:map.round+1,map.team_ct.score+map.team_t.score);
  for(let n=reg;n<reached;n+=half*2)lengths.push(half,half);
  let index=0;
  return lengths.map(length=>Array.from({length},()=>{
    const i=index++,[side,,...rest]=map.round_wins?.[String(i+1)]?.split('_')??[];
    // T win by elimination after a plant is still an elimination.
    const reason=rest.join('_')==='bomb_elimination'?'elimination':rest.join('_');
    if(side!=='ct'&&side!=='t')return {n:i+1};
    const first=(startedAs==='T')!==(swaps(i,reg,half)%2===1)?'t':'ct';
    const ending=(['elimination','bomb','defuse','time'] as const).find(e=>e===reason);
    return {n:i+1,winner:side===first?0:1,ending};
  }));
}

/** What is happening right now, with the seconds left where the game counts down.
    `known` is the time on the bomb worked out before a defuse. */
export function moment(game:CS2GameState,names:string[],{reg,half}:Rules,known?:number):{text:string;left?:number;bomb?:boolean}{
  const {map,round,bomb,phase_countdowns:clock}=game;
  if(!map)return {text:''};
  const time=clock?.phase_ends_in?Number(clock.phase_ends_in):NaN;
  const left=Number.isFinite(time)?Math.max(0,time):undefined;
  const team=(side:Side)=>names[side===(game.team1Side??'CT')?0:1];
  if(map.phase==='gameover')return {text:'Final'};
  if(map.phase==='warmup')return {text:'Warmup',left};
  const pause=[map.phase,clock?.phase].find(p=>p?.startsWith('timeout'));
  if(pause)return {text:'Timeout, '+team(pause==='timeout_t'?'T':'CT'),left};
  const stop=notice(game,reg,half);
  if(stop?.name==='Technical pause')return {text:stop.name};
  if(map.phase==='intermission')return {text:stop?.name??'Halftime',left};
  if(round?.phase==='freezetime')return {text:'Buy time',left};
  if(round?.phase==='over')return {text:round.win_team?team(round.win_team)+' won the round':'Round over'};
  const defusing=bomb?.state==='defusing';
  if(defusing||round?.bomb==='planted'||bomb?.state==='planted'){
    const {left}=bombTimes(defusing,bomb?.countdown,clock?.phase_ends_in,known);
    // A defuse takes up to ten seconds. Below that nobody can tell which of the two countdowns is the bomb.
    const unsure=defusing&&known==null&&left!=null&&left<=10;
    return {text:defusing?'Defusing the bomb':'Bomb planted',left:unsure?undefined:left,bomb:true};
  }
  return {text:'Round live',left};
}
