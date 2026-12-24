import {useRadarSrc} from '@/hooks/useRadarSrc';
import {frameAt,type Replay} from '@/lib/replay';
import {placeOn} from '@/lib/zones';
import type {MatchMap} from '@/types/catalog';
import {radarBounds,radarKey,type Palette} from './radarTheme';

const FIRE='#ff7a2e',BOMB='#ff4d42',DARK='#101114';
/** Radius of a smoke and of one flame in units of the game. */
const SMOKE=144,FLAME=45;

type Props={replay:Replay;t:number;map:MatchMap;palette:Palette;/** Of team 1 and team 2. */colors:string[];
  /** Width and height the picture gets, in pixels of the page. Names and dots keep their size in it. */
  room:[number,number]};

function Ground({url,palette}:{url:string;palette:Palette}){
  const src=useRadarSrc(url,palette);
  return src?<image href={src} width="1024" height="1024" style={{filter:'grayscale(1) brightness(.72)'}}/>:null;
}

/** One moment of a recorded round on the radar. Maps with two floors show both. */
export default function ReplayMap({replay,t,map,palette,colors,room}:Props){
  const place=placeOn(map);
  if(!place)return null;
  const two=!!map.map_radar_lower_url&&map.map_threshold!=null;
  const [left,top,right,bottom]=radarBounds(radarKey(map.map_radar_url)),w=right-left,h=bottom-top;
  const stacked=two&&w/h>1.3,[rw,rh]=!two?room:stacked?[room[0],room[1]/2]:[room[0]/2,room[1]];
  // One pixel of the page in units of the radar picture.
  const px=Math.max(w/rw,h/rh),edge=12*px;
  const frame=frameAt(replay,t);
  const floor=(below:boolean)=>{
    const here=(spot:number[])=>{const at=place(spot);return at.below===below?at:undefined;};
    // Who lives covers the fallen.
    const players=[...frame.players].sort((a,b)=>Number(b.dead)-Number(a.dead));
    const bomb=frame.bomb&&here(frame.bomb.spot);
    return <svg key={String(below)} role="img" aria-label={below?'Lower floor':two?'Upper floor':'Map'} viewBox={[left-edge,top-edge,w+2*edge,h+2*edge].join(' ')} className="min-h-0 min-w-0 flex-1 overflow-visible">
      <Ground url={below?map.map_radar_lower_url!:map.map_radar_url!} palette={palette}/>
      {frame.grenades.map((g,i)=><g key={i}>
        {g.trail.length>1&&<polyline points={g.trail.flatMap(s=>{const p=here(s);return p?[p.x+','+p.y]:[];}).join(' ')} fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth={2*px} strokeDasharray={`${5*px} ${4*px}`}/>}
        {g.spots.map((s,k)=>{
          const p=here(s);
          if(!p)return null;
          if(g.state==='smoke')return <circle key={k} cx={p.x} cy={p.y} r={SMOKE/map.map_scale} fill="#dfe3e9" fillOpacity=".6" stroke="#fff" strokeWidth={2*px}/>;
          if(g.state==='fire')return <circle key={k} cx={p.x} cy={p.y} r={FLAME/map.map_scale} fill={FIRE} fillOpacity=".55"/>;
          if(g.state==='burst')return <circle key={k} cx={p.x} cy={p.y} r={(8+26*g.part)*px} fill={g.type==='frag'?FIRE:'#fff'} fillOpacity={.8*(1-g.part)}/>;
          return <circle key={k} cx={p.x} cy={p.y} r={5*px} fill={g.type==='firebomb'?FIRE:'#fff'} stroke={DARK} strokeWidth={2*px}/>;
        })}
      </g>)}
      {bomb&&<g transform={`translate(${bomb.x} ${bomb.y}) scale(${px})`}><rect x="-11" y="-8" width="22" height="16" fill={BOMB} stroke="#fff" strokeWidth="3"/></g>}
      {players.map(p=>{
        const at=here(p.spot),color=colors[p.team-1];
        if(!at)return null;
        if(p.dead)return <path key={p.steam} transform={`translate(${at.x} ${at.y}) scale(${px})`} d="M-8 -8L8 8M8 -8L-8 8" stroke={color} strokeWidth="5" opacity=".6"/>;
        return <g key={p.steam} transform={`translate(${at.x} ${at.y}) scale(${px})`}>
          {/* The radar has north at the top, so the angle turns the other way. */}
          <path d="M12 -8L24 0L12 8Z" fill="#fff" stroke={DARK} strokeWidth="2" transform={`rotate(${-p.spot[3]})`}/>
          <circle r="13" fill={color} stroke={p.bomb?BOMB:DARK} strokeWidth={p.bomb?5:3}/>
          <text y="-20" textAnchor="middle" fontSize="20" fontWeight="700" fill="#fff" stroke={DARK} strokeWidth="5" paintOrder="stroke" strokeLinejoin="round">{p.name}</text>
        </g>;
      })}
    </svg>;
  };
  return <div className={'flex h-full w-full gap-2'+(stacked?' flex-col':'')}>{floor(false)}{two&&floor(true)}</div>;
}
