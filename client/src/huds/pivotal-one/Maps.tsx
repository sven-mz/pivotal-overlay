import {useEffect,useState,type CSSProperties} from 'react';
import {SERVER_URL, imageUrl} from '@/config';
import type {MapRow,SceneProps} from '@/director/Scenes';
import TeamLogo from './TeamLogo';
import {ink} from './ink';
import {mapName,playable,shortNames} from './maprows';
import {radarArea,upcoming,vetoPlan} from './series';
import {fit} from './text';

type Props=Pick<SceneProps,'game'|'match'|'maps'|'settings'> & {colors:string[];scores:number[]};

/** Top-down picture of a map, cropped to the part that is drawn. */
export function MapImage({map,cover=false}:{map:MapRow;cover?:boolean}){
  if(!map.map_radar_url)return null;
  const {box,brightness}=radarArea(map.map_name);
  return <svg className="fs-radar" viewBox={box} preserveAspectRatio={'xMidYMid '+(cover?'slice':'meet')} aria-hidden="true">
    <image href={imageUrl(map.map_radar_url)} width="1024" height="1024" style={{filter:`brightness(${brightness})`}}/>
  </svg>;
}

const shotUrl=(map:string)=>SERVER_URL+'/images/map_screenshots/'+encodeURIComponent(map)+'.jpg';

/** In-game picture of a map, from server/images/map_screenshots. Maps without one show their radar. */
export function MapShot({map,cover=false}:{map:MapRow;cover?:boolean}){
  const [missing,setMissing]=useState('');
  if(missing===map.map_name)return <MapImage map={map} cover={cover}/>;
  return <span className="fs-shot"><img src={shotUrl(map.map_name)} alt="" onError={()=>setMissing(map.map_name)}/></span>;
}

/** Milliseconds viewers wait for each map. The wait grows with what is at stake. */
const suspense:Record<string,number>={ban:4000,pick:5500,decider:7000};

/** How many veto steps are on screen. Known maps follow one by one, each after its wait. */
function useReveal(rows:MapRow[],kinds:string[]){
  const [shown,setShown]=useState(0);
  // A map that is taken back has to be revealed again.
  const gap=rows.findIndex(m=>!m.map_name);
  if(gap>=0&&shown>gap)setShown(gap);
  const map=rows[shown]?.map_name,wait=suspense[kinds[shown]]??suspense.pick;
  useEffect(()=>{
    if(!map)return;
    // Load the picture during the wait, so the reveal does not start empty.
    new Image().src=shotUrl(map);
    const timer=setTimeout(()=>setShown(n=>n+1),wait);
    return ()=>clearTimeout(timer);
  },[shown,map,wait]);
  return {shown,wait};
}

/** Every map of the veto in order. Bans stay narrow, so the maps that are played stand out. */
export function Veto({match,maps,settings,colors}:Props){
  const rows=maps.slice(0,9),plan=vetoPlan(match.format,rows.length);
  const kinds=rows.map((m,i)=>m.veto_type||plan[i]);
  const {shown,wait}=useReveal(rows,kinds);
  if(!rows.length)return <p className="fs-empty">Awaiting map selection</p>;
  const bans=kinds.filter(k=>k==='ban').length,played=rows.length-bans;
  const width=(1708-15*(rows.length-1))*1.75/(played*1.75+bans);
  // One size for all played maps, so the names share a baseline and a weight.
  const size=Math.min(85,...rows.filter((m,i)=>m.map_name&&kinds[i]!=='ban').map(m=>fit(mapName(m),85,width-30)));
  return <ol className="fs-picks">{rows.map((m,i)=>{
    const kind=kinds[i],ban=kind==='ban',team=kind==='decider'||!m.veto_team?-1:m.veto_team-1;
    const order=kinds.slice(0,i+1).filter(k=>k!=='ban').length;
    const known=i<shown&&!!m.map_name;
    const state=known?(ban?'ban':'play'):i===shown?'next':'open';
    // A new key once the map is shown replays the reveal for this strip alone.
    return <li key={i+(known?m.map_name:'')} className={state+(state==='next'&&m.map_name?' locked':'')+(ban?' narrow':'')} style={{...ink(colors[team]||'#ffffff',i),'--hold':wait+'ms'} as CSSProperties}>
      {known&&<MapShot map={m} cover/>}
      <header>{ban?'Ban':kind==='decider'?'Decider':'Pick'}</header>
      {team>=0&&<span className="fs-who"><TeamLogo match={match} team={team} settings={settings}/></span>}
      {state==='next'&&<p>{ban?'Now':kind==='decider'?'Last map':'Choosing a map'}</p>}
      {known&&<h2 style={{fontSize:ban?fit(mapName(m),66,560):size}}>{mapName(m)}</h2>}
      {known&&!ban&&<small>Map {order}</small>}
    </li>;
  })}</ol>;
}

/** What the rows of a series share: who won, the score, and what to call a map that is still to come. */
function useRows({game,match,maps,scores}:Props){
  const rows=playable(maps).slice(0,5),names=shortNames(match);
  const list=rows.map(m=>{
    // The map on the server counts as over as soon as CS2 says so, before its result is saved.
    const here=m.status!=='upcoming'&&game?.map?.name===m.map_name;
    const over=m.status==='completed'||here&&game!.map!.phase==='gameover';
    const score=here?scores:[m.team1_score||0,m.team2_score||0];
    return {m,over,live:m.status==='live'&&!over,score,won:over&&score[0]!==score[1]?Number(score[1]>score[0]):-1};
  });
  const wins=[0,1].map(t=>list.filter(r=>r.won===t).length);
  const next=list.some(r=>r.live)?-1:list.findIndex(r=>!r.over);
  return list.map((r,i)=>({...r,i,next:i===next,
    label:r.live?'Live now':r.won>=0?names[r.won]+' win':r.over?'Final':upcoming(i,match.format,wins,i===next,r.m.veto_type==='decider')}));
}

/** The maps of the series in one line, above the numbers of a map. Played maps are light, with the winner's color below. */
export function MapBar(props:Props){
  const rows=useRows(props),width=(1708-15*(rows.length-1))/rows.length-52;
  const size=Math.min(52,...rows.map(r=>fit(mapName(r.m),52,width*.6)));
  return <ol className={'fs-bar'+(rows.length>3?' tight':'')}>{rows.map(({m,i,won,live,over,score,label})=>
    <li key={i} className={live||over?'':'later'} style={ink(props.colors[won],i)}><h2 style={{fontSize:size}}>{mapName(m)}</h2><b>{live||over?score.join(' – '):label}</b></li>)}</ol>;
}

/** The maps of the series with their scores. The one viewers wait for is larger. */
export function Series(props:Props){
  const rows=useRows(props),wide=rows.find(r=>r.live||r.next)?.i;
  if(!rows.length)return <p className="fs-empty">Awaiting map selection</p>;
  const width=(1708-22*(rows.length-1))/(rows.length+(wide==null?0:.67))-(rows.length>3?48:74);
  const size=Math.min(85,...rows.map(r=>fit(mapName(r.m),85,width*1.15)));
  return <ol className={'fs-stages'+(rows.length>3?' tight':'')}>{rows.map(({m,i,won,live,over,score,label})=>
    <li key={i} className={(live||over||i===wide?'':'later')+(i===wide?' wide':'')} style={ink(i===wide?undefined:props.colors[won],i)}>
      <MapShot map={m} cover/>
      <small>{label}</small>
      {(live||over)&&<strong style={{fontSize:fit('13 – 13',i===wide?155:118,i===wide?width*1.67:width*1.15)}}>{score.join(' – ')}</strong>}
      <h2 style={{fontSize:size}}>{mapName(m)}</h2>
    </li>)}</ol>;
}
