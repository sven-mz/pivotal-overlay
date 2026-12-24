import {useEffect,useState} from 'react';
import {Pause,Play} from 'lucide-react';
import {Segmented} from '@/components/admin/page';
import ReplayMap from '@/components/overlay/ReplayMap';
import type {Palette} from '@/components/overlay/radarTheme';
import {Button} from '@/components/ui/button';
import {useReplay} from '@/hooks/useReplay';
import {clock} from '@/lib/board';
import {sideOf} from '@/lib/replay';
import {placeOn} from '@/lib/zones';
import type {MatchMap} from '@/types/catalog';

type Speed='1'|'2'|'4'|'8';
/** A recorded round on the radar, to play, pause and scrub through. `sides` are the colors of CT and T. */
export default function RoundReplay({match,map,loading,name,n,palette,sides}:{match:string;map?:MatchMap;/** The maps of the match are not there yet. */loading:boolean;name:string;n:number;palette:Palette;sides:Record<'CT'|'T',string>}){
  const round=useReplay(match,name,n),length=round?.length??0;
  const [t,seek]=useState(0);
  const [playing,play]=useState(true);
  const [speed,pace]=useState<Speed>('2');
  const running=playing&&!!round;
  useEffect(()=>{
    if(!running)return;
    let last=performance.now();
    let frame=requestAnimationFrame(function step(now){
      const past=Math.max(0,now-last)/1000*Number(speed);
      last=now;
      seek(t=>Math.min(length,t+past));
      frame=requestAnimationFrame(step);
    });
    return ()=>cancelAnimationFrame(frame);
  },[running,speed,length]);
  if(loading)return <p className="pb-3 text-muted-foreground">Loading the replay</p>;
  if(!map||!placeOn(map))return <p className="pb-3 text-muted-foreground">This map has no radar, so it cannot show the replay.</p>;
  if(!round)return <p className="pb-3 text-muted-foreground">{round===null?'This round has no replay.':'Loading the replay'}</p>;
  const colors=[1,2].map(team=>sides[sideOf(round,team)]),who=(id?:string)=>round.players.find(p=>p.steam===id)?.name;
  const over=t>=length,going=playing&&!over;
  return <div className="grid gap-x-6 gap-y-3 pb-4 lg:grid-cols-[minmax(0,1fr)_260px]">
    <div className="min-w-0">
      <div className="h-[min(70vh,100vw)] bg-background p-2"><ReplayMap replay={round} t={t} map={map} palette={palette} colors={colors} room={[760,600]}/></div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button variant="outline" size="icon" aria-label={going?'Pause':'Play'} onClick={()=>{if(over)seek(0);play(!going);}}>{going?<Pause/>:<Play/>}</Button>
        <input type="range" aria-label="Time in the round" aria-valuetext={clock(Math.floor(t))} className="min-w-40 flex-1 accent-primary" min={0} max={length} step={.1} value={t} onChange={e=>seek(Number(e.target.value))}/>
        <span className="tabular-nums">{clock(Math.floor(t))} of {clock(Math.floor(length))}</span>
        <div className="w-48"><Segmented<Speed> label="Speed" value={speed} onChange={pace} options={(['1','2','4','8'] as const).map(value=>({value,name:value+'x'}))}/></div>
      </div>
    </div>
    <section aria-label="Kills"><h3 className="font-semibold">Kills</h3>
      {!round.kills.length&&<p className="text-muted-foreground">None recorded</p>}
      <ol className="mt-1">{round.kills.map((k,i)=><li key={i}>
        {/* A little earlier, so the fight can be seen. */}
        <button type="button" className="flex min-h-10 w-full items-center gap-2.5 border-t px-1 text-left hover:bg-secondary" aria-label={`Go to the kill at ${clock(Math.floor(k.at))}`} onClick={()=>seek(Math.max(0,k.at-3))}>
          <span className="w-10 text-muted-foreground tabular-nums">{clock(Math.floor(k.at))}</span>
          <span aria-hidden className="size-2.5 shrink-0" style={{background:colors[k.team-1]}}/>
          <span className={'min-w-0 truncate'+(k.at>t?' text-muted-foreground':'')}><b className="font-semibold">{who(k.killer)??'Not certain'}</b> killed {who(k.victim)}</span></button></li>)}</ol>
    </section>
  </div>;
}
