import db from './database/schema';
import {film,installTracks,newTape,saveTrack,spotOf,type Tape} from './tracks';
import {forgetStats} from './playerStats';

export const scenes = ['game','starting','match','teams','player','veto','loading','timeout','technical','half','overtime','economy','round','clutchWin','ace','roundMvp','history','killMap','replay','mvp','break','issues','next','champion','results','series','sponsor','cameras','bomb','scoreboard','playerCard','vetoStrip','lineups','end'] as const;
export type Scene = typeof scenes[number];
/** Scenes that no longer exist or that the HUD shows itself, and what is taken in their place. Saved rules, sponsors and HUD templates may still name them. */
const replaced:Partial<Record<Scene,Scene>>={match:'teams',lineups:'teams',player:'game',vetoStrip:'veto',timeout:'game',technical:'game',overtime:'game',
  half:'scoreboard',series:'break',round:'game',clutchWin:'game',ace:'game',roundMvp:'game'};
const currentScene=(scene:Scene|null)=>scene&&(replaced[scene]??scene);
/** `adr` is no longer drawn. Saved programs may still hide it. */
export const layers=['score','radar','zoom','feed','teams','stats','economy','series','sponsor','callouts','moments',
  'logos','money','record','adr','utility','bomb','damage','habits'];
/** Names of layers to hide, or null when the list is not valid. */
export const readHidden=(v:unknown):string[]|null=>Array.isArray(v)&&v.every(l=>layers.includes(l))?[...new Set<string>(v)]:null;
export type Rule = {enabled:boolean;duration:number;priority:number;cooldown:number;transition:'cut'|'fade'};
/** When a player on a run gets a card in the buy time: `kills` over `rounds` rounds in a row, shown for `seconds`.
    `any` is the number of rounds between two cards, `same` the number before the same player gets another one. */
export type Card = {kills:number;rounds:number;any:number;same:number;seconds:number};
export const standardCard:Card={kills:6,rounds:3,any:3,same:6,seconds:6};
const cardLimits:Card={kills:50,rounds:10,any:30,same:30,seconds:30};
/** Whether a rule or the limits go back to what counts without them. */
export const removes=(v:unknown)=>v===null||(v as {remove?:unknown}|undefined)?.remove===true;
/** Whether somebody else changed limits since the form that sends this read them as `was`. */
export const cardChanged=(prev:Card,v:unknown)=>Object.entries((v as {was?:Partial<Card>}|null|undefined)?.was??{}).some(([key,n])=>prev[key as keyof Card]!==n);
/** The limits with a change applied, or null when the change is not valid. */
export function changeCard(prev:Card,v:unknown):Card|null {
  if(!v||typeof v!=='object')return null;
  const {was:_,...change}=v as Partial<Card>&{was?:unknown};
  const card={...prev,...change};
  if(Object.keys(card).some(key=>!(key in cardLimits))||
     (Object.keys(cardLimits) as (keyof Card)[]).some(key=>!Number.isInteger(card[key])||card[key]<1||card[key]>cardLimits[key])) return null;
  return card;
}
export type Rules = Partial<Record<Scene,Rule>>;
/** The rules with a change applied, or null when the change is not valid. A scene set to null or `remove` loses its rule. */
export function changeRules(prev:Rules,v:unknown):Rules|null {
  if(!v||typeof v!=='object')return null;
  const next={...prev};
  for(const [key,r] of Object.entries(v) as [Scene,Rule][]){
    if(!scenes.includes(key))return null;
    if(removes(r)){delete next[key];continue;}
    if(typeof r?.enabled!=='boolean'||!['fade','cut'].includes(r.transition)||
       ![r.duration,r.priority,r.cooldown].every(n=>Number.isInteger(n)&&n>=0&&n<=3600)) return null;
    next[key]={enabled:r.enabled,duration:r.duration,priority:r.priority,cooldown:r.cooldown,transition:r.transition};
  }
  return next;
}
/** Whether somebody else changed a rule since the form that sends it read it. Without `was` nothing is checked. */
export const rulesChanged=(prev:Rules,v:unknown)=>{
  const text=(r?:Rule|null)=>r?JSON.stringify([r.enabled,r.duration,r.priority,r.cooldown,r.transition]):'';
  return !!v&&typeof v==='object'&&Object.entries(v as Record<string,{was?:Rule|null}|null>).some(([scene,r])=>r?.was!==undefined&&text(prev[scene as Scene])!==text(r.was));
};
/** The moments of a match that have a running order. */
const stages=['warmup','buy','timeout','intermission','gameover'] as const;
export type Stage=typeof stages[number];
/** One scene in a queue. `seconds` 0 keeps it until the moment ends. With `run` it is skipped unless a player is on a run.
    The rest is what was chosen for it, as when it is taken by hand. `player` is an ID, or "observed" for whoever is watched then. */
export type Queued={scene:Scene;seconds:number;run?:true;title?:string;player?:string;round?:string;sponsor?:number};
/** The scenes of a queue with nothing but what belongs there, or null when one is not valid. */
function readItems(items:unknown,most:number):Queued[]|null {
  if(!Array.isArray(items)||items.length>most)return null;
  const list:Queued[]=[];
  for(const i of items as (Queued|null)[]){
    if(!i||!scenes.includes(i.scene)||!Number.isInteger(i.seconds)||i.seconds<0||i.seconds>3600)return null;
    const {title='',player='',round='',sponsor=0}=i;
    if([title,player,round].some(v=>typeof v!=='string'||v.length>120)||!Number.isSafeInteger(sponsor)||sponsor<0)return null;
    list.push({scene:currentScene(i.scene)!,seconds:i.seconds,...(i.run===true&&{run:true as const}),
      ...(title&&{title}),...(player&&{player}),...(round&&{round}),...(sponsor&&{sponsor})});
  }
  return list;
}
/** Whether a list was changed by somebody else since the Director that sends a new one read it. `was` is missing when nobody has to check. */
const changed=(now:Queued[]|undefined,was:unknown,most:number)=>was!==undefined&&JSON.stringify(was===null?null:readItems(was,most))!==JSON.stringify(now??null);
/** The change would undo one that somebody else just made. */
export function conflicts(prev:Program,patch:unknown):boolean {
  const {queue,rundown,next,rules}=(patch??{}) as {rules?:unknown;queue?:{stage:Stage;was?:unknown};rundown?:{was?:unknown};next?:unknown};
  return !!queue&&changed(prev.queue[queue.stage]?.items,queue.was,12)||!!rundown&&changed(prev.rundown,rundown.was,30)||next!==undefined&&next!==prev.rundown.length||rulesChanged(prev.rules,rules);
}
/** What the Director planned in place of the standard running order, for the next time each moment comes.
    `from` is when the first scene began, 0 when it begins with the moment. */
export type Queue=Partial<Record<Stage,{items:Queued[];from:number}>>;
/** The queue with a change applied, or null when the change is not valid. Without items the standard order returns. */
export function changeQueue(prev:Queue,v:unknown):Queue|null {
  const {stage,items,age}=(v??{}) as {stage?:Stage;items?:Queued[]|null;age?:number};
  if(!stage||!stages.includes(stage))return null;
  const next={...prev};
  if(items===null){delete next[stage];return next;}
  const list=readItems(items,12);
  if(!list||(age!==undefined&&(!Number.isInteger(age)||age<0||age>86400000)))return null;
  next[stage]={items:list,from:age===undefined?0:Date.now()-age};
  return next;
}
export type Program = {
  mode:'manual'|'assist'|'auto'; clear:boolean; cameras:boolean; duel:boolean; clutch:boolean;
  override:null | {round:string;focus:boolean};
  scene:Scene|null; transition:'cut'|'fade'; takenAt:number; seconds:number;
  title:string; player:string; sponsor:number; hidden:string[];
  /** The round to replay, such as "de_nuke/7". Empty for the best one of the last half. */
  round:string;
  /** Hidden layers that are shown for a moment, each with the time it ends. */
  shown:Record<string,number>;
  /** Rules of this match only. They come before those of its station. */
  rules:Rules;
  queue:Queue;
  /** The queue of the manual mode. It belongs to no moment and only moves on when somebody takes the next scene. */
  rundown:Queued[];
  /** Limits of this match only. Without them those of its station count, then the standard. */
  ownCard:Card|null;
};
export const initial:Program={mode:'auto',clear:false,cameras:true,duel:true,clutch:true,override:null,
  scene:null,transition:'cut',takenAt:0,seconds:0,title:'',player:'',round:'',sponsor:0,hidden:[],shown:{},rules:{},queue:{},rundown:[],ownCard:null};
/** A saved program. Earlier ones always held `card`, so only a changed one was chosen for the match. */
export function restore(text:string):Program {
  const {card,...saved}=JSON.parse(text);
  const chosen=card&&(Object.keys(standardCard) as (keyof Card)[]).some(key=>card[key]!==standardCard[key]);
  const program:Program={...initial,...(chosen?{ownCard:card}:{}),...saved};
  return {...program,scene:currentScene(program.scene)};
}

export function installProduction() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS production (
      match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
      program TEXT, held INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS rounds (
      match_id TEXT REFERENCES matches(id) ON DELETE CASCADE, map TEXT, n INTEGER,
      data TEXT NOT NULL, PRIMARY KEY(match_id,map,n));
    CREATE TABLE IF NOT EXISTS sponsors (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, logo TEXT NOT NULL, group_name TEXT NOT NULL,
      seconds INTEGER NOT NULL, placement TEXT NOT NULL, screens TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS assignments (
      sponsor_id INTEGER REFERENCES sponsors(id) ON DELETE CASCADE,
      tournament_id INTEGER REFERENCES tournaments(id) ON DELETE CASCADE,
      PRIMARY KEY(sponsor_id,tournament_id));
    CREATE TABLE IF NOT EXISTS exposures (
      match_id TEXT REFERENCES matches(id) ON DELETE CASCADE, sponsor_id INTEGER REFERENCES sponsors(id) ON DELETE CASCADE,
      impressions INTEGER DEFAULT 0, seconds INTEGER DEFAULT 0, PRIMARY KEY(match_id,sponsor_id));
    CREATE TABLE IF NOT EXISTS calibration (
      player_id INTEGER PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE, zoom REAL, x INTEGER, y INTEGER, mirror INTEGER, delay INTEGER);
  `);
  installTracks();
  const sponsorColumns=(db.pragma('table_info(sponsors)') as {name:string}[]).map(c=>c.name);
  if(!sponsorColumns.includes('light'))
    db.exec('ALTER TABLE sponsors ADD COLUMN light INTEGER NOT NULL DEFAULT 0');
  // The brand color is the plate behind the logo. It took the place of a light plate, which becomes a light color.
  if(!sponsorColumns.includes('color')){
    db.exec('ALTER TABLE sponsors ADD COLUMN color TEXT');
    db.exec("UPDATE sponsors SET color='#e9ebef' WHERE light=1");
  }
  // Scenes that were merged into others, or that the HUD now shows itself. Their sponsors move along.
  // Pauses go to the break, never to the game HUD: that would put them on screen during every round.
  const moved:[Scene,Scene][]=[['match','teams'],['lineups','teams'],['player','teams'],['series','break'],['vetoStrip','veto'],
    ['timeout','break'],['technical','break'],['half','break'],['overtime','break']];
  for(const [old,now] of moved)
    db.prepare(`UPDATE sponsors SET screens=(SELECT json_group_array(DISTINCT CASE value WHEN @old THEN @now ELSE value END) FROM json_each(screens))
      WHERE EXISTS (SELECT 1 FROM json_each(screens) WHERE value=@old)`).run({old,now});
}

export function changeProgram(prev:Program,patch:Record<string,unknown>,map?:{phase:string;name:string;round:number},card:Card=standardCard):Program|null {
  const next={...prev};
  if (!patch || !Object.keys(patch).length) return null;
  for(const [k,v] of Object.entries(patch)){
    if(k==='mode' && (v==='manual'||v==='assist'||v==='auto')) { next.mode=v;next.override=null; }
    else if((k==='clear'||k==='cameras'||k==='clutch'||k==='duel') && typeof v==='boolean') next[k]=v;
    else if(k==='focus' && (v===null||typeof v==='boolean')) {
      if(v!==null && map?.phase!=='live') return null;
      next.override=v===null?null:{round:map!.name+'/'+map!.round,focus:v};
    } else if(k==='scene' && (v===null || scenes.includes(v as Scene))){
      next.scene=currentScene(v as Scene|null);next.takenAt=Date.now();
    } else if(k==='transition' && (v==='cut'||v==='fade')) next.transition=v;
    else if((k==='title'||k==='player'||k==='round') && typeof v==='string' && v.length<=120) next[k]=v;
    else if((k==='seconds'||k==='sponsor') && typeof v==='number' && Number.isSafeInteger(v) && v>=0 && v<=86400) next[k]=v;
    else if(k==='hidden'){
      const hidden=readHidden(v);
      if(!hidden) return null;
      next.hidden=hidden;
    }
    else if(k==='hide'){
      // One layer at a time, so two people do not undo each other. `hidden` replaces the whole list.
      const change=Object.entries(v??{});
      if(!change.length||change.some(([layer,off])=>!layers.includes(layer)||typeof off!=='boolean')) return null;
      next.hidden=[...next.hidden.filter(l=>!change.some(([layer])=>layer===l)),...change.filter(([,off])=>off).map(([layer])=>layer)];
    }
    else if(k==='show'){
      if(!v||typeof v!=='object'||Array.isArray(v)) return null;
      const now=Date.now(),shown=Object.fromEntries(Object.entries(prev.shown).filter(([,until])=>until>now));
      for(const [layer,seconds] of Object.entries(v as Record<string,unknown>)){
        if(!layers.includes(layer)||typeof seconds!=='number'||!Number.isInteger(seconds)||seconds<0||seconds>3600) return null;
        if(seconds)shown[layer]=now+seconds*1000;else delete shown[layer];
      }
      next.shown=shown;
    }
    else if(k==='rules'){
      const rules=changeRules(prev.rules,v);
      if(!rules) return null;
      next.rules=rules;
    } else if(k==='queue'){
      const queue=changeQueue(prev.queue,v);
      if(!queue) return null;
      next.queue=queue;
    } else if(k==='rundown'){
      // One scene is added to whatever is planned now. A new list says in `was` which one it replaces.
      const {items,add}=(v??{}) as {items?:unknown;add?:Queued};
      const rundown=readItems(add?[...prev.rundown,add]:items,30);
      if(!rundown) return null;
      next.rundown=rundown;
    } else if(k==='next'){
      // `v` is the length of the queue the operator saw. Two presses at once then take one scene, not two.
      const [item,...rest]=prev.rundown;
      if(!item||v!==prev.rundown.length||next.mode!=='manual') return null;
      const {scene,seconds,title='',player='',round='',sponsor=0}=item;
      Object.assign(next,{scene,seconds,title,round,sponsor,player:player==='observed'?'':player,rundown:rest,clear:false,takenAt:Date.now()});
    } else if(k==='card'){
      next.ownCard=removes(v)?null:changeCard(card,v);
      if(!removes(v)&&!next.ownCard) return null;
    } else return null;
  }
  return next;
}

/** A kill of a round: when it happened, by whom if that is certain, the team that got it, and where the victim fell. */
export type KillSpot={at:number;killer?:string;victim:string;team:1|2;first:boolean;spot:number[]};
/** Seconds after the buy time at which it is saved where everyone stands. */
const marks=[5,10,15];
/** The one of them that says where a player goes, and how long after the buy time the HUD talks about it. */
const HABIT=10;
const EARLY=20;
/** How many seconds late a position still counts. Without game data for longer, that moment has none. */
const LATE=1.5;
type Member={team:string;name:string;position?:string;forward?:string;state?:Record<string,number>;match_stats?:Record<string,number>;weapons?:Record<string,{name?:string}>};
interface Packet {map:{round:number;name:string;phase:string;team_ct:{score:number};team_t:{score:number}};
  round?:{phase:string;win_team:string;bomb?:string};phase_countdowns?:{phase?:unknown};allplayers?:Record<string,Member>;bomb?:{state?:string;player?:string;position?:string};grenades?:Record<string,{type?:string}|null>;team1Side:string}
export type Hot={id:string;kills:number;rounds:number};
type Finished={n:number;players:{steam:string;frags?:number}[]};
/** The player on a run after round `n`. Earlier cards are worked out again from the rounds, so a restart changes nothing. */
export function onRun(rows:Finished[],n:number,card:Card=standardCard):Hot|null {
  const byRound=new Map(rows.map(r=>[r.n,r.players])),cards=new Map<string,number>();
  let last=-Infinity,hot:Hot|null=null;
  for(let round=card.rounds;round<=n;round++){
    hot=null;
    const window=Array.from({length:card.rounds},(_,i)=>byRound.get(round-i));
    if(round-last<card.any||window.some(players=>!players))continue;
    const kills=new Map<string,number>();
    for(const p of window.flatMap(players=>players!))kills.set(p.steam,(kills.get(p.steam)??0)+(p.frags??0));
    const [best]=[...kills].filter(([id,k])=>k>=card.kills&&round-(cards.get(id)??-Infinity)>=card.same).sort((a,b)=>b[1]-a[1]);
    if(!best)continue;
    hot={id:best[0],kills:best[1],rounds:card.rounds};
    last=round;cards.set(best[0],round);
  }
  return hot;
}
/** News about the bomb or an AWP changing hands, the latest one by side. */
export type Item={kind:'bombDropped'|'bombPicked'|'awp';name:string;at:number};
type Situation={items:Partial<Record<string,Item>>;bomb?:string;carrier?:string;n:number;map:string;clutches:Record<string,{id:string;count:number}>;begun?:boolean;live?:boolean;ended?:boolean;opening?:string;opened?:string;openedAt?:number;buys?:Record<string,number>;deaths:Record<string,number>;trades:string[];multi:Partial<Record<string,{id:string;name:string;count:number;at:number}>>;hot?:Hot|null;interrupted:boolean;uncertain:boolean;planted:boolean;previous:Record<string,Member>;first:boolean;kills:KillSpot[];positions:Record<string,Record<number,number[]>>;began?:number;over?:number;
  /** The round as the replay shows it, until it is saved. */
  tape?:Tape};
/** Who killed whom in one update. Certain only when a single player of a side has as many new kills as opponents died,
    so a double kill and two players who kill each other count, two killers of one side do not. The kill feed does the same. */
export const creditKills=(killers:{key:string;team:string;gained:number}[],dead:{key:string;team:string}[])=>killers.flatMap(k=>{
  const victims=dead.filter(v=>v.team!==k.team);
  return killers.filter(o=>o.team===k.team).length===1&&victims.length===k.gained?victims.map(v=>({killer:k.key,victim:v.key})):[];
});
const trackers=new Map<string,Situation>();
const moments=new Map<string,{key:string;since:number}>();
export const forget=(id:string)=>{trackers.delete(id);moments.delete(id);forgetStats(id);};
/** When the current moment began, such as a buy time or a timeout. Every output and the Director time their scenes from it. */
export function since(id:string,p:Packet,now:number){
  const {map,round}=p;
  const pause=[map.phase,String(p.phase_countdowns?.phase||'')].find(v=>/^(timeout|paused|technical)/.test(v));
  // The last round of a half is over before the break starts. Both count as one moment, so its cards are not repeated.
  const part=['warmup','gameover'].includes(map.phase)?map.phase:pause||(round?.phase==='over'?'over':map.phase==='intermission'?map.phase:round?.phase);
  const key=map.name+'/'+part,old=moments.get(id);
  if(old?.key===key)return old.since;
  moments.set(id,{key,since:now});
  return now;
}
/** Play goes on: buy time or a live round, without any pause. */
export const playing=({map,round,phase_countdowns:clock}:Packet)=>map.phase==='live'&&['freezetime','live'].includes(round?.phase||'')&&
  !/^(timeout|paused|technical)/.test(String(clock?.phase||''));
/** In auto, a scene taken by hand without a time ends when play goes on, so a forgotten one never covers the next round. */
export const release=(program:Program):Program|null=>program.mode==='auto'&&program.scene&&!program.seconds
  ?{...program,scene:null,title:'',sponsor:0}:null;
/** Where a match stands: a moment with a running order, or play, the end of a round or a pause. */
export function stageOf({map,round,phase_countdowns:clock}:Pick<Packet,'map'|'round'|'phase_countdowns'>):Stage|'live'|'over'|'paused' {
  if(map.phase==='warmup'||map.phase==='gameover')return map.phase;
  const pause=[map.phase,String(clock?.phase||'')].find(v=>/^(timeout|paused|technical)/.test(v));
  if(pause)return pause.startsWith('timeout')?'timeout':'paused';
  if(map.phase==='intermission')return 'intermission';
  return round?.phase==='freezetime'?'buy':round?.phase==='over'?'over':'live';
}
export type Place={stage:ReturnType<typeof stageOf>;map:string};
/** A queue is meant for one time. It goes once its moment is over, and none is left for another map.
    A timeout or a pause interrupts the buy time, so its queue starts again after it. Null when nothing changes. */
export function settle(program:Program,was:Place,now:Place):Program|null {
  if(was.stage===now.stage&&was.map===now.map)return null;
  const queue={...program.queue};
  for(const stage of Object.keys(queue) as Stage[]){
    const moved=was.map!==now.map||(stage==='buy'&&now.stage==='gameover');
    const cut=stage==='buy'&&(now.stage==='timeout'||now.stage==='paused');
    if(stage===now.stage&&!(stage===was.stage&&moved))continue;
    if(moved||(stage===was.stage&&!cut)||(stage==='buy'&&now.stage==='live'&&was.stage!=='over'))delete queue[stage];
    else if(cut&&queue[stage]!.from)queue[stage]={...queue[stage]!,from:0};
  }
  return JSON.stringify(queue)===JSON.stringify(program.queue)?null:{...program,queue};
}
/** Whether the sponsor scene would show a logo. */
export const sponsored=(id:string)=>!!db.prepare(`SELECT 1 FROM sponsors s JOIN assignments a ON a.sponsor_id=s.id
  JOIN matches m ON m.tournament_id=a.tournament_id WHERE m.id=? AND EXISTS (SELECT 1 FROM json_each(s.screens) WHERE value='sponsor')`).get(id);
/** What the running order before a map depends on. */
export const lineup=(id:string)=>db.prepare(`SELECT COALESCE(SUM(status='completed'),0) AS played,
  COALESCE(SUM(veto_type IS NOT NULL AND map_id IS NOT NULL),0)>0 AS veto FROM match_maps WHERE match_id=?`).get(id) as {played:number;veto:number};
/** `clock` is the time in the game, which runs differently from the real one when a recording is played. */
export function record(id:string,p:Packet,card:Card=standardCard,clock=Date.now()){
  const map=p.map;
  if(map.phase==='warmup'||!p.allplayers) return;
  let t=trackers.get(id);
  // CS2 can raise the round number as soon as a round is over, before or after the score. The round being tracked stays the same.
  const done=map.team_ct.score+map.team_t.score,over=map.phase==='gameover'||p.round?.phase==='over';
  const n=!over?map.round+1:t?.map===map.name&&t.n===done+1?t.n:done;
  // After a knife round the match starts again at 0:0, so the first round is played twice. Only the second one counts.
  // A round restored from a backup is played again too, whether it was over or not.
  const again=!!t&&!over&&(t.ended?done<n:!!t.live&&p.round?.phase==='freezetime');
  if(!t||t.n!==n||t.map!==map.name||again){
    t={items:{},n,map:map.name,clutches:{},deaths:{},trades:[],multi:{},interrupted:false,uncertain:false,previous:{},planted:false,first:p.round?.phase==='freezetime',kills:[],positions:{}};
    trackers.set(id,t);
  }
  if(p.round?.phase==='live')t.live=true;
  if(over){t.ended=true;t.over??=clock;}
  // Only a start that was seen gives the time into the round.
  else if(p.round?.phase==='live'&&t.first)t.began??=clock;
  const roster=Object.entries(p.allplayers).filter(([,v])=>v?.team==='CT'||v?.team==='T');
  const complete=['CT','T'].every(side=>roster.filter(([,v])=>v.team===side && Number.isFinite(v.state?.health)).length===5);
  if(p.round?.bomb==='planted') t.planted=true;
  if(!over&&p.round?.phase==='live'&&t.began!==undefined){
    const into=(clock-t.began)/1000,mark=marks.find(m=>into>=m&&into<m+LATE);
    if(mark)for(const [steam,v] of roster){
      const spot=(v.state?.health??0)>0?spotOf(v.position):undefined;
      if(spot)(t.positions[steam]??={})[mark]??=spot;
    }
  }
  if(!over&&p.round?.phase==='live'&&t.began!==undefined)t.tape??=newTape();
  if(t.tape)film(t.tape,p,roster,(clock-t.began!)/1000,over);
  const killed=roster.filter(([key,v])=>t!.previous[key]?.state?.health && v.state?.health===0);
  const killers=roster.filter(([key,v])=>(v.state?.round_kills??0)>(t!.previous[key]?.state?.round_kills??Infinity));
  if(killed.length || killers.length){
    const gains=killers.map(([key,v])=>({key,team:v.team,gained:v.state!.round_kills-(t!.previous[key]?.state?.round_kills??0)}));
    const pairs=creditKills(gains,killed.map(([key,v])=>({key,team:v.team})));
    for(const [victim,v] of killed){
      const spot=spotOf(v.position)??spotOf(t.previous[victim].position);
      // The bomb and falls kill without a killer. They say nothing about where a team wins its fights.
      if(!spot||!gains.some(k=>k.team!==v.team))continue;
      t.kills.push({at:clock,killer:pairs.find(k=>k.victim===victim)?.killer,victim,team:v.team===p.team1Side?2:1,
        first:t.first&&!t.begun&&killed.length===1,spot});
    }
    // Every death needs its killer and every kill its victim.
    if(pairs.length===killed.length && pairs.length===gains.reduce((sum,k)=>sum+k.gained,0)){
      // Of several kills at once nobody can tell which was first, so the round then has no opening kill.
      if(!t.uncertain && t.first && !t.begun && pairs.length===1){t.opening=pairs[0].killer;t.opened=pairs[0].victim;t.openedAt=Date.now();}
      for(const {victim} of pairs) for(const [key,at] of Object.entries(t.deaths)) {
        const [dead,by]=key.split('/');
        if(by===victim && clock-at<=5000) t.trades.push(dead);
      }
      for(const {killer,victim} of pairs) t.deaths[victim+'/'+killer]=clock;
    } else t.uncertain=true;
    t.begun=true;
  }
  if(complete && p.round?.phase==='live'){
    // What both teams bought, taken before anyone drops a weapon.
    if(t.first) t.buys??=Object.fromEntries(['CT','T'].map(side=>[side,roster.filter(([,v])=>v.team===side).reduce((sum,[,v])=>sum+(v.state?.equip_value||0),0)]));
    for(const side of ['CT','T']){
      const alive=roster.filter(([,v])=>v.state!.health>0);
      const own=alive.filter(([,v])=>v.team===side);
      if(own.length===1 && alive.length>1) t.clutches[side]??={id:own[0][0],count:alive.length-1};
    }
  }
  // Only a kill seen here counts, so a restart of the server does not announce old ones. Five are an ace, which has its own card.
  for(const [key,v] of roster){
    const kills=v.state?.round_kills??0,before=t.previous[key]?.state?.round_kills;
    if(before!==undefined&&kills>before&&(kills===3||kills===4))t.multi[v.team]={id:key,name:v.name,count:kills,at:Date.now()};
  }
  // Worked out once per buy time, so changed limits count from the next one. Only in an undisturbed buy time. After a timeout the same card would come a second time.
  const buying=p.round?.phase==='freezetime'&&map.phase!=='intermission';
  if(buying&&!playing(p))t.interrupted=true;
  if(buying&&t.hot===undefined)t.hot=onRun((db.prepare('SELECT data FROM rounds WHERE match_id=? AND map=? ORDER BY n').pluck().all(id,map.name) as string[]).map(r=>JSON.parse(r)),n-1,card);
  const hot=buying&&!t.interrupted&&t.hot&&p.allplayers[t.hot.id]?t.hot:undefined;
  if(p.round?.phase==='live') items(t,p,roster);
  t.previous=p.allplayers;
  const win=p.round?.win_team || (map.phase==='gameover'?(map.team_ct.score>map.team_t.score?'CT':'T'):undefined);
  const clutch=win?t.clutches[win]:undefined;
  const players=roster.map(([steam,v])=>({steam,name:v.name,team:v.team===p.team1Side?1:2,side:v.team,
    ...v.match_stats,frags:v.state?.round_kills,hs:v.state?.round_killhs,damage:v.state?.round_totaldmg,
    utility:v.state?.round_utilitydmg,alive:(v.state?.health??0)>0,equipment:v.state?.equip_value,
    cash:v.state?.money,traded:t!.trades.includes(steam),opening:steam===t!.opening,opened:steam===t!.opened,
    clutch:t!.clutches[v.team]?.id===steam?t!.clutches[v.team].count:0,positions:t!.positions[steam]}));
  if(p.round?.phase==='over'||map.phase==='gameover'){
    const a=map.team_ct.score,b=map.team_t.score;
    const row={n,map:map.name,winner:win?(win===p.team1Side?1:2):null,ct:p.team1Side==='CT'?1:2,
      score:p.team1Side==='CT'?[a,b]:[b,a],players,complete,observed:t.first&&!t.uncertain,planted:t.planted,ending:p.round?.bomb,
      began:t.began,over:t.over,kills:t.kills};
    db.prepare(`INSERT INTO rounds VALUES (?,?,?,?) ON CONFLICT(match_id,map,n) DO UPDATE SET data=excluded.data
      WHERE json_array_length(excluded.data,'$.players')>=json_array_length(data,'$.players')
      AND (json_extract(excluded.data,'$.winner') IS NOT NULL OR json_extract(data,'$.winner') IS NULL)`).run(id,map.name,n,JSON.stringify(row));
    if(t.tape){saveTrack(id,map.name,n,t.tape);t.tape=undefined;}
  }
  const eco=!!win && !!t.buys && t.buys[win]<10000 && t.buys[win==='CT'?'T':'CT']>=20000;
  const opening=t.opening && t.openedAt?{id:t.opening,name:p.allplayers[t.opening]?.name,at:t.openedAt}:undefined;
  const early=!over&&p.round?.phase==='live'&&t.began!==undefined&&clock-t.began<EARLY*1000
    ?Object.fromEntries(Object.entries(t.positions).flatMap(([steam,at])=>at[HABIT]?[[steam,at[HABIT]]]:[])):undefined;
  return {early,eco,opening,hot,items:Object.keys(t.items).length?t.items:undefined,multi:Object.keys(t.multi).length?t.multi:undefined,clutch:clutch && {...clutch,name:p.allplayers[clutch.id]?.name},ace:players.find(v=>(v.frags??0)>=5)?.name};
}

const AWP=4750;
const hasAwp=(m?:Member)=>Object.values(m?.weapons||{}).some(w=>w?.name==='weapon_awp');
/** The bomb dropped or picked up, and an AWP that a player picked up instead of buying it. Buying stays open early in a round,
    so an AWP counts as picked up only if the player did not pay for one. */
function items(t:Situation,p:Packet,roster:[string,Member][]){
  const now=Date.now(),bomb=p.bomb?.state;
  if(bomb){
    const was=t.bomb;
    if(was==='carried'&&bomb==='dropped'){
      // A carrier who dies drops it too. The kill is the news then.
      const by=t.carrier?p.allplayers?.[t.carrier]:undefined;
      if(by?.state?.health!==0)t.items.T={kind:'bombDropped',name:by?.name||'',at:now};
    }
    if(was==='dropped'&&bomb==='carried'&&p.bomb?.player)t.items.T={kind:'bombPicked',name:p.allplayers?.[p.bomb.player]?.name||'',at:now};
    t.bomb=bomb;
    if(bomb==='carried')t.carrier=p.bomb?.player;
  }
  for(const [key,v] of roster){
    const before=t.previous[key];
    if(!before||hasAwp(before)||!hasAwp(v))continue;
    if((before.state?.money??0)-(v.state?.money??0)>=AWP)continue;
    t.items[v.team]={kind:'awp',name:v.name,at:now};
  }
}

/** Team 1 started on the other side: everything recorded for this map belongs to the other team. */
export function swapTeams(id:string,rowId:number){
  db.prepare('UPDATE match_maps SET team1_score=team2_score,team2_score=team1_score WHERE id=?').run(rowId);
  const rows=db.prepare(`SELECT map,n,data FROM rounds WHERE match_id=? AND map=(SELECT c.name FROM match_maps mm
    JOIN cs2_maps c ON c.id=mm.map_id WHERE mm.id=?)`).all(id,rowId) as {map:string;n:number;data:string}[];
  for(const row of rows){
    const r=JSON.parse(row.data);
    const data={...r,winner:r.winner&&3-r.winner,ct:3-r.ct,score:[r.score[1],r.score[0]],
      players:r.players.map((p:{team:number})=>({...p,team:3-p.team})),
      kills:r.kills?.map((k:KillSpot)=>({...k,team:3-k.team}))};
    db.prepare('UPDATE rounds SET data=? WHERE match_id=? AND map=? AND n=?').run(JSON.stringify(data),id,row.map,row.n);
  }
}

export const recover=db.transaction((id:string,action:string,mapId?:number,a=0,b=0)=>{
  if(action==='reset'){
    db.prepare("UPDATE match_maps SET status='upcoming',team1_score=0,team2_score=0,winner_team=NULL WHERE match_id=?").run(id);
    // Maps outside the veto came from the game. The next one may be different.
    db.prepare('UPDATE match_maps SET map_id=NULL WHERE match_id=? AND veto_type IS NULL AND map_number IS NULL').run(id);
    db.prepare("UPDATE matches SET status='upcoming' WHERE id=?").run(id);
    db.prepare('DELETE FROM rounds WHERE match_id=?').run(id);
  } else {
    const rows=db.prepare(`SELECT mm.id,c.name FROM match_maps mm JOIN cs2_maps c ON c.id=mm.map_id
      WHERE match_id=? AND mm.status IN ('live','completed') ORDER BY map_number IS NULL,map_number,veto_number`).all(id) as {id:number;name:string}[];
    const row=rows[rows.length-1];
    if(!row||row.id!==mapId||![a,b].every(n=>Number.isInteger(n)&&n>=0&&n<=999)) throw Error('Select the latest played map and valid scores.');
    db.prepare("UPDATE match_maps SET status='live',team1_score=?,team2_score=?,winner_team=NULL WHERE id=?").run(a,b,row.id);
    db.prepare("UPDATE matches SET status='live' WHERE id=?").run(id);
    db.prepare('DELETE FROM rounds WHERE match_id=? AND map=? AND n>?').run(id,row.name,a+b);
  }
  db.prepare('DELETE FROM results WHERE match_id=?').run(id);
  db.prepare('INSERT INTO production(match_id,held) VALUES (?,1) ON CONFLICT(match_id) DO UPDATE SET held=1,program=NULL').run(id);
});
