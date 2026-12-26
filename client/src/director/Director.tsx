import {desktopServer} from '@/config';
import {useEffect,useState} from 'react';
import {Link,Navigate,useNavigate,useParams} from 'react-router-dom';
import {ChevronDown,X} from 'lucide-react';
import {isAxiosError} from 'axios';
import {Button} from '@/components/ui/button';
import {DropdownMenu,DropdownMenuContent,DropdownMenuItem,DropdownMenuTrigger} from '@/components/ui/dropdown-menu';
import {Input} from '@/components/ui/input';
import {LeaveGuard} from '@/components/admin/leave-guard';
import {NativeSelect} from '@/components/ui/native-select';
import {useLive} from '@/contexts/LiveContext';
import {useTheme} from '@/hooks/useTheme';
import {useStation} from '@/hooks/useStation';
import {useMatchActions} from '@/hooks/useMatchActions';
import {formatMatchDate} from '@/lib/dates';
import {bestOf,mapRound,matchName,scoreOf} from '@/lib/match';
import {cn} from '@/lib/utils';
import api,{adminKeyRequired,clearAdminKey,getAdminKey,rememberAdminKey} from '@/services/api';
import DemoPlayer from './DemoPlayer';
import Desk,{Toggle,type Change} from './Desk';
import Header from './Header';
import Obs,{type ObsState} from './Obs';
import {StatusLight} from '@/components/admin/status';
import {demoMatch} from './playback';
import Rehearsal,{Upcoming} from './Rehearsal';
import {beep,useAlarm} from './useAlarm';
import {useStored} from '@/hooks/useStored';
import {dataStatus,useHealth} from './useHealth';
import {useDemoMatch} from './useDemoMatch';
import {useOutput} from './useOutput';

/** Every window of this browser shares the switch. */
const readAlarm=(saved:string|null):Record<string,string>=>({sound:saved?.includes('"off"')?'off':'on'});
type Install = Event & {prompt:()=>Promise<void>};
const tabs={scene:'Scene',layers:'Layers',obs:'OBS',setup:'Setup'};
export type Tab=keyof typeof tabs;

export default function Director({dock=false}:{dock?:boolean}) {
  const {matchId:linked,stationId}=useParams();
  const place=useStation(stationId),station=place?.station;
  const matchId=stationId?station?.match_id??undefined:linked;
  const navigate=useNavigate();
  const {matches,loaded,server,current,next,refresh}=useLive();
  const {copy,copyOverlay}=useMatchActions();
  const [key,setKey]=useState(getAdminKey);
  const [keyless,setKeyless]=useState(false);
  const unlocked=keyless || !!key;
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [install,setInstall]=useState<Install>();
  const [tab,show]=useState<Tab>('scene');
  const [wanted,want]=useState<string[]>([]);
  const [obs,setObs]=useState<ObsState>({connected:false,trouble:false,stream:false,record:false,lost:'',notices:[]});
  const [panel,setPanel]=useState<HTMLElement|null>(null);
  const playing=matchId===demoMatch,demo=useDemoMatch(playing);
  const match=playing?demo?.match:matches.find(m=>m.id===matchId);
  const out=useOutput(match);
  const feed=useHealth(match?.id,out.revision),health=feed?.health;
  const {theme,toggle}=useTheme();
  const [alarm,setAlarm]=useStored('director.alarm',readAlarm);
  const map=out.game?.map;
  const score=scoreOf(out.game);
  const suffix=matchId?'/'+matchId:'';

  // A match that was just put on the station may be newer than the list.
  useEffect(()=>{if(stationId&&matchId)refresh();},[stationId,matchId,refresh]);
  useEffect(()=>{
    document.title='Pivotal Director';
    function ready(e:Event) { e.preventDefault(); setInstall(e as Install); }
    window.addEventListener('beforeinstallprompt',ready);
    if ('serviceWorker' in navigator && import.meta.env.PROD)
      navigator.serviceWorker.register('/director-worker.js',{scope:'/director/'}).catch(()=>console.warn('The offline page of the Director app is not available'));
    return ()=>{
      document.title='Pivotal Overlay';
      window.removeEventListener('beforeinstallprompt',ready);
    };
  },[]);
  useEffect(()=>{
    let active=true;
    adminKeyRequired().then(required=>{if(active)setKeyless(!required);});
    return ()=>{active=false;};
  },[server]);

  // Only this window can ask OBS. The dashboard gets it from the server.
  const told=match&&!playing&&unlocked&&obs.connected?match.id:undefined;
  useEffect(()=>{
    if(!told)return;
    const tell=()=>{api.put('/director/'+told+'/obs',{stream:obs.stream,record:obs.record}).catch(()=>{});};
    tell();const timer=setInterval(tell,5000);
    return ()=>clearInterval(timer);
  },[told,obs.stream,obs.record]);

  /** Whether the server took it. */
  async function send(secret:string,change?:Change) {
    setBusy(true);setNotice('');
    const headers={Authorization:'Bearer '+secret};
    try {
      if (change) await api.patch('/director/'+matchId,change,{headers});
      else {
        await api.post('/director/unlock',{}, {headers});
        rememberAdminKey(secret);setKey(secret);
      }
      return true;
    } catch (error) {
      if(isAxiosError(error) && error.response?.status===401) {
        setKey('');setNotice(desktopServer?'Check the admin key. The app on the server PC shows it under File, Settings.':'Check the server admin key.');
      } else if(isAxiosError(error) && error.response?.status===409) setNotice(error.response.data?.error||'Command failed. Check the match and server.');
      else setNotice('Command failed. Check the match and server.');
      return false;
    } finally {setBusy(false);}
  }

  const data=dataStatus(health,out.game);
  // A stop that was wanted is put aside. The next one counts again.
  const notices=playing?[]:obs.notices.filter(n=>!n.key||!wanted.includes(n.key));
  /** Only what needs a hand. Without any there is nothing to read. */
  const problems=!match?[]:[
    !server&&'The server does not answer.',
    server&&!out.isConnected&&'No connection to the live feed.',
    obs.trouble&&'OBS does not answer. Check that it is running.',
    obs.lost&&`OBS no longer has the scene "${obs.lost}". Choose another one under OBS.`,
    match.status==='live'&&!playing&&health&&!health.outputs&&'The overlay is not open in OBS.',
    ...(match.status==='live'?notices.map(n=>n.text):[]),
    // With the wrong map the data arrives, but this match does not take it.
    health?.wrong?health.wrong.text:match.status==='live'&&health&&!health.held&&!data.ok&&'No fresh data from CS2.',
  ].filter((p):p is string=>!!p);

  // The dock runs in OBS, where a sound could go on air.
  useAlarm(playing||!match?[]:match.status==='live'?problems:health?.wrong?.urgent?[health.wrong.text]:[],!dock&&alarm.sound==='on');

  // Only a live match opens on its own. After its last round the start page links to it, so a rehearsal can still be started.
  if (!dock && !matchId && current) return <Navigate to={'/director/console/'+current.id} replace/>;
  const enabled=unlocked && !!match && server && out.isConnected && !busy;
  const access=keyless?null:key?<Button variant="outline" onClick={()=>{clearAdminKey();setKey('');}}>Lock</Button>:
    <form className="flex gap-1.5" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const token=String(new FormData(form).get('key')).trim();form.reset();if(token)send(token);}}>
      <Input name="key" type="password" autoComplete="off" placeholder="Server admin key" aria-label="Server admin key" required className="w-44"/>
      <Button disabled={busy}>Unlock</Button>
    </form>;
  const note=!match?undefined:map?mapRound(map):match.status==='live'?bestOf(match.format):
    (match.status==='completed'?'Completed':'Not live yet')+(match.match_date?', '+formatMatchDate(match.match_date):'');

  const alerts=<>
    {notice && <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-warning py-1 pr-1 pl-3 text-warning">{notice}
      <Button variant="ghost" size="sm" aria-label="Dismiss" onClick={()=>setNotice('')}><X/></Button></div>}
    {playing && match && current && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-live py-1 pr-1 pl-3"><strong>{matchName(current)} is live. This is only a rehearsal.</strong>
      <Button size="sm" onClick={()=>navigate('/director/'+(dock?'dock/':'console/')+current.id)}>Open live match</Button></div>}
    {(match || !dock && !matchId) && !unlocked && <p className="text-warning">Unlock to {match?'control this match':'start a rehearsal'}. The key is remembered until this tab is closed.</p>}
    {place?.gone && <p>This station no longer exists. Copy a new dock link under Broadcast, Stations.</p>}
    {matchId && !match && !stationId && (playing?!!demo:loaded) && <p>{playing?'No recording is being played.':'This match no longer exists.'} <Link className="underline" to="/admin/matches">Go to matches</Link></p>}
  </>;
  return <div className={cn('app flex h-dvh flex-col bg-background',dock?'gap-2.5 overflow-y-auto p-2.5 [--control-sm:1.75rem] [--control:2.25rem]':'max-lg:overflow-y-auto')}>
    {dock?<div className="flex flex-col gap-2">
      {stationId?<h1 className="font-bold">{place?.gone?'Unknown station':station?.name??'Loading station'}{match&&<span className="font-normal text-muted-foreground">, {matchName(match)}</span>}</h1>:<NativeSelect aria-label="Match" value={matchId || ''} onChange={e=>{navigate('/director/dock'+(e.target.value?'/'+e.target.value:''));setNotice('');}}>
        <option value="">Select a match</option>
        {[...matches].sort((a,b)=>Number(b.status==='live')-Number(a.status==='live')).map(m=><option key={m.id} value={m.id}>{matchName(m)}{m.status==='live'?', live':m.match_date?', '+formatMatchDate(m.match_date):''}</option>)}
      </NativeSelect>}
      <div className="flex flex-wrap items-center gap-2">
        {match&&<strong className={cn('rounded-sm px-1.5',out.alert?'text-warning':playing?'bg-secondary':'bg-live text-live-foreground')}>{out.output}</strong>}
        {score&&<strong className="font-display text-xl">{score.first} : {score.second}</strong>}
        <span className={cn('text-muted-foreground',!server&&'text-warning')}>{!server?'Server offline':note}</span>
        <span className="ml-auto">{access}</span>
      </div>
    </div>:<Header match={match} out={out} health={health} obs={obs} onObs={()=>show('obs')}>
      {match?.status==='completed' && next && <Button asChild variant="outline"><Link to={'/director/console/'+next.id} title={matchName(next)}>Next match</Link></Button>}
      {install && <Button variant="outline" onClick={()=>{install.prompt();setInstall(undefined);}}>Install app</Button>}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild><Button variant="outline">Links <ChevronDown/></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="app">
          {match?.status==='live' && <DropdownMenuItem asChild><Link to={'/admin/matches/'+match.id+'/live'}>Live view</Link></DropdownMenuItem>}
          {match && <DropdownMenuItem asChild><Link to={'/director/dock'+suffix} target="_blank" rel="opener">Open dock</Link></DropdownMenuItem>}
          <DropdownMenuItem onSelect={()=>copy(location.origin+'/director/dock'+suffix,'Dock link copied')}>Copy dock link</DropdownMenuItem>
          {match && <DropdownMenuItem onSelect={()=>copyOverlay(match.id)}>Copy OBS link</DropdownMenuItem>}
          <DropdownMenuItem onSelect={toggle}>{theme==='light'?'Dark':'Light'} mode</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {access}
    </Header>}
    <LeaveGuard closing={!dock}/>
    {dock&&alerts}
    {match || station ? <div className={dock?'flex flex-wrap items-start gap-4':'flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row'}>
      <div className={cn('flex min-w-0 flex-col gap-2.5',dock?'flex-[999_1_520px] max-sm:flex-[1_1_100%]':'gap-4 p-4 lg:flex-1 lg:overflow-y-auto lg:px-5')}>
        {!dock&&alerts}
        {playing&&match&&<DemoPlayer disabled={!unlocked||!server} secret={key}/>}
        {!match ? <p className="text-muted-foreground">{matchId?'Loading match':'No match on this station. Choose one under Broadcast, Stations. This dock follows on its own.'}</p> :
        <Desk key={match.id} match={match} out={out} feed={feed} disabled={!enabled} secret={key} send={change=>send(key,change)} dock={dock} tab={tab} panel={panel}/>}
      </div>
      <aside aria-label="Show controls" className={cn('min-w-0 bg-card',dock?'-mx-2.5 flex-[1_1_272px] border-y px-2.5 py-3 sm:mx-0 sm:border sm:rounded-lg':'flex shrink-0 flex-col border-t p-4 lg:w-[300px] lg:overflow-y-auto lg:border-t-0 lg:border-l lg:px-5')}>
        <div role="group" aria-label="Settings" className="mb-4 flex h-(--control) shrink-0 gap-0.5 rounded-md bg-track p-0.5">{(Object.keys(tabs) as Tab[]).map(k=><button key={k} aria-pressed={k===tab} onClick={()=>show(k)}
          className={cn('flex-1 rounded-[5px] font-semibold',k===tab?'bg-secondary ring-1 ring-edge ring-inset in-data-[theme=light]:bg-card':'text-muted-foreground hover:text-foreground',k==='obs'&&obs.trouble&&'text-warning')}>{tabs[k]}{k==='obs'&&obs.trouble&&' off'}</button>)}</div>
        <div ref={setPanel}/>
        {/* Stays mounted, so the OBS connection survives a change of tab or match. Without fresh data OBS stays where it is, except for the scene that says so. */}
        <div hidden={tab!=='obs'}><Obs onState={setObs} owner={stationId?'station/'+stationId:match!.id} place={stationId?'station':'match'} scene={out.scene}
          enabled={unlocked && server && (!match || out.isConnected)} live={!!match && !playing && out.isConnected && !out.program.clear && (!out.stale || out.scene==='issues')}/></div>
        {/* Always at the foot of the column, so the state of the broadcast can be read at a glance. */}
        {match&&<section aria-label="System" className="mt-auto pt-5">
          {problems.length>0&&<ul className="grid gap-1 border-t py-3 text-warning">{problems.map(p=>{
            const key=notices.find(n=>n.text===p)?.key;
            return <li key={p} className={cn(key&&'flex items-center justify-between gap-2')}>{p}{key&&<Button variant="outline" size="sm" onClick={()=>want(keys=>[...keys,key])}>As planned</Button>}</li>;
          })}</ul>}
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
            {!dock&&<div className="mt-2"><Toggle label="Alarm sound" checked={alarm.sound==='on'} disabled={false} onChange={on=>{setAlarm('sound',on?'on':'off');if(on)beep();}}/></div>}</details>
        </section>}
      </aside>
    </div> : !dock && !matchId ? <div className="flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row">
      <div className="flex min-w-0 flex-col gap-4 p-4 lg:flex-1 lg:overflow-y-auto lg:px-5">{alerts}{loaded&&<Rehearsal disabled={!unlocked||!server} secret={key}/>}</div>
      <aside aria-label="Next match" className="min-w-0 shrink-0 border-t bg-card p-4 lg:w-[300px] lg:overflow-y-auto lg:border-t-0 lg:border-l lg:px-5"><Upcoming/></aside>
    </div> : <div className={cn('flex flex-col gap-3.5',!dock&&'flex-1 p-4 lg:min-h-0 lg:overflow-y-auto lg:px-5')}>{!dock&&alerts}</div>}
  </div>;
}
