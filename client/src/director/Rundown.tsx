import {Button} from '@/components/ui/button';
import {cn} from '@/lib/utils';
import {hudScenes,scenes,type Queued} from './program';
import QueueRow from './QueueRow';

/** The queue of the manual mode: scenes in the order they are taken. Nothing moves until somebody takes the next one. */
export default function Rundown({rows,about,disabled,onChange,className}:{rows:Queued[];about:(item:Queued)=>string;disabled:boolean;onChange:(rows:Queued[])=>void;className?:string}){
  const swap=(i:number,j:number)=>{const next=[...rows];[next[i],next[j]]=[next[j],next[i]];onChange(next);};
  return <section aria-label="Up next" className={cn('flex min-w-0 flex-col rounded-xl border-2 bg-card px-3.5 pt-1',className)}>
    <div className="flex min-h-9 items-center justify-between gap-3"><h2 className="font-semibold">Up next</h2><span className="text-[13px] text-muted-foreground">Waits for you</span></div>
    <ol className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2 [scrollbar-width:thin]">
      {rows.map((r,i)=><QueueRow key={i+r.scene} item={r} about={about(r)} open="Hold" disabled={disabled} first={!i} last={i===rows.length-1}
        note={(i?'After '+scenes[rows[i-1].scene]:'Next')+(r.scene==='game'?'':r.seconds?', then the game HUD':', until you release it')}
        onSeconds={seconds=>onChange(rows.map((x,n)=>n===i?{...x,seconds:seconds||(x.scene!=='game'&&hudScenes.includes(x.scene)?10:0)}:x))}
        onMove={by=>swap(i,i+by)} onRemove={()=>onChange(rows.filter((_,n)=>n!==i))}/>)}
    </ol>
    <div className="flex min-h-11 items-center justify-between gap-3 border-t text-[13px] leading-[18px] text-muted-foreground">
      <span>{rows.length?'Press Next to put the first one on air.':'Nothing planned. Pick a scene below and add it.'}</span>
      {!!rows.length&&<Button variant="ghost" size="sm" className="-mr-2" disabled={disabled} onClick={()=>onChange([])}>Remove all</Button>}
    </div>
  </section>;
}
