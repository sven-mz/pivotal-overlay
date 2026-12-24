import {useEffect,useState} from 'react';
import {imageUrl} from '@/config';
import {radarBounds,radarKey,radarUrl,readPalette} from '@/components/overlay/radarTheme';
import type {MatchMap} from '@/types/catalog';
import type {Spot} from './heat';
import {heatUrl} from './heatUrl';
import {ink} from './ink';

const Cross=({x=0,y=0,size,first}:{x?:number;y?:number;size:number;first:boolean})=>{
  const r=size*(first?12:7),width=size*(first?7:5),d=`M${x-r} ${y-r}l${2*r} ${2*r}m0 ${-2*r}l${-2*r} ${2*r}`;
  return <g className={first?'first':''}><path d={d} strokeWidth={width+7*size}/><path d={d} strokeWidth={width}/></g>;
};

/** One floor of the map with its kills. `size` is one pixel of the scene in units of the radar image. */
function Floor({url,theme,spots,colors,box,size,total}:{url:string;theme?:string;spots:Spot[];colors:string[];box:number[];size:number;total:number}){
  const key=radarKey(url),[picture,show]=useState({src:key?'':imageUrl(url),heat:''});
  // The list is made anew with every update from the game, so its content decides when to draw again.
  const list=JSON.stringify(spots),paint=colors.join();
  useEffect(()=>{
    let active=true;
    const draw=async()=>{
      const src=key?await radarUrl(key,readPalette(theme)):imageUrl(url);
      const warm=await heatUrl(JSON.parse(list),paint.split(','),42*size,total,key&&src).catch(()=>'');
      if(active)show({src,heat:warm});
    };
    draw().catch(()=>{if(active)show({src:imageUrl(url),heat:''});});
    return ()=>{active=false;};
  },[key,theme,url,list,paint,size,total]);
  return <svg viewBox={box.join(' ')} aria-hidden="true">
    {picture.src&&<image className="fs-ground" href={picture.src} width="1024" height="1024"/>}
    {picture.heat&&<image href={picture.heat} width="1024" height="1024"/>}
    {/* First kills lie on top, because they decide the round most often. */}
    {[...spots].sort((a,b)=>Number(a.first)-Number(b.first)).map((s,i)=><g key={i} style={ink(colors[s.team])}><Cross {...s} size={size*(total>90?.8:1)}/></g>)}
  </svg>;
}

/** Where the teams won their fights. A cross stands where the victim fell, in the color of the team that got the kill. */
export default function KillMap({kills,map,theme,colors}:{kills:number[][];map:MatchMap;theme?:string;colors:string[]}){
  const split=map.map_radar_lower_url?map.map_threshold??undefined:undefined;
  const spots=(list:number[][])=>list.map(([,team,first,x,y]):Spot=>({x:(x-map.map_pos_x)/map.map_scale,y:(map.map_pos_y-y)/map.map_scale,team:team-1,first:!!first}));
  const [left,top,right,bottom]=radarBounds(radarKey(map.map_radar_url)),w=right-left,h=bottom-top;
  // Two floors share the panel, wide maps one above the other.
  const stacked=split!=null&&w/h>1.3,room=split==null?[1040,740]:stacked?[1040,360]:[510,740];
  const size=Math.max(w/room[0],h/room[1]),edge=8*size;
  const shared={theme,colors,size,total:kills.length,box:[left-edge,top-edge,w+2*edge,h+2*edge]};
  const rows=[['Kills',kills],['First kills',kills.filter(k=>k[2])]] as const;
  return <div className="fs-kills">
    <div>
      {rows.map(([label,list])=>{
        const [a,b]=[1,2].map(t=>list.filter(k=>k[1]===t).length);
        return <dl key={label}><dd>{a}</dd><dt>{label}</dt><dd>{b}</dd>
          <i aria-hidden="true">{[a,b].map((n,i)=>n>0&&<b key={i} style={{...ink(colors[i]),flexGrow:n}}/>)}</i></dl>;
      })}
      <ul>{[false,true].map(first=><li key={String(first)}><svg viewBox="-24 -24 48 48" aria-hidden="true"><Cross size={1.2} first={first}/></svg>{first?'First kill of a round':'Kill'}</li>)}</ul>
    </div>
    <div className={stacked?'stacked':''}>
      <Floor url={map.map_radar_url!} spots={spots(split==null?kills:kills.filter(k=>k[5]>=split))} {...shared}/>
      {split!=null&&<Floor url={map.map_radar_lower_url!} spots={spots(kills.filter(k=>k[5]<split))} {...shared}/>}
    </div>
  </div>;
}
