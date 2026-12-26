import type {CS2GameState} from '../types/gamestate';

export const scenes = {game:'Game HUD',starting:'Starting soon',teams:'Team lineups',veto:'Map veto',loading:'Map loading',economy:'Economy',round:'Round won',clutchWin:'Clutch won',ace:'Ace',roundMvp:'Round MVP',history:'Round history',killMap:'Kill map',replay:'Round replay',mvp:'Map MVP',break:'Intermission',issues:'Technical issues',next:'Next match',champion:'Tournament winner',results:'Results',sponsor:'Sponsor',bomb:'Bomb planted',scoreboard:'Scoreboard',playerCard:'Player card',end:'Thanks for watching'};
export type Scene=keyof typeof scenes;
/** Cards of the HUD at the end of a round, the most important one first. They come on their own in every mode and cannot be taken. */
export const moments:Scene[]=['ace','clutchWin','roundMvp','round'];
/** Scenes that no longer exist, and what old links show now. The server has the same list for scenes that are taken. */
const replaced:Record<string,Scene>={match:'teams',lineups:'teams',player:'game',vetoStrip:'veto',timeout:'game',technical:'game',overtime:'game',
  economyForce:'economy',roundCtElimination:'round',roundTime:'round',roundExploded:'round',roundTElimination:'round',half:'scoreboard',series:'break'};
/** The scene for a name in a link, or undefined when there never was one. */
export const sceneNamed=(name?:string|null):Scene|undefined=>name&&Object.hasOwn(scenes,name)?name as Scene:name&&Object.hasOwn(replaced,name)?replaced[name]:undefined;
/** Scenes that keep the HUD on air. Switching between them must not rebuild it, or its animations get lost or replayed. */
export const hudScenes:Scene[]=['game','economy','bomb','scoreboard','playerCard',...moments];
/** Whether a scene fills the whole picture. In a break CS2 opens its own scoreboard, so ours covers it instead of lying on top. */
export const covers=(scene:Scene,game?:Pick<CS2GameState,'map'>|null)=>!hudScenes.includes(scene)||scene==='scoreboard'&&game?.map?.phase==='intermission';
/** No longer offered: the HUD shows the bomb itself, and "next" only repeated the teams of this match.
    Still valid, because saved sponsors, rules and OBS routes can name them. */
export const retired:Scene[]=['bomb','next'];
/** Scenes to choose from in lists. */
export const offered=Object.entries(scenes).filter(([k])=>!retired.includes(k as Scene)&&!moments.includes(k as Scene)) as [Scene,string][];
/** The group with the game HUD and its parts. */
export const hudGroup='In-game';
/** Order of the scene list in the Director. Every scene on offer belongs to exactly one group. */
export const sceneGroups:{name:string;scenes:Scene[]}[] = [
  {name:'Pre-match',scenes:['starting','teams','veto','loading']},
  {name:hudGroup,scenes:['game','scoreboard','playerCard','economy']},
  {name:'Break',scenes:['break','history','killMap','replay','sponsor','issues']},
  {name:'Post-match',scenes:['mvp','results','champion','end']},
];
/** Scenes that say nothing without game data. Until CS2 sends some, the preview of the Director fills them with invented data. */
export const gameScenes:Scene[]=['game','scoreboard','playerCard','economy','history','killMap','replay','mvp','results','champion'];
/** A part of the HUD that has nothing to show yet. It stays off air until CS2 sends data. The card of a chosen player works without. */
export const awaitsGame=(scene:Scene,program:Pick<Program,'player'>,game?:Pick<CS2GameState,'map'>|null)=>
  !game?.map&&scene!=='game'&&hudScenes.includes(scene)&&!(scene==='playerCard'&&!!program.player);
/** Previews with invented game data. They are not scenes and never go on air. */
export const samples:Record<string,string>={simulation:'Match simulation',clutch:'1v3 clutch','1v5':'1v5 clutch',duel:'1v1 duel',economyForce:'Economy, force buy',
  round:'Round won, bomb defused',roundCtElimination:'Round won, CT elimination',roundTime:'Round won, time ran out',
  roundExploded:'Round won, bomb exploded',roundTElimination:'Round won, T elimination',clutchWin:'Clutch won',ace:'Ace',roundMvp:'Round MVP',timeout:'Timeout',technical:'Technical pause',disconnect:'Player disconnected',half:'Halftime',overtime:'Overtime'};
/** Order of the samples in the Director. A sample that is in no group shows under "More". */
export const sampleGroups:{name:string;samples:string[]}[]=[
  {name:'In game',samples:['simulation','clutch','1v5','duel','economyForce']},
  {name:'Round won',samples:['round','roundCtElimination','roundTime','roundExploded','roundTElimination']},
  {name:'Round moments',samples:['clutchWin','ace','roundMvp']},
  {name:'Play stopped',samples:['timeout','technical','disconnect','half','overtime']},
];
/** The samples under their groups, as keys and names, with a "More" group for any sample left out of them. */
export function groupedSamples(list:Record<string,string>=samples){
  const listed=new Set(sampleGroups.flatMap(g=>g.samples));
  const groups=sampleGroups.map(g=>({name:g.name,items:g.samples.filter(k=>k in list).map(k=>[k,list[k]] as [string,string])}));
  const rest=Object.entries(list).filter(([k])=>!listed.has(k));
  return [...groups,{name:'More',items:rest}].filter(g=>g.items.length);
}
export type Rule={enabled:boolean;duration:number;priority:number;cooldown:number;transition:'cut'|'fade'};
/** `was` is the rule it replaces, null when there was none, so a change somebody else just made is not lost. */
export type SavedRule=Rule&{was:Rule|null}|{remove:true;was:Rule};
/** The same for limits, where only the changed ones are sent. */
export type SavedCard=Partial<Card>&{was:Partial<Card>}|{remove:true;was:Card};
/** Parts of the HUD that can be switched off. The server knows the same keys. */
export const layers:Record<string,string>={score:'Score',radar:'Radar',zoom:'Radar zoom on the bomb',feed:'Kill feed',teams:'Teams',stats:'Player stats',economy:'Economy',series:'Series',sponsor:'Sponsor',callouts:'Callouts',moments:'Round moments',logos:'Team logos'};
/** Only Pivotal One draws these separately. */
const details:Record<string,string>={money:'Player money',record:'Kills and deaths',utility:'Team utility',bomb:'Bomb timer',damage:'Damage numbers',habits:'Usual position'};
export const layersOf=(component='pivotal-one')=>Object.entries(component==='pivotal-one'?{...layers,...details}:layers);
/** The same layers, grouped by where they sit on the HUD. */
const areas:[string,string[]][]=[['Score bar',['score','logos','series','callouts','bomb']],['Teams and players',['teams','money','record','utility','stats','habits']],
  ['Map and action',['radar','zoom','feed','damage','moments']],['Scenes',['economy','sponsor']]];
export const layerGroups=(component='pivotal-one')=>{
  const all=Object.fromEntries(layersOf(component)),grouped=areas.flatMap(([,keys])=>keys);
  const rest=Object.keys(all).filter(k=>!grouped.includes(k));
  return [...areas,...rest.length?[['More',rest] as [string,string[]]]:[]]
    .map(([name,keys])=>({name,layers:keys.filter(k=>k in all).map(k=>[k,all[k]] as [string,string])})).filter(g=>g.layers.length);
};
/** What the HUD itself hides in every match. */
export const hiddenByHud=(match?:{hud_hidden?:string}|null):string[]=>JSON.parse(match?.hud_hidden||'[]');
/** Seconds a layer is still shown for, 0 when it is not. */
export const layerLeft=(program:Program,key:string,now:number)=>Math.max(0,Math.ceil(((program.shown?.[key]??0)-now)/1000));
/** Layers shown for a moment, as one text, so it only changes when one starts or ends. */
export const shownNow=(program:Program,now:number)=>Object.entries(program.shown??{}).filter(([,until])=>until>now).map(([k])=>k).join();
/** The program with everything that is hidden. `shown` are the layers that are on for a moment, whatever hides them. */
export const withHud=(program:Program,match?:{hud_hidden?:string}|null,shown=''):Program=>{
  const extra=hiddenByHud(match),on=shown?shown.split(','):[];
  return extra.length||on.length?{...program,hidden:[...new Set([...program.hidden,...extra])].filter(k=>!on.includes(k))}:program;
};
/** When a player on a run gets a card in the buy time. `any` and `same` are rounds between two cards, for anyone and for the same player. */
export type Card={kills:number;rounds:number;any:number;same:number;seconds:number};
/** The moments of a match that have a running order, with the names of the server. */
export type Stage='warmup'|'buy'|'timeout'|'intermission'|'gameover';
/** One scene in a queue. `seconds` 0 keeps it until the moment ends. With `run` it is skipped unless a player is on a run. */
export type Queued={scene:Scene;seconds:number;run?:true}&Options;
/** What was chosen for a scene in a queue, as when it is taken by hand. `player` is an ID, or "observed" for whoever is watched then.
    A player card without one picks its player itself. */
export type Options={title?:string;player?:string;round?:string;sponsor?:number};
export type Program = {
  scene:Scene|null;transition:'cut'|'fade';takenAt:number;seconds:number;title:string;player:string;sponsor:number;
  /** The round to replay, such as "de_nuke/7". Empty for the best one of the last half. */
  round?:string;
  hidden:string[];
  /** Hidden layers that are shown for a moment, each with the time it ends. */
  shown?:Record<string,number>;
  /** The rules that count. Those in `ownRules` belong to the match, the others to its `station`. */
  rules:Partial<Record<Scene,Rule>>;ownRules:Scene[];station?:string;
  /** What was planned in place of the standard order, for the next time each moment comes. `from` is when the first scene began, 0 when it begins with the moment. */
  queue:Partial<Record<Stage,{items:Queued[];from:number}>>;
  /** The queue of the manual mode. It belongs to no moment and only moves on when somebody takes the next scene. */
  rundown?:Queued[];
  /** Since when a live match waits for game data after a restart of the server, which forgets the last data. */
  lost?:number;
  /** Only in an output: the seconds of the scene that is on from a queue, 0 until its moment ends. */
  planned?:number;
  /** The limits that count: those of the match (`ownCard`), of its station (then `cardStation` is its name), or the standard. */
  card:Card;ownCard:Card|null;cardStation?:string;
  mode: 'manual' | 'assist' | 'auto';
  clear: boolean;
  cameras: boolean;
  duel: boolean;
  clutch: boolean;
  override: {round:string; focus:boolean} | null;
};
export const defaults: Program = {scene:null,transition:'cut',takenAt:0,seconds:0,title:'',player:'',sponsor:0,hidden:[],shown:{},rules:{},ownRules:[],queue:{},card:{kills:6,rounds:3,any:3,same:6,seconds:6},ownCard:null,mode:'auto',clear:false,cameras:true,duel:true,clutch:true,override:null};
/** The program for an automatic scene. Nothing chosen for an earlier scene taken by hand counts for it, but what was chosen for its place in the queue. */
export function forCue(program:Program,item?:Queued):Program {
  const base={...program,scene:null,title:'',player:'',round:'',sponsor:item?.sponsor??0,seconds:0,takenAt:0,planned:item?.seconds};
  if(!item||item.scene==='playerCard'&&!item.player)return base;
  return {...base,scene:item.scene,title:item.title??'',round:item.round??'',player:item.player==='observed'?'':item.player??''};
}
/** Server times become local times, so a timed scene lasts as long on a computer whose clock is off. */
export const localProgram = (program:Program,sent:number|undefined,now:number):Program =>
  sent ? {...program,lost:program.lost&&program.lost+now-sent,takenAt:program.takenAt&&program.takenAt+now-sent,
    shown:Object.fromEntries(Object.entries(program.shown??{}).map(([k,until])=>[k,until+now-sent])),
    queue:Object.fromEntries(Object.entries(program.queue??{}).map(([k,q])=>[k,{...q,from:q.from&&q.from+now-sent}]))} : program;
/** The same for the times in the game data. Changes `game` itself, which has just arrived. */
export function localGame(game:CS2GameState,sent:number|undefined,now:number):CS2GameState {
  const skew=now-(sent??game.received??now),{opening,multi,items}=game.events??{};
  if(game.received)game.received+=skew;
  if(game.since)game.since+=skew;
  for(const gone of game.absent??[])gone.since+=skew;
  for(const news of [opening,multi?.CT,multi?.T,items?.CT,items?.T])if(news)news.at+=skew;
  return game;
}
export type Player = NonNullable<CS2GameState['allplayers']>[string];

export function detectClutch(game?: CS2GameState | null) {
  if (game?.map?.phase !== 'live' || game.round?.phase !== 'live' || !game.allplayers) return null;
  const roster = Object.entries(game.allplayers).filter(([,p])=>p.team==='CT'||p.team==='T');
  if (['CT','T'].some(side=>roster.filter(([,p])=>p.team===side).length!==5)) return null;
  if (roster.some(([,p])=>!Number.isFinite(p.state?.health))) return null;
  const alive = roster.filter(([,p])=>p.state.health>0).map(([id,p])=>({...p,steamid:p.steamid || id}));
  const left = alive.filter(p=>p.team===(game.team1Side || 'CT'));
  const right = alive.filter(p=>p.team!==(game.team1Side || 'CT'));
  if (!left.length || !right.length || Math.min(left.length,right.length)!==1) return null;
  const duel = left.length===right.length;
  const solo = duel ? null : left.length===1 ? left[0] : right[0];
  const watchingSolo=!!solo && !!game.player?.steamid && game.player.steamid===solo.steamid;
  return {left,right,solo,duel,watchingSolo,label:'1v'+Math.max(left.length,right.length),round:game.map.name+'/'+game.map.round};
}

export type Clutch = NonNullable<ReturnType<typeof detectClutch>>;
export function onAir(program:Program, situation:Clutch|null) {
  if (program.clear || !situation) return false;
  if (program.override?.round===situation.round) return program.override.focus;
  return program.mode==='auto' && (situation.duel ? program.duel : program.clutch && situation.watchingSolo);
}
