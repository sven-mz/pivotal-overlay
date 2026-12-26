import type {CS2GameState,CS2Player} from '../../types/gamestate.ts';

const seconds=(value?:string)=>value!=null&&value!==''&&Number.isFinite(Number(value))?Number(value):undefined;

/**
 * Time left on the bomb and on the defuse.
 * During a defuse both countdowns of CS2 hold the defuse, as the recordings show, so the bomb time comes from `known`,
 * worked out before the defuse started. Without it the bomb time stays open, unless the two countdowns differ.
 */
export function bombTimes(defusing:boolean,countdown?:string,phaseEnds?:string,known?:number){
  const bomb=seconds(countdown),phase=seconds(phaseEnds);
  if(!defusing)return {left:bomb??phase,defuse:undefined};
  const times=[bomb,phase].filter(n=>n!=null);
  if(known!=null)return {left:Math.max(0,known),defuse:times.sort((a,b)=>Math.abs(b-known)-Math.abs(a-known))[0]};
  return times.length===2&&Math.abs(times[0]-times[1])>.5?{left:Math.max(...times),defuse:Math.min(...times)}:{left:undefined,defuse:times[0]};
}

/** Whether a planted bomb decides the round. It still lies there when the round is over. */
export const bombDown=({round,bomb}:Pick<CS2GameState,'round'|'bomb'>)=>
  round?.phase==='live'&&(round.bomb==='planted'||bomb?.state==='planted'||bomb?.state==='defusing');

/** How often the teams have changed sides before the round with this zero-based index. */
export const swaps=(round:number,reg:number,half:number)=>
  round<reg?Math.floor(round/(reg/2)):1+Math.floor((round-reg+half)/(half*2));

/** The half that the last of `played` rounds belongs to, with its first and last round. */
export function halfOf(played:number,reg:number,half:number){
  if(played<=reg/2)return {name:'1st half',from:1,to:reg/2};
  if(played<=reg)return {name:'2nd half',from:reg/2+1,to:reg};
  const n=Math.floor((played-reg-1)/half);
  return {name:'Overtime '+(Math.floor(n/2)+1),from:reg+n*half+1,to:reg+(n+1)*half};
}

/** Rounds that win the map. `period` is 0 in regulation and counts overtimes from 1. */
export const winsAt=(period:number,reg:number,half:number)=>reg/2+period*half+1;

/** Below this a team has little more than its starting pistols. */
const BARE=2000;
/** A team with less money than this left has spent nearly all of it. */
const SPENT=3000;
/**
 * What a team bought, from the value of its equipment.
 * `left` is the money the team still has, `bonus` that it won the pistol round just before this one.
 */
export function buyType(equipment:number,round:number,reg:number,{left,bonus=false}:{left?:number;bonus?:boolean}={}){
  if(round===0||round===reg/2)return 'Pistol round';
  if(bonus&&(round===1||round===reg/2+1))return 'Bonus round';
  if(equipment>=20000)return 'Full buy';
  if(equipment<BARE)return 'Full eco';
  // Spending everything without reaching a full buy is a force.
  if(left!=null&&left<SPENT&&equipment>=5000)return 'Force buy';
  return equipment<5000?'Eco':equipment<10000?'Light buy':'Half buy';
}

/** Money each player gets for losing the next round. */
export const lossBonus=(losses:number)=>1400+500*Math.min(4,Math.max(0,losses));

/** The side that won the round or the map that just ended. At the end of a map CS2 skips the phase `over` and already reports
    the next buy time, so the final score decides there. It also holds a result set by hand. */
export function wonBy({map,round}:Pick<CS2GameState,'map'|'round'>):'CT'|'T'|undefined{
  if(map?.phase!=='gameover')return round?.phase==='over'&&map?.phase!=='warmup'?round.win_team:undefined;
  const lead=map.team_ct.score-map.team_t.score;
  return lead>0?'CT':lead<0?'T':undefined;
}

/** What decided the round that just ended. Empty when the data does not say. */
export function ending(game:Pick<CS2GameState,'round'>|null|undefined,players:Pick<CS2Player,'team'|'state'>[]){
  const round=game?.round,losers=players.filter(p=>p.team!==round?.win_team);
  return round?.bomb==='defused'?'Bomb defused':round?.bomb==='exploded'?'Bomb exploded':
    losers.length&&losers.every(p=>p.state?.health===0)?'Elimination':round?.win_team==='CT'&&losers.length?'Time expired':'';
}
