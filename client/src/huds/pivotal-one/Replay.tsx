import {useEffect,useMemo,useState,type ReactNode} from 'react';
import ReplayMap from '@/components/overlay/ReplayMap';
import {readPalette} from '@/components/overlay/radarTheme';
import {useReplay} from '@/hooks/useReplay';
import {endedBy,momentAt,type Replay as Round} from '@/lib/replay';
import type {MatchMap} from '@/types/catalog';
import {ink} from './ink';
import {clockText,fit} from './text';

/** A round of this match from above, with its kills as they happen. It fills `seconds` on air, and starts again only when the scene is held open. */
export default function Replay({round,map,theme,colors,names,seconds,loop}:{round:Round;map:MatchMap;theme?:string;colors:string[];names:string[];seconds:number;loop:boolean}){
  const [elapsed,run]=useState(0);
  useEffect(()=>{
    const start=performance.now();
    let frame=requestAnimationFrame(function step(now){
      const past=Math.max(0,now-start)/1000;
      run(loop?past%seconds:Math.min(past,seconds));
      frame=requestAnimationFrame(step);
    });
    return ()=>cancelAnimationFrame(frame);
  },[seconds,loop]);
  const palette=useMemo(()=>readPalette(theme),[theme]);
  const t=momentAt(round,elapsed,seconds),name=(id?:string)=>round.players.find(p=>p.steam===id)?.name;
  const over=t>=round.length,how=endedBy(round);
  return <div className="fs-replay">
    <div>
      <header><h2>Round {round.n}</h2><span>{clockText(Math.floor(t))}</span></header>
      <ol>{round.kills.filter(k=>k.at<=t).map(k=><li key={k.victim} style={ink(colors[k.team-1])}>
        {/* Without a certain killer the team got the kill. */}
        <b>{name(k.killer)??names[k.team-1]}</b><svg viewBox="-10 -10 20 20" aria-label="killed"><path d="M-7 -7L7 7M7 -7L-7 7"/></svg><span>{name(k.victim)}</span></li>)}</ol>
      {over&&round.winner&&<p style={ink(colors[round.winner-1])}><b style={{fontSize:fit(names[round.winner-1]+' win',56,450)}}>{names[round.winner-1]} win</b>{how&&<span>{how}</span>}</p>}
    </div>
    <div><ReplayMap replay={round} t={t} map={map} palette={palette} colors={colors} room={[1040,740]}/></div>
  </div>;
}

/** Loads a round, unless `film` holds an invented one for a preview. `children` gets nothing until it is there. */
export function Loaded({match,map,n,film,children}:{match:string;map?:string;n?:number;film?:Round;children:(round?:Round)=>ReactNode}){
  const round=useReplay(film?undefined:match,map,n);
  return children(film??round??undefined);
}
