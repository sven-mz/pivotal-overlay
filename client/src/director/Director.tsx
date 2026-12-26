import {useEffect,useState} from 'react';
import {Link,Navigate,useNavigate,useParams} from 'react-router-dom';
import {X} from 'lucide-react';
import {LeaveGuard} from '@/components/admin/leave-guard';
import {Button} from '@/components/ui/button';
import {useLive} from '@/contexts/LiveContext';
import {useStation} from '@/hooks/useStation';
import {useStored} from '@/hooks/useStored';
import {matchName} from '@/lib/match';
import {cn} from '@/lib/utils';
import api from '@/services/api';
import DemoPlayer from './DemoPlayer';
import Desk from './Desk';
import {Access,DockHeader,LinksMenu} from './DirectorBar';
import Header from './Header';
import Obs,{type ObsState} from './Obs';
import {demoMatch} from './playback';
import {problemsOf} from './problems';
import Rehearsal,{Upcoming} from './Rehearsal';
import SystemStatus from './SystemStatus';
import {useAlarm} from './useAlarm';
import {useControl} from './useControl';
import {useDemoMatch} from './useDemoMatch';
import {useHealth} from './useHealth';
import {useInstall} from './useInstall';
import {useOutput} from './useOutput';

/** Every window of this browser shares the switch. */
const readAlarm=(saved:string|null):Record<string,string>=>({sound:saved?.includes('"off"')?'off':'on'});
const tabs={scene:'Scene',layers:'Layers',obs:'OBS',setup:'Setup'};
export type Tab=keyof typeof tabs;

export default function Director({dock=false}:{dock?:boolean}) {
  const {matchId:linked,stationId}=useParams();
  const place=useStation(stationId),station=place?.station;
  const matchId=stationId?station?.match_id??undefined:linked;
  const navigate=useNavigate();
  const {matches,loaded,server,current,next,refresh}=useLive();
  const control=useControl(matchId,server),{secret,unlocked}=control;
  const install=useInstall();
  const [tab,show]=useState<Tab>('scene');
  const [wanted,want]=useState<string[]>([]);
  const [obs,setObs]=useState<ObsState>({connected:false,trouble:false,stream:false,record:false,lost:'',notices:[]});
  const [panel,setPanel]=useState<HTMLElement|null>(null);
  const playing=matchId===demoMatch,demo=useDemoMatch(playing);
  const match=playing?demo?.match:matches.find(m=>m.id===matchId);
  const out=useOutput(match);
  const feed=useHealth(match?.id,out.revision),health=feed?.health;
  const [alarm,setAlarm]=useStored('director.alarm',readAlarm);

  // A match that was just put on the station may be newer than the list.
  useEffect(()=>{if(stationId&&matchId)refresh();},[stationId,matchId,refresh]);
  // Only this window can ask OBS. The dashboard gets it from the server.
  const told=match&&!playing&&unlocked&&obs.connected?match.id:undefined;
  useEffect(()=>{
    if(!told)return;
    const tell=()=>{api.put('/director/'+told+'/obs',{stream:obs.stream,record:obs.record}).catch(()=>{});};
    tell();const timer=setInterval(tell,5000);
    return ()=>clearInterval(timer);
  },[told,obs.stream,obs.record]);

  const problems=problemsOf({match,out,health,obs,server,wanted});

  // The dock runs in OBS, where a sound could go on air.
  useAlarm(playing||!match?[]:match.status==='live'?problems.map(p=>p.text):health?.wrong?.urgent?[health.wrong.text]:[],!dock&&alarm.sound==='on');

  // Only a live match opens on its own. After its last round the start page links to it, so a rehearsal can still be started.
  if (!dock && !matchId && current) return <Navigate to={'/director/console/'+current.id} replace/>;
  const enabled=unlocked && !!match && server && out.isConnected && !control.busy;

  const alerts=<>
    {control.notice && <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-warning py-1 pr-1 pl-3 text-warning">{control.notice}
      <Button variant="ghost" size="sm" aria-label="Dismiss" onClick={control.dismiss}><X/></Button></div>}
    {playing && match && current && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-live py-1 pr-1 pl-3"><strong>{matchName(current)} is live. This is only a rehearsal.</strong>
      <Button size="sm" onClick={()=>navigate('/director/'+(dock?'dock/':'console/')+current.id)}>Open live match</Button></div>}
    {(match || !dock && !matchId) && !unlocked && <p className="text-warning">Unlock to {match?'control this match':'start a rehearsal'}. The key is remembered until this tab is closed.</p>}
    {place?.gone && <p>This station no longer exists. Copy a new dock link under Broadcast, Stations.</p>}
    {matchId && !match && !stationId && (playing?!!demo:loaded) && <p>{playing?'No recording is being played.':'This match no longer exists.'} <Link className="underline" to="/admin/matches">Go to matches</Link></p>}
  </>;
  return <div className={cn('app flex h-dvh flex-col bg-background',dock?'gap-2.5 overflow-y-auto p-2.5 [--control-sm:1.75rem] [--control:2.25rem]':'max-lg:overflow-y-auto')}>
    {dock?<DockHeader match={match} matchId={matchId} matches={matches} fixed={!!stationId} place={place} out={out} server={server} control={control}/>
      :<Header match={match} out={out} health={health} obs={obs} onObs={()=>show('obs')}>
      {match?.status==='completed' && next && <Button asChild variant="outline"><Link to={'/director/console/'+next.id} title={matchName(next)}>Next match</Link></Button>}
      {install && <Button variant="outline" onClick={install}>Install app</Button>}
      <LinksMenu match={match} matchId={matchId}/>
      <Access control={control}/>
    </Header>}
    <LeaveGuard closing={!dock}/>
    {dock&&alerts}
    {match || station ? <div className={dock?'flex flex-wrap items-start gap-4':'flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row'}>
      <div className={cn('flex min-w-0 flex-col gap-2.5',dock?'flex-[999_1_520px] max-sm:flex-[1_1_100%]':'gap-4 p-4 lg:flex-1 lg:overflow-y-auto lg:px-5')}>
        {!dock&&alerts}
        {playing&&match&&<DemoPlayer disabled={!unlocked||!server} secret={secret}/>}
        {!match ? <p className="text-muted-foreground">{matchId?'Loading match':'No match on this station. Choose one under Broadcast, Stations. This dock follows on its own.'}</p> :
        <Desk key={match.id} match={match} out={out} feed={feed} disabled={!enabled} secret={secret} send={control.send} dock={dock} tab={tab} panel={panel}/>}
      </div>
      <aside aria-label="Show controls" className={cn('min-w-0 bg-card',dock?'-mx-2.5 flex-[1_1_272px] border-y px-2.5 py-3 sm:mx-0 sm:border sm:rounded-lg':'flex shrink-0 flex-col border-t p-4 lg:w-[300px] lg:overflow-y-auto lg:border-t-0 lg:border-l lg:px-5')}>
        <div role="group" aria-label="Settings" className="mb-4 flex h-(--control) shrink-0 gap-0.5 rounded-md bg-track p-0.5">{(Object.keys(tabs) as Tab[]).map(k=><button key={k} aria-pressed={k===tab} onClick={()=>show(k)}
          className={cn('flex-1 rounded-[5px] font-semibold',k===tab?'bg-secondary ring-1 ring-edge ring-inset in-data-[theme=light]:bg-card':'text-muted-foreground hover:text-foreground',k==='obs'&&obs.trouble&&'text-warning')}>{tabs[k]}{k==='obs'&&obs.trouble&&' off'}</button>)}</div>
        <div ref={setPanel}/>
        {/* Stays mounted, so the OBS connection survives a change of tab or match. Without fresh data OBS stays where it is, except for the scene that says so. */}
        <div hidden={tab!=='obs'}><Obs onState={setObs} owner={stationId?'station/'+stationId:match!.id} place={stationId?'station':'match'} scene={out.scene}
          enabled={unlocked && server && (!match || out.isConnected)} live={!!match && !playing && out.isConnected && !out.program.clear && (!out.stale || out.scene==='issues')}/></div>
        {/* Always at the foot of the column, so the state of the broadcast can be read at a glance. */}
        {match&&<SystemStatus match={match} out={out} feed={feed} obs={obs} server={server} problems={problems} onPlanned={key=>want(keys=>[...keys,key])}
          alarm={dock?undefined:{on:alarm.sound==='on',turn:on=>setAlarm('sound',on?'on':'off')}}/>}
      </aside>
    </div> : !dock && !matchId ? <div className="flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row">
      <div className="flex min-w-0 flex-col gap-4 p-4 lg:flex-1 lg:overflow-y-auto lg:px-5">{alerts}{loaded&&<Rehearsal disabled={!unlocked||!server} secret={secret}/>}</div>
      <aside aria-label="Next match" className="min-w-0 shrink-0 border-t bg-card p-4 lg:w-[300px] lg:overflow-y-auto lg:border-t-0 lg:border-l lg:px-5"><Upcoming/></aside>
    </div> : <div className={cn('flex flex-col gap-3.5',!dock&&'flex-1 p-4 lg:min-h-0 lg:overflow-y-auto lg:px-5')}>{!dock&&alerts}</div>}
  </div>;
}
