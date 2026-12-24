import {Button} from '@/components/ui/button';
import {NativeSelect} from '@/components/ui/native-select';
import {cn} from '@/lib/utils';
import type {Plan} from './automation';
import {scenes,type Program,type Queued,type Stage} from './program';
import QueueRow from './QueueRow';

const names:Record<Stage,{now:string;next:string;start:string;end:string}>={
  warmup:{now:'Warmup',next:'For the warmup',start:'When the warmup starts',end:'the match starts'},
  buy:{now:'Buy time',next:'For the next round',start:'In the buy time',end:'the round starts'},
  timeout:{now:'Timeout',next:'For the timeout',start:'In the timeout',end:'play goes on'},
  intermission:{now:'Break',next:'For the break',start:'In the break',end:'play goes on'},
  gameover:{now:'After the map',next:'After the map',start:'After the map',end:'the next map'},
};

/** The scenes that follow, in order. Every change makes a queue of its own, which counts once and then gives way to the standard order. */
export default function UpNext({plan,here,mode,about,held,intro,ahead,later,onAhead,disabled,onChange,className}:{plan:Plan;/** The moment that is on, or the next one. */here:string;mode:Program['mode'];about:(item:Queued)=>string;held:boolean;
  /** What comes before the queue on its own and cannot be moved. */
  intro?:{name:string;note:string;seconds?:number};
  /** The later moment the list is for, if any, and those that can be planned now. */
  ahead?:Stage;later:Stage[];onAhead:(ahead?:Stage)=>void;
  disabled:boolean;onChange:(rows:Queued[]|null,age?:number)=>void;className?:string}) {
  const {stage,running,rows,into,left,own}=plan,text=names[stage],on=into!==undefined;
  const status=mode==='assist'?'Suggested, not automatic':held&&!ahead?'Covered by your hold':later.length?'':running?text.now:text.next;
  const change=(next:Queued[])=>onChange(next,plan.age);
  const swap=(i:number,j:number)=>{const next=[...rows];[next[i],next[j]]=[next[j],next[i]];change(next);};
  const gap=rows.findIndex(r=>!r.seconds),timed=gap<0?rows:rows.slice(0,gap);
  const total=Math.max(0,timed.reduce((n,r)=>n+r.seconds,0)-(gap===0?0:Math.floor(into??0)));
  const last=gap>=0?`${scenes[rows[gap].scene]} until ${text.end}`:plan.turns?'in turns':stage==='intermission'?'from the start':stage==='buy'||stage==='timeout'?'the game HUD':rows.length?`${scenes[rows[rows.length-1].scene]} stays`:'';
  const when=(i:number)=>{
    if(i===0&&on)return left===undefined?`Now, until ${text.end}`:`Now, ${left} s left`;
    if(gap>=0&&i>gap)return `Not shown: ${scenes[rows[gap].scene]} has no time`;
    return (i?`After ${scenes[rows[i-1].scene]}`:running?'Next':text.start)+(rows[i].run?', if somebody is on a run':'');
  };
  return <section aria-label="Up next" className={cn('flex min-w-0 flex-col rounded-xl border-2 bg-card px-3.5 pt-1',className)}>
    <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 py-1"><h2 className="mr-auto font-semibold">Up next</h2>
      {status&&<span className={cn('text-[13px]',held&&mode==='auto'?'text-warning':'text-muted-foreground')}>{status}</span>}
      {later.length>0&&<NativeSelect aria-label="Plan for" className="h-(--control-sm) w-36" value={ahead??''} onChange={e=>onAhead(later.find(s=>s===e.target.value))}>
        <option value="">{here}</option>{later.map(s=><option key={s} value={s}>{names[s].now}</option>)}</NativeSelect>}</div>
    <ol className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2 [scrollbar-width:thin]">
      {intro&&<li className="flex min-h-[58px] items-center gap-3 border-t"><div className="min-w-0 flex-1"><div className="font-semibold">{intro.name}</div>
        <div className="text-[13px] leading-[18px] text-muted-foreground">{intro.note}</div></div>
        {!!intro.seconds&&<span className="text-muted-foreground tabular-nums">{intro.seconds} s</span>}</li>}
      {rows.map((r,i)=>{
        const fixed=i===0&&on;
        return <QueueRow key={i+r.scene} item={r} about={about(r)} note={when(i)} open="Auto" strong={fixed} disabled={disabled} first={i===(on?1:0)} last={i===rows.length-1}
          fixed={fixed?<Button variant="outline" size="sm" disabled={disabled} onClick={()=>onChange(rows.slice(1),0)}>Skip</Button>:undefined}
          onSeconds={seconds=>change(rows.map((x,n)=>n===i?{...x,seconds}:x))} onMove={by=>swap(i,i+by)} onRemove={()=>change(rows.filter((_,n)=>n!==i))}/>;
      })}
    </ol>
    <div className="flex min-h-11 items-center justify-between gap-3 border-t text-[13px] leading-[18px] text-muted-foreground">
      <span>{!rows.length?'Nothing planned. Pick a scene below and add it.':(total?`${total} s planned, then `:'')+(total?last:last[0].toUpperCase()+last.slice(1))}</span>
      {own&&<Button variant="ghost" size="sm" className="-mr-2 text-accent-foreground" disabled={disabled} onClick={()=>onChange(null)}>Standard order</Button>}
    </div>
  </section>;
}
