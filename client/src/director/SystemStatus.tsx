import {StatusLight} from '@/components/admin/status';
import {Button} from '@/components/ui/button';
import {cn} from '@/lib/utils';
import type {Match} from '@/types/catalog';
import {Toggle} from './fields';
import type {ObsState} from './Obs';
import {demoMatch} from './playback';
import type {Problem} from './problems';
import {beep} from './useAlarm';
import {dataStatus,type Feed} from './useHealth';
import type {Output} from './useOutput';

/** The state of the broadcast at a glance, and what needs a hand. */
export default function SystemStatus({match,out,feed,obs,server,problems,onPlanned,alarm}:{match:Match;out:Output;feed?:Feed;obs:ObsState;server:boolean;problems:Problem[];/** A stop was wanted. */onPlanned:(key:string)=>void;
  /** The sound of a new problem. Without it there is no switch. */
  alarm?:{on:boolean;turn:(on:boolean)=>void}}) {
  const health=feed?.health,data=dataStatus(health,out.game),playing=match.id===demoMatch;
  return <section aria-label="System" className="mt-auto pt-5">
    {problems.length>0&&<ul className="grid gap-1 border-t py-3 text-warning">{problems.map(({text,key})=><li key={text} className={cn(key&&'flex items-center justify-between gap-2')}>
      {text}{key&&<Button variant="outline" size="sm" onClick={()=>onPlanned(key)}>As planned</Button>}</li>)}</ul>}
    {health?.backup&&<p className="border-t py-3 text-warning">{health.backup}</p>}
    <details className="border-t pt-2.5"><summary className="flex min-h-7 items-center gap-2.5">
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full',problems.length?'bg-warning':'bg-ok')}/>{problems.length?problems.length===1?'1 thing needs attention':problems.length+' things need attention':'All systems working'}
      <span className="ml-auto text-muted-foreground tabular-nums">{feed?.latency?feed.latency+' ms':''}</span></summary>
      <div className="mt-2 grid gap-1.5 text-[13px] [&>span>span:last-child]:ml-auto">
        <StatusLight tone={server?'ok':'bad'} label="Server">{server?'Online':'Offline'}</StatusLight>
        <StatusLight tone={!server?'idle':out.isConnected?'ok':'bad'} label="Live feed">{out.isConnected?'Connected':'Disconnected'}</StatusLight>
        <StatusLight tone={obs.trouble?'bad':obs.connected?'ok':'idle'} label="OBS">{obs.connected?(obs.stream?'Streaming':'Connected')+(obs.record?', recording':''):obs.trouble?'Lost':'Not connected'}</StatusLight>
        <StatusLight tone={data.ok?'ok':match.status==='live'?'bad':'idle'} label="Game data">{data.text}</StatusLight>
        <StatusLight tone={health?.outputs?'ok':match.status==='live'&&!playing?'bad':'idle'} label="Overlay in OBS">{health?health.outputs?health.outputs+' open':'Not open':'Unknown'}</StatusLight>
        <StatusLight tone={!feed?.latency?'idle':feed.latency>500?'bad':'ok'} label="Delay to server">{feed?.latency?feed.latency+' ms':'Unknown'}</StatusLight>
      </div>
      {alarm&&<div className="mt-2"><Toggle label="Alarm sound" checked={alarm.on} disabled={false} onChange={on=>{alarm.turn(on);if(on)beep();}}/></div>}</details>
  </section>;
}
