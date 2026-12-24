import {useEffect,useRef} from 'react';
import {imageUrl} from '@/config';
import type {Scene} from './program';
import {balance,isMain,logoLook,oneAtATime,onScreen,ROOM,sponsorsOn,type Sponsor} from './sponsors';

type Report=(id:number,seconds:number)=>void;
/** Reports the time a sponsor is on screen until the returned function is called. */
function trackAirtime(id:number,report:Report) {
  let last=Date.now();
  report(id,0);
  function tick(){
    const seconds=Math.floor((Date.now()-last)/1000);
    if(seconds>0){report(id,seconds);last+=seconds*1000;}
  }
  const timer=setInterval(tick,10000);
  return ()=>{clearInterval(timer);tick();};
}

/** Counts its own airtime, so several logos on screen are all counted. */
function Logo({sponsor:{id,name,logo,color,group_name},tint,plain,report}:{sponsor:Sponsor;tint?:string;plain?:boolean;report?:Report}){
  const ref=useRef<HTMLImageElement>(null);
  useEffect(()=>report?trackAirtime(id,report):undefined,[id,report]);
  useEffect(()=>{
    const img=ref.current;
    if(!img)return;
    const fit=()=>{
      if(!img.naturalWidth)return;
      const css=getComputedStyle(img),pad=(a:string,b:string)=>parseFloat(css.getPropertyValue(a))+parseFloat(css.getPropertyValue(b));
      const scale=balance(img.clientWidth-pad('padding-left','padding-right'),img.clientHeight-pad('padding-top','padding-bottom'),img.naturalWidth/img.naturalHeight);
      img.style.scale=scale<0.98?String(scale):'';
    };
    const watch=new ResizeObserver(fit);
    watch.observe(img);img.addEventListener('load',fit);fit();
    return ()=>{watch.disconnect();img.removeEventListener('load',fit);};
  },[logo]);
  // The filter would paint the plate as well. `plain` logos stand on a plate of their place.
  const plate=!tint&&!plain&&color;
  return <img ref={ref} className={(isMain({group_name})?'main':'')+(plate?' light':'')} style={{filter:tint,background:plate||undefined}} alt={name} src={imageUrl(logo)}/>;
}

/** `hud` keeps the logos at their place in the HUD. `joined` shows those of Pivotal One one at a time above the kill feed, except those under the radar and on the player card. Full-screen scenes show them at the bottom, the main sponsor always and the others in turns when there are many. `color` is the color the HUD gives every logo, `tint` the CSS filter for it. */
export default function SponsorSlot({items,scene,hud,selected,now,tint,color,report,explain=false,joined=false}:{items:Sponsor[];scene:Scene;hud:boolean;selected:number;now:number;tint?:string;color?:string|null;report?:Report;explain?:boolean;joined?:boolean}) {
  const list=sponsorsOn(items,scene,selected);
  // Only previews say what is missing. This never goes on air.
  if(!list.length)return explain&&scene==='sponsor'?<div className='piv-scene'>No sponsor for this scene</div>:null;
  // Only the place above the kill feed has a light plate for black logos. Everywhere else the panels are dark, so they turn white.
  const dark=color==='#000000'?'brightness(0) invert(1)':tint;
  const draw=(all:Sponsor[])=>all.map(s=><Logo key={s.id} sponsor={s} tint={dark} report={report}/>);
  // Pivotal One gives every logo of a full-screen scene a plate of its own.
  if(joined&&(scene==='sponsor'||!hud)){
    const wall=scene==='sponsor',shown=onScreen(list,wall?ROOM.full:ROOM.plates,now),mains=shown.filter(isMain);
    const field=(s:Sponsor)=>{const look=logoLook(s,color);return <div key={s.id} className={look.dark&&color?'dark':''} style={{background:look.plate}}>
      <Logo sponsor={s} tint={tint} plain report={report}/></div>;};
    const partners=shown.filter(s=>!isMain(s));
    return <div className={'piv-sponsors plates '+(wall?'wall':'bar')+(mains.length?'':' equal')} data-count={shown.length}><span>Presented by</span>
      {mains.length>0&&<div className="mains">{mains.map(field)}</div>}{partners.length>0&&<div className="partners">{partners.map(field)}</div>}</div>;
  }
  if(scene==='sponsor'||!hud){
    const wall=scene==='sponsor',shown=onScreen(list,wall?ROOM.full:ROOM.bar,now),partners=shown.filter(s=>!isMain(s));
    return <div className={'piv-sponsors '+(wall?'wall':'bar')} data-count={shown.length}>{!wall&&<span>Presented by</span>}
      {draw(shown.filter(isMain))}{(!wall||partners.length<shown.length)&&<i/>}{draw(partners)}</div>;
  }
  const corner=joined?list.filter(s=>!['bottom','left'].includes(s.placement)):[];
  const one=corner.length?oneAtATime(corner,now)[0]:undefined,look=one&&logoLook(one,color);
  return <>{one&&look&&<div className={'piv-sponsors corner'+(look.dark?' dark':'')} style={{background:look.plate}}>
    <Logo key={one.id} sponsor={one} tint={tint} plain report={report}/></div>}
    {['top','bottom','left','right'].map(place=>{
    const here=list.filter(s=>!corner.includes(s)&&s.placement===place);
    if(!here.length)return null;
    const shown=draw(onScreen(here,ROOM.hud,now));
    return <div key={place} className={'piv-sponsors '+place} data-count={shown.length}><span>Presented by</span>{shown}</div>;
  })}</>;
}
