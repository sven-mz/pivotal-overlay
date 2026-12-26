import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';
import {ConfirmDialog} from '@/components/admin/page';
import {cn} from '@/lib/utils';
import {useEffect,useRef,useState} from 'react';
import {desktopApp} from '@/config';
import {useStored} from '@/hooks/useStored';
import {obsLink,savedLogin,saveLogin,type Down,type Login} from './obsLink';
import {notices,unwatched,watch,type Notice} from './obsWatch';
import {moments,offered,type Scene} from './program';

/** What the rest of the Director shows about OBS. `trouble` means it should be connected but is not. */
export type ObsState={connected:boolean;trouble:boolean;stream:boolean;record:boolean;/** Trouble of the stream and the recording. */notices:Notice[];/** The OBS scene that should be on now but is gone from OBS. */lost:string};
const readRoutes=(saved:string|null):Record<string,string>=>JSON.parse(saved||'{}');
export default function Obs({owner,place,scene,enabled,live:feedLive,onState}:{owner:string;onState:(state:ObsState)=>void;place:'match'|'station';live:boolean;scene:Scene;enabled:boolean}){
  const link=useRef<ReturnType<typeof obsLink>|null>(null);
  // With a saved login the dock connects by itself, also after a restart of OBS, which closes the dock as well.
  const [waiting,wait]=useState(()=>!!savedLogin());
  const [connected,set]=useState(false);
  const [error,warn]=useState('');
  const [list,options]=useState<string[]>([]),[inputs,audio]=useState<string[]>([]);
  const [program,current]=useState('');
  // Following is armed for one match or one station. Switching to another match by hand must not change OBS scenes.
  // On a station it goes on with the next match, because this OBS shows whatever is on the station.
  const [armed,arm]=useState(()=>savedLogin()?.follow||'');
  const auto=armed===owner;
  const [mapping,map]=useStored('obs.routes',readRoutes);
  const [route,select]=useState<Scene>('game');
  const [screen,view]=useState('');
  const [preview,monitor]=useState(false);
  const [streaming,seeStream]=useState(unwatched),[recording,seeRecord]=useState(unwatched);
  const stream=streaming.active,record=recording.active;
  const [replay,buffer]=useState(false);
  const [dropped,loss]=useState(0);
  const [device,source]=useState('');
  const [last,saved]=useState('');
  const [loading,load]=useState(false),[finding,find]=useState(false);

  const request=(requestType:string,requestData?:Record<string,unknown>)=>link.current?.request(requestType,requestData);
  function follow(next:string){
    arm(next);
    const login=savedLogin();
    if(login)saveLogin({...login,follow:next});
  }
  useEffect(()=>{
    const login=savedLogin();
    if(login)connect(login,true);
    return ()=>{link.current?.close();link.current=null;};
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the dock opens
  },[]);
  const trouble=!connected&&(auto||waiting);
  useEffect(()=>{
    if(!connected)return;
    const poll=()=>['GetSceneList','GetStreamStatus','GetRecordStatus','GetReplayBufferStatus','GetInputList'].forEach(k=>request(k));
    poll();const timer=setInterval(poll,3000);return ()=>clearInterval(timer);
  },[connected]);
  useEffect(()=>{
    if(!preview||!connected||!program)return;
    const tick=()=>request('GetSourceScreenshot',{sourceName:program,imageFormat:'jpg',imageWidth:640,imageHeight:360,imageCompressionQuality:70});
    tick();const timer=setInterval(tick,1000);return ()=>clearInterval(timer);
  },[preview,connected,program]);
  // The cards of the HUD need no OBS scene of their own.
  const target=mapping[moments.includes(scene)?'game':scene];
  /** Renamed or deleted in OBS. The list is empty until OBS has sent it. */
  const gone=(name?:string)=>!!name&&list.length>0&&!list.includes(name);
  const absent=gone(target),lost=connected&&auto&&feedLive&&absent?target:'';
  const said=connected?JSON.stringify(notices(streaming,recording)):'[]';
  useEffect(()=>onState({connected,trouble,stream:connected&&stream,record:connected&&record,lost,notices:JSON.parse(said)}),[connected,trouble,stream,record,lost,said,onState]);
  useEffect(()=>{
    // Needs no admin key: it only reads the feed, and after a restart nobody has typed the key yet.
    if(!auto||!feedLive||!connected||!target||absent)return;
    request('SetCurrentProgramScene',{sceneName:target});
  },[feedLive,auto,scene,target,absent,connected]);

  function down(why:Down){
    set(false);view('');monitor(false);wait(why==='waiting');
    if(why!=='waiting')warn(why==='refused'?'OBS refused the connection. Check the password.':'Check OBS WebSocket port and password.');
  }
  function connect(login:Login,patient:boolean,keep=false){
    link.current?.close();
    link.current=obsLink(login,patient,{ready:()=>{
      // Only once: after a reconnect this would bring back a login that another window has removed.
      if(keep&&!savedLogin())saveLogin(login);
      keep=false;set(true);wait(false);warn('');},down,answer:d=>{
      if(!d.requestStatus.result){
        if(!d.requestType.startsWith('Get')||d.requestType==='GetSourceScreenshot')warn(d.requestStatus.comment||'OBS request failed');
        return;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the shape depends on the request
      const data=d.responseData as any;
      switch(d.requestType){
        case 'GetSceneList':options(data.scenes.map((v:{sceneName:string})=>v.sceneName));current(data.currentProgramSceneName);break;
        case 'GetStreamStatus':seeStream(w=>watch(w,{active:data.outputActive,reconnecting:data.outputReconnecting,skipped:data.outputSkippedFrames,total:data.outputTotalFrames},Date.now()));loss(data.outputSkippedFrames||0);break;
        case 'GetRecordStatus':seeRecord(w=>watch(w,{active:data.outputActive},Date.now()));break;
        case 'GetReplayBufferStatus':buffer(data.outputActive);break;
        case 'GetInputList':audio(data.inputs.map((v:{inputName:string})=>v.inputName));break;
        case 'GetSourceScreenshot':view(data.imageData);break;
        case 'SetCurrentProgramScene':request('GetSceneList');break;
        case 'SaveReplayBuffer':request('GetLastReplayBufferReplay');break;
        case 'GetLastReplayBufferReplay':saved(data.savedReplayPath);break;
        case 'ToggleInputMute':warn(data.inputMuted?'Input muted':'Input unmuted');break;
      }
    }});
  }
  /** With a login that was not used before. The saved one goes, or it would come back at the next start. */
  function connectNew(login:Login,keep:boolean){
    saveLogin(null);
    warn('');connect({...login,follow:armed},false,keep);
  }
  /** In the app, OBS itself says how to reach it. */
  async function connectHere(){
    warn('');find(true);
    try{
      const login=await desktopApp!.obsLogin!();
      if(typeof login==='object')connectNew(login,true);
      else warn(login??'OBS could not be reached.');
    }catch{warn('OBS could not be reached.');}
    find(false);
  }
  function disconnect(){
    link.current?.close();link.current=null;
    seeStream(unwatched);seeRecord(unwatched);
    saveLogin(null);set(false);wait(false);arm('');view('');monitor(false);warn('');
  }
  const broken=offered.filter(([k])=>gone(mapping[k]));
  const check='flex items-center gap-2 font-semibold';
  if(waiting&&!connected) return <div className="grid gap-2">
    <h2 className="font-bold">Waiting for OBS</h2>
    <p role="status" className="text-muted-foreground">Connects on its own as soon as OBS answers.{auto&&' Then it switches scenes for this '+place+' again.'}</p>
    <Button variant="outline" onClick={disconnect}>Stop and forget</Button>
  </div>;
  if(!connected) return <>
    <h2 className="mb-2 font-bold">Connect to OBS</h2>
    {error&&<p role="alert" className="mb-2 text-warning">{error}</p>}
    {desktopApp?.obsLogin&&<div className="mb-4 grid gap-2 border-b pb-4">
      <Button disabled={!enabled||finding} onClick={connectHere}>Connect to OBS on this PC</Button>
      <p className="text-[13px] leading-[17px] text-muted-foreground">Takes the password from OBS and saves it unencrypted in this app, so it reconnects after a restart. Disconnect removes it.</p></div>}
    <form onSubmit={e=>{
      e.preventDefault();const d=new FormData(e.currentTarget);
      const login={port:Number(d.get('port')),password:String(d.get('password'))};
      connectNew(login,d.has('remember'));e.currentTarget.reset();
    }} className="grid gap-2">
      <label className="grid gap-1 text-[13px] font-semibold">Port<Input name="port" type="number" defaultValue="4455" required min={1} max={65535}/></label>
      <label className="grid gap-1 text-[13px] font-semibold">Password<Input name="password" type="password" autoComplete="off"/></label>
      <label className={check}><input className="size-4" type="checkbox" name="remember"/>Reconnect after a restart</label>
      <p className="text-[13px] leading-[17px] text-muted-foreground">Saves the OBS password unencrypted in this browser or dock. Disconnect removes it.</p>
      <Button variant={desktopApp?.obsLogin?'outline':'default'} disabled={!enabled}>{desktopApp?.obsLogin?'Connect by hand':'Connect'}</Button>
      <p className="text-[13px] leading-[17px] text-muted-foreground">OBS must run on this computer with its WebSocket server on.</p>
    </form>
  </>;
  return <div className="grid gap-3">
    <div className="flex items-center justify-between gap-2"><h2 className="min-w-0 truncate font-bold">{program||'Connected'}</h2>
      <Button variant="outline" size="sm" onClick={disconnect}>Disconnect</Button></div>
    <p className="text-muted-foreground">{stream?'Streaming':'Not streaming'}, {record?'recording':'not recording'}, {dropped} skipped frames</p>
    {error&&<p role="status" className="break-words text-warning">{error}</p>}
    <fieldset disabled={!enabled} className="grid min-w-0 gap-3">
      <label className={check}><input className="size-4" type="checkbox" checked={preview} onChange={e=>monitor(e.target.checked)}/>Show the OBS picture</label>
      {screen&&preview&&<img src={screen} alt="OBS program" className="w-full rounded-md"/>}
      <div className="flex flex-wrap gap-1.5">{list.map(s=><Button variant="outline" size="sm" className={cn('h-auto min-h-7 whitespace-normal',s===program&&'border-live shadow-[inset_0_-3px_var(--live)]')} key={s} aria-pressed={s===program} onClick={()=>request('SetCurrentProgramScene',{sceneName:s})}>{s}</Button>)}</div>
      <section className="grid gap-2 border-t pt-3"><h3 className="font-bold">Follow Director scenes</h3>
        <label className={check}><input className="size-4" type="checkbox" checked={auto} onChange={e=>follow(e.target.checked?owner:'')}/>Switch OBS for this {place}</label>
        <NativeSelect aria-label="Director scene" value={route} onChange={e=>select(e.target.value as Scene)}>{offered.map(([v,n])=><option key={v} value={v}>{n}</option>)}</NativeSelect>
        <NativeSelect aria-label="OBS scene" value={mapping[route]||''} onChange={e=>map(route,e.target.value)}>
          <option value="">No switch</option>{list.map(s=><option key={s}>{s}</option>)}
          {gone(mapping[route])&&<option value={mapping[route]}>{mapping[route]}, not in OBS</option>}</NativeSelect>
        {broken.length>0&&<p role="status" className="text-[13px] leading-[17px] text-warning">No longer in OBS: {broken.map(([k,n])=>`${mapping[k]} (for ${n})`).join(', ')}. Choose other OBS scenes for them.</p>}
      </section>
      <section className="grid gap-2 border-t pt-3"><h3 className="font-bold">Audio and replay</h3>
        <NativeSelect aria-label="OBS input" value={device} onChange={e=>source(e.target.value)}><option value="">Select input</option>{inputs.map(v=><option key={v}>{v}</option>)}</NativeSelect>
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" disabled={!device} onClick={()=>request('ToggleInputMute',{inputName:device})}>Mute or unmute</Button>
          <Button variant="outline" size="sm" disabled={!device} onClick={()=>request('TriggerMediaInputAction',{inputName:device,mediaAction:'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART'})}>Play media</Button>
          <Button variant="outline" size="sm" onClick={()=>request(replay?'StopReplayBuffer':'StartReplayBuffer')}>{replay?'Stop':'Start'} replay buffer</Button>
          <Button variant="outline" size="sm" disabled={!replay} onClick={()=>request('SaveReplayBuffer')}>Save replay</Button>
          <Button variant="outline" size="sm" disabled={!device||!last} onClick={()=>load(true)}>Load replay</Button>
        </div>
        {last&&<p className="text-[13px] break-all text-muted-foreground">{last}</p>}
      </section>
    </fieldset>
    <ConfirmDialog open={loading} onOpenChange={load} title="Load the last replay?" action="Load replay"
      onConfirm={()=>request('SetInputSettings',{inputName:device,inputSettings:{local_file:last,is_local_file:true},overlay:true})}>It replaces the file of the OBS input {device}.</ConfirmDialog>
  </div>;
}
