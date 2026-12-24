import type {CS2GameState} from '../../types/gamestate.ts';
import {swaps,winsAt} from './rounds.ts';

type Rules={reg:number;half:number;format?:string;wins:number[]};
/** Seconds that news about a kill stays up. */
const NEWS=6;
/** Rounds won in a row from which a team gets the callout and its logo burns. */
export const HOT_STREAK=3;

/** Rounds each side's current team has won in a row, read from the round history. */
export function streak(map:NonNullable<CS2GameState['map']>,side:'CT'|'T',reg:number,half:number){
  const played=map.team_ct.score+map.team_t.score;
  // During the break the teams still stand on the sides of the half that just ended.
  const now=swaps(map.phase==='intermission'?played-1:played,reg,half);
  let n=0;
  for(let i=played-1;i>=0;i--){
    const won=map.round_wins?.[String(i+1)]?.split('_')[0]?.toUpperCase();
    // Before a side change the same team played the other side.
    const then=(now-swaps(i,reg,half))%2===0?side:side==='CT'?'T':'CT';
    if(won!==then)break;
    n++;
  }
  return n;
}

/** Why play has stopped, or that an overtime begins. Timeouts belong to one team and are callouts. */
export function notice({map,round,phase_countdowns:clock}:CS2GameState,reg:number,half:number):{name:string;detail?:string}|undefined{
  if(!map||map.phase==='warmup'||map.phase==='gameover')return;
  if([map.phase,clock?.phase].some(p=>p?.startsWith('timeout')))return;
  if(clock?.phase==='paused'||clock?.phase==='technical')return {name:'Technical pause'};
  const played=map.team_ct.score+map.team_t.score-reg;
  const stopped=map.phase==='intermission';
  if(played<0||played%(half*2))return stopped?{name:'Halftime'}:undefined;
  if(!stopped&&round?.phase!=='freezetime')return;
  const period=played/(half*2)+1;
  return {name:'Overtime'+(period>1?' '+period:''),detail:'first to '+winsAt(period,reg,half)};
}

/** Seconds a player has to be gone, and how long the note stays while play goes on. */
const GONE=5,NOTED=60;
/** Who left the game and who is left, such as "Jonas disconnected" with "4 vs 5". While play stands still it stays until everyone is back. */
export function disconnected(game:CS2GameState,now:number):{name:string;detail:string}|undefined{
  const {map,phase_countdowns:clock,allplayers={}}=game;
  if(!map||map.phase==='warmup'||map.phase==='gameover')return;
  const stopped=map.phase==='intermission'||[map.phase,clock?.phase].some(p=>/^(timeout|paused|technical)/.test(p??''));
  const sides=[game.team1Side??'CT',game.team1Side==='T'?'CT':'T'].map(s=>Object.values(allplayers).filter(p=>p.team===s).length);
  // Somebody who was replaced is not missing.
  const missing=10-sides[0]-sides[1];
  if(missing<=0||!sides[0]&&!sides[1])return;
  const gone=(game.absent??[]).filter(p=>now-p.since>=GONE*1000&&(stopped||now-p.since<NOTED*1000)).sort((a,b)=>b.since-a.since).slice(0,missing);
  if(!gone.length)return;
  return {name:(gone.length>2?gone.length+' players':gone.map(p=>p.name||'A player').join(' and '))+' disconnected',detail:sides.join(' vs ')};
}

/** Short news about a team, the most important one wins. `index` is 0 for team 1. Only HUD templates get it, as `teams[].callout`: Pivotal One no longer shows any. */
export function callout(game:CS2GameState,side:'CT'|'T',index:number,{reg,half,format,wins}:Rules,now:number):string|undefined{
  const {map,round,events}=game;
  if(!map||map.phase==='warmup'||map.phase==='gameover')return;
  const [own,other]=side==='CT'?[map.team_ct,map.team_t]:[map.team_t,map.team_ct];
  if([map.phase,game.phase_countdowns?.phase].includes('timeout_'+side.toLowerCase()))
    return 'Timeout'+(own.timeouts_remaining==null?'':', '+own.timeouts_remaining+' left');
  const multi=events?.multi?.[side],streaking=multi&&now-multi.at<NEWS*1000?multi.count+'K, '+multi.name:undefined;
  // The winners get a card for their best player, so here only the other team still has news.
  if(round?.phase==='over')return round.win_team!==side?streaking:events?.eco?'Eco win':undefined;
  if(round?.phase==='live'&&streaking)return streaking;
  const opening=events?.opening,item=events?.items?.[side];
  const opened=round?.phase==='live'&&opening?.name&&game.allplayers?.[opening.id]?.team===side&&now-opening.at<NEWS*1000?opening:undefined;
  const fresh=round?.phase==='live'&&item&&now-item.at<NEWS*1000&&(!opened||item.at>opened.at)?item:undefined;
  // The newer of the two news wins.
  if(fresh)return fresh.kind==='bombDropped'?'Bomb dropped':[fresh.kind==='awp'?'AWP picked up':'Bomb picked up',fresh.name].filter(Boolean).join(', ');
  if(opened)return 'Opening kill, '+opened.name;
  const played=own.score+other.score;
  const ot=played<reg?0:Math.floor((played-reg)/(half*2))+1;
  const target=winsAt(ot,reg,half)-1;
  if(own.score===target&&other.score<target){
    const need=Math.floor((Number(format?.replace(/\D/g,''))||1)/2)+1;
    return wins[index]+1>=need?'Match point':'Map point';
  }
  const run=round?.phase==='freezetime'?streak(map,side,reg,half):0;
  return run>=HOT_STREAK?run+' rounds in a row':undefined;
}
