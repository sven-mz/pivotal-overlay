import {useEffect,useState} from 'react';
import type {CS2GameState} from '../types/gamestate.ts';
import type {Match} from '../types/catalog.ts';
import {parseServerDate} from '../lib/dates.ts';
import {swaps} from '../huds/pivotal-one/rounds.ts';
import {moments,type Queued,type Scene,type Program,type Rule,type Stage} from './program.ts';

/** Scenes that can appear on their own. The order is the default priority within one step. */
export const autoScenes:Scene[]=['starting','teams','veto','loading','scoreboard','economy','results','mvp','break','champion','playerCard','sponsor','history','killMap','replay','issues'];
/** Seconds on screen. Scenes that are not listed stay until the moment ends. */
const seconds:Partial<Record<Scene,number>>={teams:12,veto:50,scoreboard:15,round:3,ace:4,clutchWin:4,roundMvp:4,results:15,mvp:10,break:20,playerCard:10,sponsor:10,history:10,killMap:12,replay:30};
export function ruleFor(p:Pick<Program,'rules'>,s:Scene):Rule {
  // The cards of the HUD have no rules, also none that were saved when they were scenes.
  if(moments.includes(s))return {enabled:true,duration:seconds[s]!,priority:100-moments.indexOf(s),cooldown:0,transition:'fade'};
  return p.rules[s]??{enabled:autoScenes.includes(s),duration:seconds[s]??0,priority:100-autoScenes.indexOf(s),cooldown:0,transition:'fade'};
}

export type Show=Partial<Pick<Match,'id'|'status'|'format'|'match_date'|'decides_event'|'max_regulation_rounds'|'overtime_rounds_per_side'>>;
/** One place in the running order. The first enabled option by priority is shown.
    `hold` keeps it until the moment ends when nothing follows, `seconds` replaces the duration of its rule.
    Steps with `loop` come last and take turns until the moment ends. A `chosen` step comes from the queue, so no rule counts for it. */
export type Step={options:Scene[];hold?:boolean;seconds?:number;loop?:boolean;chosen?:boolean;item?:Queued};
const hold=(...list:(Scene|Scene[])[]):Step[]=>list.map(s=>({options:[s].flat(),hold:true}));
const loop=(...list:Scene[][]):Step[]=>list.map(options=>({options,hold:true,loop:true}));
/** Kills that make a round worth a card. An eco win needs fewer. */
const STRONG=3,STRONG_ECO=2;
/** The best player of the map so far, by Steam ID. */
export function topPlayer(game:CS2GameState|null,side?:string){
  const [best]=Object.entries(game?.allplayers||{}).filter(([,p])=>p.match_stats?.kills>0&&(!side||p.team===side))
    .sort(([,a],[,b])=>b.match_stats.kills-a.match_stats.kills||a.match_stats.deaths-b.match_stats.deaths);
  return best&&(best[1].steamid||best[0]);
}
/** Who the player card shows on its own: somebody on a run in the buy time, then the best player of the team that won the last round,
    so it is not the same one all map long. Otherwise the best player. */
export function cardPlayer(game:CS2GameState|null,reg=24,half=3){
  // After a side change the winners of the last round play the other side, so the side says nothing then.
  const map=game?.map,won=game?.round?.phase==='freezetime'&&map?.phase!=='intermission'&&swaps(map!.round,reg,half)===swaps(map!.round-1,reg,half)?map?.round_wins?.[String(map.round)]?.split('_')[0].toUpperCase():undefined;
  return game?.events?.hot?.id??(won&&topPlayer(game,won))??topPlayer(game);
}
/** What stands above the name of a player on a run. */
export function runText(game:CS2GameState|null){
  const hot=game?.events?.hot;
  return hot?`${hot.kills} kill${hot.kills===1?'':'s'} in ${hot.rounds} round${hot.rounds===1?'':'s'}`:'';
}
/** Everything that makes up an automatic scene, so it stays the same when it is held or taken by hand. `item` is its place in the queue,
    `profiles` are the players of the match. A player without a profile is named by Steam ID. */
export function sceneNow(scene:Scene,game:CS2GameState|null,item?:Queued,profiles:{id:number;steam_id?:string|null}[]=[],match?:Show){
  const {title='',player='',round='',sponsor=0}=item??{};
  const own={scene,title,player:player==='observed'?'':player,round,sponsor};
  if(scene==='playerCard'&&!player){
    const steam=cardPlayer(game,match?.max_regulation_rounds||24,match?.overtime_rounds_per_side||3);
    return {...own,title:title||runText(game),player:String(profiles.find(p=>steam&&p.steam_id===steam)?.id??steam??'')};
  }
  // The best round can be another one by the time the scene ends.
  return scene==='replay'&&!round&&game?.map&&game.replay?{...own,round:game.map.name+'/'+game.replay}:own;
}
/** Seconds of the scoreboard and the player card at the start of the buy time. The economy needs the rest, because most is bought late. */
const OPENER=10;
/** Seconds the game stays in a technical pause before other scenes take turns. */
const PAUSE=60;
/** What opens the buy time. Rounds take turns between the scoreboard and the player card. */
function opener(game:CS2GameState,match:Show):Step[]{
  const n=game.map!.round,reg=match.max_regulation_rounds||24,half=match.overtime_rounds_per_side||3;
  // The first buys of a half or an overtime stay visible all the time.
  if(!n||n===reg||swaps(n,reg,half)!==swaps(n-1,reg,half)||!topPlayer(game))return [];
  return [{options:[n%2?'playerCard':'scoreboard'],seconds:OPENER}];
}
/** The enabled scene with the highest priority. */
const choose=(options:Scene[],p:Program)=>options.filter(s=>ruleFor(p,s).enabled).sort((a,b)=>ruleFor(p,b).priority-ruleFor(p,a).priority)[0];

/** Seconds until the planned start, when it is less than an hour away. */
export function startsIn(match:Show,now:number){
  const left=match.match_date?Math.ceil((parseServerDate(match.match_date).getTime()-now)/1000):0;
  return left>0&&left<=3600?left:0;
}

/** Whether the planned start has just passed. Later than an hour the date is more likely an old one. */
export const isLate=(match:Show,now:number)=>{
  const late=match.match_date?now-parseServerDate(match.match_date).getTime():-1;
  return late>=0&&late<3600000;
};

/** The moment a match is in, or undefined while it plays, a round is over or it is paused. The server has the same rules. */
export function stageOf(game:CS2GameState|null):Stage|undefined{
  if(!game?.map)return undefined;
  const {map,round,phase_countdowns:clock}=game;
  if(map.phase==='warmup'||map.phase==='gameover')return map.phase;
  const pause=[map.phase,clock?.phase??''].find(v=>/^(timeout|paused|technical)/.test(v));
  if(pause)return pause.startsWith('timeout')?'timeout':undefined;
  if(map.phase==='intermission')return 'intermission';
  return round?.phase==='freezetime'?'buy':undefined;
}
const queueNow=(game:CS2GameState|null,p:Program)=>{const stage=stageOf(game);return stage&&p.queue?.[stage];};
/** When the scenes of the current moment began: with the moment, or with a change to its queue. */
export const startOf=(game:CS2GameState|null,p:Program,since:number)=>queueNow(game,p)?.from||since;
/** Scenes planned for a break before it was known what there is to show. An empty one would only say that it waits. */
const hasContent=(i:Queued,game:CS2GameState|null)=>i.scene==='replay'?!!(i.round||game?.replay):i.scene==='sponsor'?!!i.sponsor||game?.sponsored!==false:i.scene!=='killMap'||!!game?.kills?.length;
/** Moments that can be planned before it is their turn. */
export const later=['timeout','intermission','gameover'] as const;
/** Whether a later moment can be planned already: until the map ends, unless that moment is on. */
export const canPlan=(game:CS2GameState|null,stage:Stage)=>!!game?.map&&game.map.phase!=='gameover'&&stageOf(game)!==stage;
/** The scenes for the current moment, one after the other. After the last one the game HUD returns.
    A queue takes the place of the standard order. The cards at the end of a round still come first. */
export function runningOrder(game:CS2GameState|null,match:Show,p:Program):Step[]{
  const queue=queueNow(game,p);
  if(!queue)return standardOrder(game,match,p);
  const stage=stageOf(game),steps=queue.items.filter(i=>(!i.run||game?.events?.hot)&&hasContent(i,game))
    .map(i=>({options:[i.scene],seconds:i.seconds,chosen:true,item:i,hold:stage!=='buy'&&stage!=='timeout',loop:stage==='intermission'}));
  const cards=queue.from||stage!=='intermission'?[]:standardOrder(game,match,p).filter(s=>s.options.some(o=>moments.includes(o)));
  return [...cards,...steps];
}
function standardOrder(game:CS2GameState|null,match:Show,p:Program):Step[]{
  if(!game?.map)return match.status==='upcoming'?hold('starting'):[];
  const {map,round,events,phase_countdowns:clock}=game;
  const series=Number(match.format?.replace(/\D/g,''))>1;
  const ending:Step[]=[];
  if(round?.win_team){
    ending.push({options:['round']});
    const best:Scene[]=[];
    if(events?.ace)best.push('ace');
    if(events?.clutch)best.push('clutchWin');
    if(Object.values(game.allplayers||{}).some(v=>v.team===round.win_team&&v.state?.round_kills>=(events?.eco?STRONG_ECO:STRONG)))best.push('roundMvp');
    if(best.length)ending.push({options:best});
  }
  if(map.phase==='gameover'){
    // The result comes at once and says itself who won the map: CS2 opens its own scoreboard behind the HUD.
    const decided=game.result?.status==='completed';
    const after:Scene[]=['results','mvp'];
    if(series)after.push('break');
    if(game.result&&!decided)return [...hold('results','mvp'),...loop(['break'],...(game.sponsored?[['sponsor'] as Scene[]]:[]),['results'],['mvp'])];
    if(match.decides_event)after.push('champion');
    else if(!series)after.push('results');
    return hold(...after);
  }
  if(map.phase==='warmup'){
    if(game.series?.played)return hold('loading');
    const intro:Scene[][]=[['teams'],...(game.series?.veto?[['veto'] as Scene[]]:[])];
    const length=intro.map(s=>choose(s,p)).reduce((sum,s)=>sum+(s?ruleFor(p,s).duration:0),0);
    // Servers often open long before the start. The intro then ends on time.
    const wait=startsIn(match,game.since??0)-length;
    const before:Step[]=wait>0?[{options:['starting'],seconds:wait}]:[];
    return [...before,...hold(...intro,'loading')];
  }
  if(map.phase.startsWith('timeout')||clock?.phase?.startsWith('timeout')){
    // The buy time goes on after a timeout, so what opens it does not show here as well.
    const opens=opener(game,match)[0]?.options[0],list:Scene[]=topPlayer(game)?['scoreboard','playerCard']:[];
    return [...list.filter(s=>s!==opens),'economy' as const].map(s=>({options:[s]}));
  }
  // The HUD says why the match has stopped. Only a long pause gets scenes, in turns. They go as soon as play goes on.
  if(clock?.phase==='paused'||clock?.phase==='technical')return [{options:['game'],seconds:PAUSE,chosen:true},
    ...loop(...(topPlayer(game)?[['scoreboard'] as Scene[]]:[]),['break'],...(game.sponsored?[['sponsor'] as Scene[]]:[]))];
  // The scoreboard comes first, so short breaks show nothing else. After it the picture stays covered until play goes on:
  // going back to the idle players in the middle of a break looks like a mistake.
  // The break comes in every format: sponsors of the old pause scenes now belong to it.
  // CS2 opens its own scoreboard soon after the round, so only the banner comes before ours, no card of a player.
  if(map.phase==='intermission')return [...(round?.phase==='over'?ending.slice(0,1):[]),...hold('scoreboard',...(map.round_wins?['history'] as Scene[]:[]),...(game.kills?.length?['killMap'] as Scene[]:[]),...(game.replay?['replay'] as Scene[]:[])),
    ...loop(['break'],...(game.sponsored?[['sponsor'] as Scene[]]:[]))];
  if(round?.phase==='over')return ending;
  // Half time ends with the break, so the pistol buys stay visible.
  if(round?.phase==='freezetime'){
    const card:Step[]=events?.hot?[{options:['playerCard'],seconds:p.card.seconds}]:opener(game,match);
    return [...card,{options:['economy']}];
  }
  return [];
}

/** A step with the scene that was chosen for it and its time. A time of 0 holds the scene. */
export type Slot=Step&{scene:Scene;time:number};
export function slotsOf(steps:Step[],p:Program,blocked:Scene[]=[]):Slot[]{
  const off=(s:Scene)=>(s==='economy'||s==='sponsor')&&p.hidden.includes(s)||moments.includes(s)&&p.hidden.includes('moments');
  return steps.flatMap(step=>{
    const scene=step.options.filter(s=>(step.chosen||ruleFor(p,s).enabled&&!blocked.includes(s))&&!off(s))
      .sort((a,b)=>ruleFor(p,b).priority-ruleFor(p,a).priority)[0];
    return scene?[{...step,scene,time:step.seconds??ruleFor(p,scene).duration}]:[];
  });
}
/** The slot that is on after `elapsed` seconds: how long it has been on, and what follows when. */
export function slotAt(list:Slot[],elapsed:number):{index:number;into:number;next?:number;left?:number}|undefined{
  const sum=(slots:Slot[])=>slots.reduce((total,s)=>total+s.time,0);
  let left=Math.max(0,elapsed);
  // A duration of 0 holds its scene, so nothing can take turns.
  const first=list.findIndex(s=>s.loop),turns=first<0?[]:list.slice(first),start=sum(list)-sum(turns),turning=turns.length>1&&turns.every(s=>s.time);
  if(turning&&left>=start)left=start+(left-start)%sum(turns);
  for(const [index,slot] of list.entries()){
    const last=index===list.length-1;
    if(!slot.time||(slot.hold&&last&&!turning))return {index,into:left};
    if(left<slot.time)return {index,into:left,next:last&&turning?first:index+1,left:Math.ceil(slot.time-left)};
    left-=slot.time;
  }
}
/** `item` is the place in the queue the scene comes from. */
export type Cue={scene?:Scene;next?:Scene;left?:number;item?:Queued};
/** Which scene is on after `elapsed` seconds, and what follows when. */
export function cueAt(steps:Step[],p:Program,elapsed:number,blocked:Scene[]=[]):Cue{
  const list=slotsOf(steps,p,blocked),at=slotAt(list,elapsed);
  if(!at)return {};
  const {scene,item}=list[at.index];
  return {scene,...(item&&{item}),...(at.left!==undefined&&{next:list[at.next!]?.scene||'game',left:at.left})};
}

/** The queue as the Director shows it. The first row is on now when `into`, its seconds so far, is set. */
export type Plan={stage:Stage;running:boolean;rows:Queued[];into?:number;left?:number;own:boolean;
  /** The scenes go on in turns after the last one. */
  turns?:boolean;
  /** Milliseconds the first row has been on, for a change while the moment runs. Undefined when the queue starts with its moment. */
  age?:number};
/** What comes next: the rest of the current moment, or the whole next one while the match plays. `ahead` shows a later moment instead. */
export function planOf(game:CS2GameState|null,match:Show,p:Program,elapsed:number,veto:boolean,blocked:Scene[]=[],ahead?:Stage):Plan{
  const early=ahead&&canPlan(game,ahead)?ahead:undefined,now=early?undefined:stageOf(game),stage=early??now??(game?.map?'buy':'warmup');
  const row=(s:Slot,run:boolean):Queued=>{
    const {title,player,round,sponsor}=s.item??{};
    return {scene:s.scene,seconds:s.time,...(run&&s.scene==='playerCard'&&{run:true as const}),
      ...(title&&{title}),...(player&&{player}),...(round&&{round}),...(sponsor&&{sponsor})};
  };
  const own=p.queue?.[stage];
  if(now){
    const list=slotsOf(runningOrder(game,match,p),p,blocked),at=slotAt(list,elapsed);
    if(!at)return {stage,running:true,rows:[],own:!!own,age:0};
    const card=moments.includes(list[at.index].scene),loop=list[at.index].loop?list.slice(0,at.index).filter(s=>s.loop):[];
    const rows=[...list.slice(at.index),...loop].filter(s=>!moments.includes(s.scene)).map(s=>row(s,false));
    return {stage,running:true,rows,own:!!own,...(!card&&{into:at.into,left:at.left,age:Math.round(at.into*1000)})};
  }
  if(own)return {stage,running:false,rows:own.items,own:true};
  const standard=(sample:unknown,run=false)=>slotsOf(standardOrder(sample as CS2GameState,match,p),p).map(s=>row(s,run));
  // A live round does not carry the kills and the replay. By the break there are some.
  if(early==='intermission')return {stage,running:false,rows:standard({...game,map:{...game!.map,phase:'intermission',round_wins:game!.map!.round_wins??{}},round:{phase:'freezetime'},kills:[[]],replay:1}),own:false};
  // Whether this map ends a series is only known afterwards, unless there is no other one.
  if(early==='gameover'){
    const turns=Number(match.format?.replace(/\D/g,''))>1;
    const rows=standard({...game,map:{...game!.map,phase:'gameover'},round:{phase:'over'},result:{status:turns?'live':'completed'}});
    return {stage,running:false,rows:rows.filter((r,i)=>rows.findIndex(x=>x.scene===r.scene)===i),own:false,...(turns&&{turns})};
  }
  if(stage==='warmup')return {stage,running:false,rows:standard({map:{phase:'warmup'},series:{played:0,veto}}),own:false};
  // CS2 can raise the round number as soon as a round is over, before or after the score.
  const {map,round}=game!,next=round?.phase==='live'?map!.round+1:Math.max(map!.round,(map!.team_ct?.score??0)+(map!.team_t?.score??0));
  const buy=(hot?:object)=>({...game,map:{...map,phase:'live',round:next},round:{phase:'freezetime'},phase_countdowns:{phase:'freezetime'},events:{hot}});
  if(early)return {stage,running:false,rows:standard({...buy(),phase_countdowns:{phase:'timeout_ct'}}),own:false};
  const rows=standard(buy()),run=standard(buy({id:'',kills:0,rounds:0}),true).filter(r=>r.run);
  // A player card that opens the round anyway shows the player on a run, if there is one.
  return {stage,running:false,rows:rows.some(r=>r.scene==='playerCard')?rows:[...run,...rows],own:false};
}
/** The rows with a scene added in front of the one that stays. If that one is on now, it makes way at once and returns after it. */
export function withScene({rows,into}:Pick<Plan,'rows'|'into'>,item:Queued):Queued[]{
  const gap=rows.findIndex(r=>!r.seconds),at=gap<0?rows.length:gap;
  const parted=at===0&&into!==undefined&&rows.length?[{...rows[0],seconds:Math.max(1,Math.ceil(into))}]:[];
  return [...rows.slice(0,at),...parted,item,...rows.slice(at)];
}

export function useClock() {
  const [now,set]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>set(Date.now()),500);return ()=>clearInterval(timer);},[]);
  return now;
}

/** Milliseconds without game data after which the HUD goes, and after which Technical issues covers the picture. */
const STALE=6000,LOST=15000;
/** How long game data has to be back before Auto returns to the game, so a shaky connection does not flicker. */
const SETTLE=3000;
/** A live match that lost its game data. `back` is when data came again. */
export type Trouble={id?:string;since:number;back?:number};
/** The trouble of a match right now. Before the first data and between maps silence is normal, so it never starts there.
    Once it is on it also outlasts a restart of the server, which forgets the last data. If it was not on yet,
    `lost` tells since when the restarted server waits for data of a map that was on. */
export function troubleNow(last:Trouble|undefined,game:CS2GameState|null,match:Show|null|undefined,now:number,settle=SETTLE,lost?:number):Trouble|undefined{
  const phase=game?.map?.phase,prev=last?.id===match?.id?last:undefined;
  if(match?.status!=='live'||phase==='warmup'||phase==='gameover')return undefined;
  const age=game?.received?now-game.received:Infinity;
  if(!prev){
    const from=game?game.received:lost;
    return from&&now-from>LOST?{id:match.id,since:from+LOST}:undefined;
  }
  if(age>STALE)return prev.back===undefined?prev:{id:prev.id,since:prev.since};
  const back=prev.back??now;
  return now-back>=settle?undefined:prev.back===undefined?{...prev,back}:prev;
}

export function useScene(game:CS2GameState|null,p:Program,match?:Show|null,preview?:Scene){
  const clock=useClock();
  const phase=game?.map?.phase;
  // A packet can be newer than the last tick of the clock.
  const now=Math.max(clock,game?.received??0);
  const stale=!!game?.received && phase!=='gameover' && now-game.received>STALE;
  const [lost,setLost]=useState<Trouble>();
  // In the other modes nothing covers the picture on its own, so there is nothing to wait for when data is back.
  const trouble=preview||!ruleFor(p,'issues').enabled?undefined:troubleNow(lost,game,match,now,p.mode==='auto'?SETTLE:0,p.lost);
  if(trouble!==lost)setLost(trouble);
  const begun=game?.since??game?.received??now,since=trouble?.since??begun;
  // Warmup scenes cover the picture, so they stay when the data stops during a map change.
  const steps:Step[]=trouble?[{options:['issues']}]:match&&(!stale||phase==='warmup')?runningOrder(game,match,p):[];
  // For rules with a pause: the moment a scene was last due, and the moment it was last shown in.
  const [aired,setAired]=useState<Partial<Record<Scene,{due:number;shown:number}>>>({});
  const limited=steps.filter(s=>!s.chosen).flatMap(s=>s.options).filter(s=>ruleFor(p,s).enabled&&ruleFor(p,s).cooldown);
  const fresh=limited.filter(s=>aired[s]?.due!==since);
  if(fresh.length)setAired({...aired,...Object.fromEntries(fresh.map(s=>{
    const shown=aired[s]?.shown;
    return [s,{due:since,shown:shown!==undefined&&since-shown<ruleFor(p,s).cooldown*1000?shown:since}];
  }))});
  const blocked=limited.filter(s=>aired[s]?.shown!==since),elapsed=(now-startOf(game,p,begun))/1000;
  const cue=cueAt(steps,p,trouble?(now-since)/1000:elapsed,blocked);
  const manual=p.scene && (!p.seconds||now<p.takenAt+p.seconds*1000)?p.scene:null;
  const chosen=preview||manual||(p.mode==='auto'?cue.scene:null)||'game';
  const card=(s?:Scene)=>!!s&&moments.includes(s);
  // The cards belong to the HUD, so they also come when a person runs the show.
  const own=!preview&&chosen==='game'?cueAt(steps.filter(s=>s.options.some(card)),p,elapsed).scene:undefined;
  const scene=own??(card(chosen)&&p.hidden.includes('moments')?'game':chosen);
  const item=!preview&&!manual&&p.mode==='auto'&&scene===cue.scene?cue.item:undefined;
  return {scene,item,stale,now,cue,blocked,elapsed,suggestion:card(cue.scene)?undefined:cue.scene,manual,transition:manual?p.transition:cue.scene?ruleFor(p,cue.scene).transition:'cut'};
}
