import type {ReactNode} from 'react';
import {cn} from '@/lib/utils';
import {groupedSamples,hudGroup,sceneGroups,scenes} from './program';

/** Samples under their groups. The group's name is left out of a sample's name: "Round won, time ran out" reads "Time ran out". */
function grouped(samples:Record<string,string>){
  const short=(name:string,group:string)=>{
    const rest=name.startsWith(group+', ')?name.slice(group.length+2):name;
    return rest[0].toUpperCase()+rest.slice(1);
  };
  return groupedSamples(samples).map(g=>({name:g.name,items:g.items.map(([k,n])=>[k,short(n,g.name)] as [string,string])}));
}
/** A part of the game HUD that can be shown for a moment. `left` are its seconds on air. */
export type HudPart={key:string;name:string;left:number};
type Props={/** Nothing is on air then, so nothing may look like it. */rehearsal?:boolean;selected?:string;onAir?:string;onPick:(key:string)=>void;
  /** Seconds the scene on air stays, when it ends on its own. */
  left?:number;
  /** Entries that are not scenes, such as rehearsal samples. */
  samples?:Record<string,string>;
  /** More for the group of the game HUD. */
  parts?:HudPart[];onPart?:(key:string)=>void;part?:string};
/** Every scene once, under its phase. */
export default function SceneBoard({selected,onAir,onPick,left,samples,rehearsal,parts=[],onPart,part}:Props) {
  const entry=(key:string,name:string,live:boolean,picked:boolean,pick:()=>void,time?:number)=>
    <button key={key} type="button" aria-pressed={picked} onClick={pick}
      className={cn('flex min-h-(--control) w-full items-center justify-between gap-2.5 rounded-lg border px-3 py-1 text-left font-medium',
        live?rehearsal?'border-foreground bg-secondary':'border-live bg-live text-live-foreground':picked?'border-preview bg-preview-muted text-preview-ink':'border-edge bg-secondary hover:border-input',
        live&&picked&&'ring-2 ring-preview ring-offset-1 ring-offset-card')}>
      <span className="min-w-0">{name}</span>
      {(live||picked)&&<span className="text-[13px] font-bold whitespace-nowrap tabular-nums">{live?(rehearsal?'In rehearsal':'On air')+(time?', '+time+' s':''):'Preview'}</span>}
    </button>;
  const group=(name:string,items:ReactNode)=><section key={name} aria-label={name} className="flex min-w-0 flex-col gap-2">
    <h3 className="text-[13px] leading-[18px] font-semibold text-muted-foreground">{name}</h3>{items}</section>;
  const columns='grid grid-cols-1 gap-x-5 gap-y-4 @xs:grid-cols-2 @3xl:grid-cols-4';
  return <section aria-label="Scenes" className="@container">
    <div className={columns}>{sceneGroups.map(g=>group(g.name,<>
      {g.scenes.map(s=>entry(s,scenes[s],s===onAir,s===selected,()=>onPick(s),left))}
      {g.name===hudGroup&&parts.map(p=>entry('part-'+p.key,p.name,p.left>0,p.key===part,()=>onPart?.(p.key),p.left))}
    </>))}</div>
    {samples&&<details className="group mt-5 border-t pt-2"><summary className="flex min-h-11 items-center justify-between font-semibold">Look at single moments, such as an ace or a timeout
      <span className="text-[13px] font-normal text-muted-foreground"><span className="group-open:hidden">Open</span><span className="hidden group-open:inline">Close</span></span></summary>
      <div className={cn(columns,'pt-2')}>{grouped(samples).map(g=>group(g.name,g.items.map(([k,n])=>entry(k,n,false,k===selected,()=>onPick(k)))))}</div></details>}
  </section>;
}
