import {useEffect,useState,type CSSProperties,type ReactElement} from 'react';
import {SERVER_URL} from '@/config';
import type {CS2GameState,CS2Player as P,Starts} from '@/types/gamestate';
import type {Match,MatchMap,Player} from '@/types/catalog';
import Linger from '@/components/overlay/Linger';
import {ruleFor} from '@/director/automation';
import {moments,type Clutch,type Program,type Scene} from '@/director/program';
import type {Kill} from '@/hooks/useKillFeed';
import Camera from '@/pages/overlay/Camera';
import Radar from '@/components/overlay/Radar';
import LogoImage from '@/components/overlay/LogoImage';
import {formatWeaponName,getEquipmentIconUrl} from '@/utils/overlay';
import Flames from './Flames';
import {disconnected,HOT_STREAK,notice,streak} from './callouts';
import {useBomb} from './useBomb';
import {buyType,ending,lossBonus,wonBy} from './rounds';
import {count,fit} from './text';
import {sideColors} from './mint';
import {habit,placer} from '@/lib/zones';
import Feed from './Feed';
import Portrait from './Portrait';
import {nextHits,type Hits} from './hits';
import './font.css';
import './one.css';

type Props={game:CS2GameState;match:Match;maps:MatchMap[];players:Player[];program:Program;scene:Scene;focus:Clutch|null;kills:Kill[];settings:Record<string,string>;now:number;starts:Starts};
type Side='CT'|'T';
type Squad={side:Side;name:string;logo?:string;roster:P[];score:number;hot:boolean;losses:number;color:string;wins:number};
const LOW_HEALTH=25;
/** From here on a flash makes the photo so bright that the number on it turns dark. Counted from 0 to 255. */
const BLIND=128;
/** Seconds a bomb takes to explode and to be planted, for bars that stand alone. */
const FUSE=40,PLANT=3.2;
/** Seconds left on the bomb from which every player, also on the radar, shows what it would do to them. Earlier only the big cards do, since most would die. */
const RUN=15;
const money=(value?:number)=>value==null?'—':'$'+value.toLocaleString('en-US');
const weapons=(p:P)=>Object.values(p.weapons||{});
/** Main weapons. A Zeus, a melee weapon or a healthshot is never the one shown. */
const guns:string[]=['Rifle','SniperRifle','Shotgun','Machine Gun','Submachine Gun'];
const accent=(t:Squad)=>(sideColors(t.color) as CSSProperties);
function Weapon({p,active=false}:{p:P;active?:boolean}){
  const items=weapons(p);
  const w=(active&&items.find(w=>w.state==='active'))||items.find(w=>guns.includes(w.type))||items.find(w=>w.type==='Pistol');
  if(!w)return null;
  const name=w.type==='Knife'?'weapon_knife':w.name;
  return <img key={name} className="po-gun" alt={formatWeaponName(name)} src={SERVER_URL+getEquipmentIconUrl(name)} onError={e=>e.currentTarget.hidden=true}/>;
}
const grenades=(p:P)=>weapons(p).filter(w=>w.type==='Grenade').flatMap(w=>
  Array.from({length:w.name==='weapon_flashbang'&&w.ammo_reserve===2?2:1},()=>w.name));
/** A player carries at most four grenades: four fixed places, a dot where one is free. */
function Utility({p}:{p:P}){
  const held=grenades(p).slice(0,4);
  return <div className="po-util">{Array.from({length:4},(_,i)=>held[i]?
    <img key={held[i]+i} alt={formatWeaponName(held[i])} src={SERVER_URL+getEquipmentIconUrl(held[i])}/>:<i key={'free'+i}/>)}</div>;
}
/** Bullets in the magazine and the full magazines left. Since March 2026 a reload throws the rest of the magazine away, so CS2 counts the reserve in magazines. */
function Ammo({w}:{w?:NonNullable<P['weapons']>[string]}){
  if(w?.ammo_clip==null)return null;
  const mags=w.ammo_reserve??0;
  return <div className="po-mags" aria-label={w.ammo_clip+' in the magazine, '+count(mags,'magazine')+' left'}>
    <b>{w.ammo_clip}</b>
    {mags>3?<span>×{mags}</span>:<span className="po-pips">{Array.from({length:mags},(_,i)=><i key={i}/>)}</span>}
  </div>;
}
const totals=[['smokegrenade'],['flashbang'],['hegrenade'],['molotov','incgrenade'],['decoy']];
function TeamUtility({roster}:{roster:P[]}){
  const all=roster.filter(p=>p.state.health>0).flatMap(grenades).map(w=>w.replace('weapon_',''));
  const rows=totals.map(names=>({names,n:all.filter(w=>names.includes(w)).length})).filter(r=>r.n);
  if(!rows.length)return null;
  return <div className="po-totals">{rows.map(({names,n})=>
    <span key={names[0]}><img alt={formatWeaponName(names[0])} src={SERVER_URL+getEquipmentIconUrl(names[0])}/>{n}</span>)}</div>;
}
/** Flames rise behind the logo while the team wins round after round. */
function Logo({team}:{team:Squad}){
  return team.logo?<span className={'po-fire'+(team.hot?' hot':'')}><Flames url={team.logo} lit={team.hot}/><LogoImage className="po-logo" url={team.logo}/></span>:null;
}
/** Photo or the silhouette of the side, with the camera above it once that plays. */
function Face({player,profile,cam}:{player:P;profile?:Player;cam?:boolean}){
  return <div className="po-face">
    <Portrait name={player.name||''} url={profile?.picture_url} side={player.team}/>
    {cam&&profile?.camera_url&&<Camera key={profile.camera_url} inline profile={profile} name={player.name} url={profile.camera_url}/>}
  </div>;
}
/** How far a number moved with its last change. Zero until it changes on air. */
function useStep(value:number){
  const [step,setStep]=useState({value,by:0});
  if(step.value!==value)setStep({value,by:value-step.value});
  return step.by;
}
/** Players left. Jumps when one of them dies. */
function Left({n,color}:{n:number;color?:string}){
  const step=useStep(n);
  return <b key={n} className={step<0?'po-tick':undefined} style={{color}}>{n}</b>;
}
/** Health bar with a trail that catches up after damage. */
function Health({value}:{value:number}){
  const width=Math.min(100,value)+'%';
  return <><i className="po-trail" style={{width}}/><i style={{width}}/></>;
}
/** The bomb or the defuse kit on a badge in the side's color, then one shield: full for vest and helmet, half for a vest only. */
function Gear({p}:{p:P}){
  const bomb=weapons(p).some(w=>w.type==='C4'),kit=Boolean(p.state.defusekit),helmet=p.state.helmet;
  return <span className="po-gear">
    {(bomb||kit)&&<span className="po-badge"><img src={SERVER_URL+getEquipmentIconUrl(bomb?'c4':'defuser')} alt={bomb?'Bomb':'Defuse kit'}/></span>}
    {p.state.armor>0&&<svg className="po-shield" viewBox="0 0 20 23" role="img" aria-label={helmet?'Vest and helmet':'Vest only'}>
      <path d="M10 1.2 18.6 4v7.2c0 5.2-3.6 8.8-8.6 10.6C5 20 1.4 16.4 1.4 11.2V4z" fill={helmet?'currentColor':'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round"/>
      {!helmet&&<path d="M10 1.2v20.6C5 20 1.4 16.4 1.4 11.2V4z" fill="currentColor"/>}</svg>}
  </span>;
}
/** What the planted bomb would leave of a player who stays where they are. Nothing while it would not hurt them. */
function Blast({p}:{p:P}){
  const left=p.state.health_c4_preview;
  if(left==null||p.state.health<=0||left>=p.state.health)return null;
  return <span className={'po-blast'+(left<=0?' deadly':'')} aria-label={left<=0?'Would die to the bomb':'Would survive the bomb with '+left+' health'}>
    <img src={SERVER_URL+getEquipmentIconUrl('c4')} alt=""/>{left<=0?'Dies':left+' HP'}</span>;
}
/** Sound waves on a badge in the side's color while the player talks. In the corner of the photo, and in the same place when the player is dead. */
function Voice(){
  return <span className="po-badge po-voice" role="img" aria-label="Speaking"><svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M2 7.5h3.5L10 3.5v13l-4.5-4H2z" fill="currentColor"/><path d="M13 7a4.2 4.2 0 0 1 0 6M15.5 4.3a8 8 0 0 1 0 11.4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg></span>;
}
/** Damage of the watched player's latest hit, next to the crosshair. Red when it killed. */
function Damage({player}:{player:P}){
  const [hits,setHits]=useState<Hits>();
  const next=nextHits(hits,player.steamid,player.state,weapons(player).find(w=>w.state==='active')?.type);
  if(next!==hits)setHits(next);
  return next.hit?<b key={next.hit.n} className={'po-hit'+(next.hit.kill?' kill':'')}>{next.hit.damage}</b>:null;
}
/** Rolls to the new score when a round is won. Corrections and new maps just change the number. */
function Score({value,over}:{value:number;over:boolean}){
  const [score,setScore]=useState<{now:number;old?:number}>({now:value});
  if(score.now!==value)setScore({now:value,old:over&&value===score.now+1?score.now:undefined});
  const rolling=score.old!=null;
  return <>
    {rolling&&<i key={value} className="po-wash"/>}
    <strong className={rolling?'po-roll':undefined}>{rolling&&<i key={'old'+value} aria-hidden="true">{score.old}</i>}<b key={value}>{value}</b></strong>
  </>;
}
type Tally={kills:number;deaths:number};
/** Kills behind a crosshair, deaths behind a cross, so "18 5" needs no legend. Fixed columns keep them in line down the stack. */
function KD({kd}:{kd:Tally}){
  return <span className="po-kd" aria-label={count(kd.kills,'kill')+', '+count(kd.deaths,'death')}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 1v6M12 17v6M1 12h6M17 12h6"/></svg><span>{kd.kills}</span>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg><span>{kd.deaths}</span>
  </span>;
}
/** One player in a team stack. Only a death seen on air animates, not a row that appears already dead. `doing` is what they do at the bomb. */
function PlayerRow({p,profile,watched,cash,buying,blast,record,doing,speaking=false}:{p:P;profile?:Player;watched:boolean;cash:boolean;buying:boolean;blast:boolean;record?:Tally;doing?:string;speaking?:boolean}){
  const dead=p.state.health<=0;
  const [life,setLife]=useState({dead,fell:false});
  if(life.dead!==dead)setLife({dead,fell:dead});
  const kills=p.state.round_kills,step=useStep(kills);
  if(dead)return <div className={'po-dead'+(life.fell?' fell':'')}>
    {life.fell&&<Face player={p} profile={profile}/>}<small>{p.observer_slot}</small><b>{p.name}</b>{record&&<KD kd={record}/>}{speaking&&<Voice/>}
  </div>;
  const flashed=p.state.flashed||0,money$=money(p.state.money);
  return <div className={'po-row'+(watched?' watched':'')+(cash?' cash':'')+(flashed>=BLIND?' blind':'')+(p.state.health<=LOW_HEALTH?' low':'')} style={{'--flash':Math.min(1,flashed/255)} as CSSProperties}>
    <Face player={p} profile={profile}/><small>{p.observer_slot}</small>{speaking&&<Voice/>}
    <div className="po-lines">
      <div><b style={{fontSize:Math.max(17,fit(p.name||'',22,record?98:190))}}>{p.name}</b>{record&&<KD kd={record}/>}</div>
      <div><Utility p={p}/><Weapon active p={p}/></div>
    </div>
    <div className="po-life"><strong style={cash?{fontSize:fit(money$,27,92)}:undefined}>{cash?money$:p.state.health}</strong><Gear p={p}/></div>
    <div className="po-bar"><Health value={p.state.health}/></div>
    {doing?<em>{doing}</em>:!buying&&kills>0&&<em key={kills} className={step>0?'po-pop':undefined}>{count(kills,'kill')}</em>}
    {blast&&<Blast p={p}/>}
  </div>;
}
/** What the team bought and what it gets for a loss, above its players in the buy time. */
function Buy({team,game,reg}:{team:Squad;game:CS2GameState;reg:number}){
  const five=team.roster.length===5,round=game.map!.round;
  const value=five&&team.roster.every(p=>Number.isFinite(p.state.equip_value))?team.roster.reduce((s,p)=>s+p.state.equip_value,0):undefined;
  const left=five&&team.roster.every(p=>Number.isFinite(p.state.money))?team.roster.reduce((s,p)=>s+p.state.money,0):undefined;
  // The round before a bonus round is a pistol round in the same half, so the side has not changed.
  const bonus=game.map!.round_wins?.[String(round)]?.split('_')[0]?.toUpperCase()===team.side;
  return <>
    {value!=null&&<h2><span>{buyType(value,round,reg,{left,bonus})}</span><span aria-label={money(value)+' equipment'}>{money(value)}</span></h2>}
    {Number.isFinite(team.losses)&&<p>Next loss {money(lossBonus(team.losses))}</p>}
  </>;
}
/** The block between the scores: the clock or the bomb, what is going on, and a third line with the players left or the round. */
function Timer({game,match,bomb,teams,left,details}:{game:CS2GameState;match:Match;bomb:ReturnType<typeof useBomb>|null;teams:Squad[];
  /** Players left on each team, unless the cards below say it. */left?:number[];details:boolean}){
  const {map,round,phase_countdowns:clock}=game;
  if(!map)return null;
  if(map.phase==='gameover')return <div className="po-clock"><strong>Final</strong><span>Map over</span></div>;
  const planted=bomb?.planted,time=Math.max(0,Math.ceil(Number(clock?.phase_ends_in)));
  const reg=match.max_regulation_rounds||24,half=match.overtime_rounds_per_side||3;
  const over=round?.phase==='over',rest=map.phase==='intermission';
  const played=map.team_ct.score+map.team_t.score,no=over||rest?Math.max(1,played):map.round+1;
  const ot=Math.max(0,Math.floor((no-1-reg)/(half*2))+1);
  const name=(ot?'OT'+(ot>1?' '+ot:'')+' round ':'Round ')+no;
  const paused=[map.phase,clock?.phase].find(p=>p?.startsWith('timeout'));
  const caller=paused&&teams.find(t=>paused==='timeout_'+t.side.toLowerCase());
  const stop=notice(game,reg,half),technical=stop?.name==='Technical pause',warmup=map.phase==='warmup';
  const label=warmup?'Warmup':paused?'Timeout':stop?stop.name:rest?'Break':round?.phase==='freezetime'?'Buy time':over?'Round over':planted?'Bomb planted':name;
  const live=!warmup&&!paused&&!stop&&!rest&&!over&&round?.phase!=='freezetime';
  // The last seconds turn the block mint. Orange and blue are reserved for the two sides.
  const urgent=live&&!planted&&time<=20;
  const text=Number.isFinite(time)?Math.floor(time/60)+':'+String(time%60).padStart(2,'0'):'—';
  const beat=planted&&bomb.left!=null&&bomb.left>0&&bomb.left<=10?Math.ceil(bomb.left):0;
  const third=live?left&&<><Left n={left[0]} color="var(--a)"/> vs <Left n={left[1]} color="var(--b)"/></>:warmup?null:
    details&&caller?<b style={{color:caller.color,fontSize:fit(caller.name,24,150)}}>{caller.name}</b>:
    details&&stop?.detail?stop.detail[0].toUpperCase()+stop.detail.slice(1):name;
  const [a,b]=teams.map(t=>sideColors(t.color)),tone=planted?null:urgent?'--deep':'--side';
  return <div className={'po-clock'+(planted?' planted':urgent?' urgent':'')} style={{'--a':tone?a[tone]:'#fff','--b':tone?b[tone]:'#fff'} as CSSProperties}>
    {beat>0&&<i key={beat}/>}
    <strong>{planted?<img src={SERVER_URL+getEquipmentIconUrl('c4')} alt=""/>:technical&&!time?<svg viewBox="0 0 31 34" role="img" aria-label="Paused"><path d="M0 0h11v34H0zM20 0h11v34H20z" fill="currentColor"/></svg>:text}</strong>
    <span>{label}</span>{third&&<span>{third}</span>}
  </div>;
}
/** A countdown under the score of the team it belongs to. The bars of both teams share one scale and shrink towards the clock. */
function Line({icon,label,text,value,scale,team,index}:{icon:string;label:string;text?:string;value?:number;scale:number;team:Squad;index:number}){
  if(value==null&&!text)return null;
  return <div className={'po-line s'+index} style={accent(team)} aria-label={label}>
    <span><img src={SERVER_URL+getEquipmentIconUrl(icon)} alt=""/></span>{text&&<b>{text}</b>}
    {value!=null&&<><div><i style={{width:Math.min(1,value/scale)*100+'%'}}/></div><strong>{value.toFixed(1)} s</strong></>}
  </div>;
}
/** One player at the bottom center: photo or camera, name and health, the gun with its ammo and the armor, the health bar along the bottom edge. The observed player, the clutch and both sides of a duel use it. The player on air is `live` and gets the light panel. */
function Card({p,team,profile,cam,blast,mirror=false,live=true,extra=false,speaking=false}:{p:P;team:Squad;profile?:Player;cam?:boolean;blast:boolean;mirror?:boolean;live?:boolean;extra?:boolean;speaking?:boolean}){
  const gun=weapons(p).find(w=>w.state==='active');
  const kills=p.state.round_kills,held=extra?grenades(p).slice(0,4):[];
  return <article className={'po-card'+(mirror?' s1':'')+(live?' watched':'')+(p.state.health<=0?' dead':p.state.health<=LOW_HEALTH?' low':'')} style={accent(team)}>
    <Face player={p} profile={profile} cam={cam}/>
    {extra&&kills>0&&<em>{count(kills,'kill')}</em>}
    {blast&&<Blast p={p}/>}
    {held.length>0&&<div className="po-held">{held.map((n,i)=><img key={n+i} alt={formatWeaponName(n)} src={SERVER_URL+getEquipmentIconUrl(n)}/>)}</div>}
    {speaking&&<Voice/>}
    <div className="po-info">
      <div><h2 style={{fontSize:fit(p.name||'',42,extra?132:160)}}>{p.name}</h2><strong>{p.state.health}</strong></div>
      <div><span><Weapon active p={p}/><Ammo w={gun}/></span><Gear p={p}/></div>
    </div>
    <div className="po-bar"><Health value={p.state.health}/></div>
  </article>;
}
/** True for a moment after the observed player dies on air, so the card shows the death before it leaves. */
function useFall(p?:P){
  const id=p?.steamid,dead=!!p?.state&&p.state.health<=0;
  const [fall,setFall]=useState({id,dead,held:false});
  if(fall.id!==id||fall.dead!==dead)setFall({id,dead,held:dead&&fall.id===id&&!fall.dead});
  useEffect(()=>{
    if(!fall.held)return;
    const timer=window.setTimeout(()=>setFall(f=>({...f,held:false})),1300);
    return ()=>window.clearTimeout(timer);
  },[fall.held]);
  return dead&&fall.held;
}
type Pair={ids:string[];label:string};
/** The two players of a duel that just ended, for a moment after it ends. */
function useDuelEnd(focus:Clutch|null){
  const live:Pair|null=focus?.duel&&focus.left.length===1&&focus.right.length===1?{ids:[focus.left[0].steamid||'',focus.right[0].steamid||''],label:focus.label}:null;
  const [end,setEnd]=useState<{pair:Pair|null;ended:boolean}>({pair:live,ended:false});
  if(live&&(live.ids.join()!==end.pair?.ids.join()||end.ended))setEnd({pair:live,ended:false});
  else if(!live&&end.pair&&!end.ended)setEnd({pair:end.pair,ended:true});
  useEffect(()=>{
    if(!end.ended)return;
    const timer=window.setTimeout(()=>setEnd({pair:null,ended:false}),1600);
    return ()=>window.clearTimeout(timer);
  },[end.ended]);
  return !live&&end.ended?end.pair:null;
}
const reduced=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** When the observer switches players, the old player's details slide out while the new ones slide in. */
function Swap({id,children}:{id:string;children:ReactElement}){
  const [swap,setSwap]=useState<{id:string;old?:{id:string;card:ReactElement}}>({id});
  const [card,setCard]=useState(children);
  if(swap.id!==id)setSwap({id,old:{id:swap.id,card}});
  if(card!==children)setCard(children);
  useEffect(()=>{
    if(!swap.old)return;
    const timer=window.setTimeout(()=>setSwap(s=>({id:s.id})),reduced()?0:280);
    return ()=>window.clearTimeout(timer);
  },[swap.old]);
  return <>
    {swap.old&&<div key={swap.old.id} className="po-swap-out" style={{display:'contents'}}>{swap.old.card}</div>}
    <div key={id} className={swap.old?'po-swap-in':undefined} style={{display:'contents'}}>{children}</div>
  </>;
}
/** Where the watched player usually starts a round, and where they went this time once that is known. */
function Habit({player,starts,map,went}:{player:P;starts:Starts;map:MatchMap;went?:number[]}){
  const place=placer({name:map.map_name,radar_url:map.map_radar_url,radar_lower_url:map.map_radar_lower_url,pos_x:map.map_pos_x,pos_y:map.map_pos_y,scale:map.map_scale,threshold:map.map_threshold,zones:map.map_zones});
  const usual=place&&habit((starts[player.steamid]?.[player.team]??[]).map(s=>place(s).zone));
  if(!usual)return null;
  const now=went&&place(went).zone;
  return now&&now!==usual.name?<p key={now} className="po-habit"><b>{now}</b><span>this time, usually {usual.name}</span></p>
    :<p className="po-habit"><span>Usually</span><b>{usual.name}</b><span>{usual.rounds} of {usual.of} rounds</span></p>;
}
export default function PivotalOne({game,match,maps,players,program,scene,focus,kills,settings,now,starts}:Props){
  const {map,allplayers,player:observed}=game;
  const tracked=useBomb(game);
  const dying=useFall(observed?.state?observed:undefined);
  const duelEnd=useDuelEnd(focus);
  if(!map)return null;
  const show=(k:string)=>!program.hidden.includes(k);
  // After the last round CS2 already reports the next buy time, and the bomb still lies there.
  const final=map.phase==='gameover';
  const bomb=settings.show_bomb_timer!=='false'&&!final?tracked:null;
  const blast=Boolean(bomb?.planted),run=blast&&bomb?.left!=null&&bomb.left<=RUN;
  const freeze=game.round?.phase==='freezetime'&&!final,economy=scene==='economy'&&show('economy');
  const buying=economy||freeze;
  // The buy stays up for the whole buy time, unless the operator does not want the economy at all.
  const buys=economy||freeze&&show('economy')&&ruleFor(program,'economy').enabled;
  // Taken by the director, team utility also shows outside the buy time.
  const taken=(k:string)=>(program.shown?.[k]??0)>now;
  const early=game.events?.early,starting=taken('habits')||!!early||freeze&&game.phase_countdowns?.phase==='freezetime';
  const cash=buying&&settings.show_player_money!=='false';
  const reg=match.max_regulation_rounds||24,half=match.overtime_rounds_per_side||3;
  const current=maps.find(m=>m.map_name===map.name);
  const order=maps.filter(m=>m.map_name&&m.veto_type!=='ban');
  const listed=order.some(m=>m.map_name===map.name);
  const best=Number(String(match.format||'').replace(/\D/g,''))||1;
  const profiles=new Map(players.filter(p=>p.steam_id).map(p=>[p.steam_id,p]));
  const profile=(p:P)=>profiles.get(p.steamid);
  const all=Object.entries(allplayers||{}).filter(([,p])=>p.state).map(([id,p])=>({...p,steamid:p.steamid||id}));
  const logos=settings.show_team_logos==='false'?[]:[match.team1_logo_url,match.team2_logo_url];
  const teams:Squad[]=[0,1].map(i=>{
    const side:Side=(game.team1Side==='T')!==Boolean(i)?'T':'CT';
    const stats=side==='CT'?map.team_ct:map.team_t;
    return {side, name:i?match.team2_name:match.team1_name,logo:logos[i],
      score:stats.score,hot:map.phase!=='warmup'&&streak(map,side,reg,half)>=HOT_STREAK,losses:stats.consecutive_round_losses,color:side==='CT'?settings.ct_color:settings.t_color,
      wins:maps.filter(m=>m.winner_team===i+1).length,
      roster:all.filter(p=>p.team===side).sort((a,b)=>(a.observer_slot||10)-(b.observer_slot||10)).slice(0,5)};
  });
  const board=scene==='scoreboard';
  const spectator=observed?.state?observed:undefined;
  const watched=all.find(p=>p.steamid===spectator?.steamid);
  const lower=scene==='playerCard'||moments.includes(scene)&&scene!=='round';
  // The scoreboard lists every player itself, so the teams, the observed player and the clutch cards make way for it.
  const cards=focus&&show('teams')&&!lower&&!board;
  const solo=cards?focus?.solo:null;
  // A duel that just ended stays a moment: the loser greys, the winner's color fills the middle.
  const ended=duelEnd&&!lower&&!board&&show('teams')?duelEnd.ids.map(id=>all.find(p=>p.steamid===id)):null;
  const resolved=ended&&ended.every(Boolean)&&ended.filter(p=>p!.state.health>0).length===1?ended as P[]:null;
  const pair=cards&&focus&&!solo&&focus.left.length===1&&focus.right.length===1?[focus.left[0],focus.right[0]]:resolved;
  const winner=resolved?resolved.findIndex(p=>p.state.health>0):-1;
  const alone=solo?teams.findIndex(t=>t.side===solo.team):-1;
  const left=teams.map(t=>t.roster.filter(p=>p.state.health>0).length);
  // The bomb belongs to T, the defuse to CT. During a defuse both bars share one scale, so the shorter one is done first.
  const at=(side:Side)=>teams.findIndex(t=>t.side===side),t=at('T'),ct=at('CT');
  const defuse=bomb?.planted&&bomb.defusing?bomb.defuse:undefined;
  const kit=all.find(p=>p.steamid===game.bomb?.player)?.state.defusekit;
  // Without the bomb time the defuse runs on its own scale.
  const scale=defuse==null?FUSE:Math.max(bomb?.left??(kit?5:10),defuse,.1);
  const doing=(p:P)=>p.steamid!==game.bomb?.player?undefined:bomb?.planting?'Planting':bomb?.planted&&bomb.defusing?'Defusing':undefined;
  const speaking=(p:P)=>!!game.speaking?.includes(p.steamid);
  const won=show('moments')?teams.findIndex(t=>t.side===wonBy(game)):-1;
  // The scoreboard needs the same place below the clock.
  const gone=show('callouts')&&!board?disconnected(game,now):undefined;
  return <div className="po">
    {gone&&<p className="po-gone" role="status"><b style={{fontSize:fit(gone.name,26,520)}}>{gone.name}</b><span>{gone.detail}</span></p>}
    {show('score')&&<header className="po-score">
      {teams.map((t,i)=><div key={i} style={accent(t)} className={'po-team s'+i}>
        <Logo team={t}/><div><h2 style={{fontSize:fit(t.name,32,215)}}>{t.name}</h2>
        {best>1&&show('series')&&<span role="img" aria-label={count(t.wins,'map')+' won'}>{Array.from({length:Math.floor(best/2)+1},(_,n)=><i key={n} className={n<t.wins?'won':undefined}/>)}</span>}</div>
        <Score value={t.score} over={final||game.round?.phase==='over'}/></div>)}
      <Timer game={game} match={match} bomb={bomb} teams={teams} details={show('callouts')} left={cards||resolved||teams.some(t=>!t.roster.length)?undefined:left}/>
    </header>}
    {bomb?.planting&&<Line icon="c4" label="Planting" text="Planting" value={bomb.left!=null&&bomb.left<=PLANT+.3?bomb.left:undefined} scale={PLANT} team={teams[t]} index={t}/>}
    {bomb?.planted&&<Line icon="c4" label="Bomb" value={bomb.left} scale={scale} team={teams[t]} index={t}/>}
    {defuse!=null&&<Line icon="defuser" label="Defuse" value={defuse} scale={scale} team={teams[ct]} index={ct}/>}
    {won>=0&&<div className={'po-line po-won s'+won} style={accent(teams[won])}><span>{final?'Map won':'Round won'}</span><span>{ending(game,all)}</span></div>}
    {!economy&&!board&&show('damage')&&watched&&<Damage player={watched}/>}
    {economy&&program.scene==='economy'&&program.title&&<h1 className="po-caption">{program.title}</h1>}
    <div className="po-map">
      {show('series')&&<div className="po-maps">{listed?order.map((m,n)=>{
        const now=m.map_name===map.name,logo=now?undefined:logos[(m.winner_team||0)-1],name=m.map_display_name||m.map_name.replace(/^de_/,'');
        // Five names do not fit, so in a longer series only the current map has one.
        return <span key={n} className={now?'now':undefined} aria-label={name}>{logo&&<LogoImage url={logo}/>}{now||order.length<4?<b>{name}</b>:!logo&&<b>{n+1}</b>}</span>;
      }):<span className="now"><b>{current?.map_display_name||map.name.replace(/^de_/,'')}</b></span>}</div>}
      {show('radar')&&allplayers&&current?.map_radar_url&&current.map_pos_x!=null&&<div className="po-radar">
        <Radar allPlayers={allplayers} grenades={game.grenades} mapData={{radar_url:current.map_radar_url,radar_lower_url:current.map_radar_lower_url||null,pos_x:current.map_pos_x,pos_y:current.map_pos_y,scale:current.map_scale,threshold:current.map_threshold??null}} bomb={game.bomb} spectatingId={observed?.steamid} blast={run} zoom={tracked.planted&&show('zoom')} settings={settings}/>
      </div>}
    </div>
    {show('feed')&&settings.show_kill_feed!=='false'&&<Feed kills={kills} settings={settings} spectating={spectator?.name}/>}
    {show('teams')&&!board&&!pair&&teams.map((t,i)=>i!==alone&&<section key={i} style={accent(t)} className={'po-stack s'+i}>
      {(buys||(buying||taken('utility'))&&settings.show_grenades!=='false')&&<div className="po-buy">
        {buys&&<Buy team={t} game={game} reg={reg}/>}{settings.show_grenades!=='false'&&<TeamUtility roster={t.roster}/>}</div>}
      {t.roster.map(p=><PlayerRow key={p.steamid} p={p} profile={profile(p)} watched={p.steamid===observed?.steamid} cash={cash} buying={buying} blast={run} doing={doing(p)} speaking={speaking(p)}
        record={settings.show_player_kd!=='false'&&p.match_stats?p.match_stats:undefined}/>)}
    </section>)}
    <Linger>{!lower&&!cards&&!resolved&&!board&&show('stats')&&spectator&&(spectator.state.health>0||dying)&&<section className="po-observed">
      {show('habits')&&starting&&current&&spectator.state.health>0&&<Habit key={spectator.steamid} player={spectator} starts={starts} map={current} went={early?.[spectator.steamid]}/>}
      <Swap id={spectator.steamid}><Card key={spectator.steamid} p={spectator} team={teams.find(t=>t.side===spectator.team)||teams[0]} mirror={spectator.team===teams[1].side} profile={profile(spectator)} cam={program.cameras} blast={blast} speaking={speaking(spectator)}/></Swap>
    </section>}</Linger>
    <Linger>{cards&&focus&&solo?<section className="po-observed po-clutch">
      <Card p={solo} team={teams[alone]} profile={profile(solo)} cam={program.cameras} blast={blast} mirror={alone===1} speaking={speaking(solo)} extra/>
      <div className="po-vs"><b>1v<Left n={focus.left.length+focus.right.length-1}/></b></div>
    </section>:pair&&<section className={'po-observed po-duel'+(winner>=0?' resolved':'')} style={winner>=0?accent(teams[winner]):undefined}>
      {pair.map((p,i)=><Card key={p.steamid} p={p} team={teams[i]} profile={profile(p)} cam={program.cameras} blast={blast} mirror={i===1} live={winner>=0?winner===i:p.steamid===observed?.steamid} speaking={speaking(p)} extra/>)}
      <div className="po-vs"><b>{focus?.label||duelEnd?.label||'1v1'}</b>{winner>=0&&<small>Won</small>}</div>
    </section>}</Linger>
  </div>;
}
