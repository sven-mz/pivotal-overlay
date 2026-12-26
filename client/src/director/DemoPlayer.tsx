import {useCallback,useEffect,useState} from 'react';
import axios from 'axios';
import {useNavigate} from 'react-router-dom';
import {Pause,Play,Plus,Square} from 'lucide-react';
import {ConfirmDialog,Segmented} from '@/components/admin/page';
import {Button} from '@/components/ui/button';
import {NativeSelect} from '@/components/ui/native-select';
import {useLive} from '@/contexts/LiveContext';
import {mapName,matchName} from '@/lib/match';
import {cn} from '@/lib/utils';
import api,{apiError,startDownload} from '@/services/api';
import {clock,demoMatch,sampleMap,roundAt,roundName,type PlaybackRound} from './playback';

type State={state:'idle'|'loading'|'ready'|'failed';/** Names this rehearsal, so a command never reaches another one. */key?:string;/** Director windows that have it open. */windows?:number;error?:string;file?:string;position:number;duration:number;paused:boolean;ended:boolean;speed:number;invented?:boolean;rounds:PlaybackRound[]};
type Recorded={file:string;size:number;modified:number;recording:boolean;name:string|null};
type Access={disabled:boolean;secret:string};
const headers=(secret:string)=>({headers:{Authorization:'Bearer '+secret}});

/** What is being played, looked up again every second. */
function usePlayback(){
  const [state,set]=useState<State>();
  const look=useCallback(()=>api.get<State>('/playback').then(({data})=>set(data),()=>{}),[]);
  useEffect(()=>{
    look();
    const timer=window.setInterval(look,1000);
    return ()=>window.clearInterval(timer);
  },[look]);
  return {state,set,look};
}

/** Chooses a recording and opens it in the Director. Without any there is nothing to choose.
    With `sample` there is an invented map too, so a rehearsal is always possible. */
export function RecordingPicker({disabled,secret,sample}:Access&{sample?:boolean}){
  const {matches}=useLive();
  const navigate=useNavigate();
  const {state,set,look}=usePlayback();
  const [list,setList]=useState<Recorded[]>();
  const [file,pick]=useState('');
  const [match,teams]=useState('');
  /** Only the window that started a recording opens it. */
  const [own,begin]=useState<string>();
  /** The running rehearsal that a new one would end. */
  const [ending,ask]=useState<string>();
  const [error,fail]=useState<string>();
  /** Counts what was added and deleted here, so the list is loaded again. */
  const [changes,changed]=useState(0);
  const [adding,add]=useState(false),[deleting,remove]=useState<Recorded>();
  const recording=state?.state,started=!!own&&own===state?.key;
  useEffect(()=>{
    let active=true;
    api.get<Recorded[]>('/recordings').then(({data})=>{if(active)setList(data.filter(r=>!r.recording));},()=>{if(active)fail('The recordings could not be loaded.');});
    return ()=>{active=false;};
  },[recording,changes]);
  useEffect(()=>{if(started&&recording==='ready')navigate('/director/console/'+demoMatch);},[started,recording,navigate]);
  const invented=!!sample&&!!list&&(file===sampleMap||!list.length);
  const chosen=invented?undefined:list?.find(r=>r.file===file)??list?.[0];
  const loading=recording==='loading';
  async function play(replace?:string){
    if(!chosen&&!invented)return;
    fail(undefined);
    if(!replace&&recording==='ready')return ask(state?.key);
    try{
      const {data}=await api.post<State>('/playback',{...(chosen?{file:chosen.file,match:chosen.name?undefined:match}:{file:sampleMap}),replace},headers(secret));
      set(data);begin(data.key);
    }catch(e){
      await look();
      fail(axios.isAxiosError(e)&&e.response?.data?.running?'Somebody else just started a rehearsal.':apiError(e,'Could not play the recording.'));}
  }
  async function upload(files:File[]){
    fail(undefined);add(true);
    const problems:string[]=[];
    for(const f of files){
      try{
        const {data}=await api.put<{file:string}>('/recordings/'+encodeURIComponent(f.name),f,{headers:{...headers(secret).headers,'Content-Type':'application/gzip'}});
        pick(data.file);begin(undefined);
      }catch(e){problems.push((files.length>1?f.name+': ':'')+apiError(e,'The recording could not be added.'));}
    }
    if(problems.length)fail(problems.join(' '));
    changed(n=>n+1);add(false);
  }
  async function fetchFile({file}:Recorded){
    fail(undefined);
    try{await startDownload('/recordings/'+encodeURIComponent(file)+'/download',undefined,headers(secret));}
    catch(e){fail(apiError(e,'The recording could not be downloaded.'));changed(n=>n+1);}
  }
  async function erase({file}:Recorded){
    fail(undefined);
    try{await api.delete('/recordings/'+encodeURIComponent(file),headers(secret));pick('');}
    catch(e){fail(apiError(e,'The recording could not be deleted.'));}
    changed(n=>n+1);
  }
  const text=error??(started&&recording==='failed'?state?.error:undefined);
  return <div className="grid max-w-full gap-2">
    <div className={cn('flex flex-wrap items-center gap-2',sample&&'justify-center')}>
      {!!list?.length&&<NativeSelect aria-label="Recording" className="min-w-0 flex-[1_1_220px]" value={chosen?.file??''} disabled={!list||loading} onChange={e=>{pick(e.target.value);begin(undefined);fail(undefined);}}>
        {list?.map(r=><option key={r.file} value={r.file}>{r.name??'Unknown match'}, {new Date(r.modified).toLocaleString([],{dateStyle:'medium',timeStyle:'short'})}, {(r.size/1e6).toFixed(1)} MB</option>)}
        {sample&&<option value={sampleMap}>Sample map, invented</option>}
      </NativeSelect>}
      {chosen&&!chosen.name&&<NativeSelect aria-label="Teams from match" className="min-w-0 flex-[1_1_220px]" value={match} disabled={loading} onChange={e=>teams(e.target.value)}>
        <option value="">Teams from match</option>
        {matches.map(m=><option key={m.id} value={m.id}>{matchName(m)}</option>)}
      </NativeSelect>}
      {(sample||!!list?.length)&&<Button disabled={disabled||loading||!invented&&(!chosen||!chosen.name&&!match)} onClick={()=>play()}><Play aria-hidden/>{loading?'Loading':!sample?'Play recording':list&&!list.length?'Start with sample map':'Start rehearsal'}</Button>}
      {recording==='ready'&&!started&&<Button variant="outline" onClick={()=>navigate('/director/console/'+demoMatch)}>Open running rehearsal</Button>}
    </div>
    <div className={cn('flex flex-wrap items-center gap-2',sample&&'justify-center')}>
      <Button asChild variant="outline" size="sm" className={cn((disabled||adding)&&'pointer-events-none opacity-50')}><label><Plus aria-hidden/>{adding?'Adding':'Add recordings'}
        <input type="file" className="sr-only" multiple accept=".gz" disabled={disabled||adding} onChange={e=>{const files=[...e.target.files??[]];e.target.value='';if(files.length)upload(files);}}/></label></Button>
      {chosen&&<Button variant="outline" size="sm" disabled={disabled} onClick={()=>fetchFile(chosen)}>Download recording</Button>}
      {chosen&&<Button variant="destructive" size="sm" disabled={disabled||loading||adding} onClick={()=>remove(chosen)}>Delete recording</Button>}
    </div>
    <ConfirmDialog open={!!deleting} onOpenChange={on=>{if(!on)remove(undefined);}} title="Delete this recording?" action="Delete recording" onConfirm={()=>deleting&&erase(deleting)}>
      {deleting&&`${deleting.name??'Unknown match'}, ${new Date(deleting.modified).toLocaleString([],{dateStyle:'medium',timeStyle:'short'})}. It cannot be played any more. The match and its results stay. This cannot be undone.`}</ConfirmDialog>
    <ConfirmDialog open={!!ending} onOpenChange={on=>{if(!on)ask(undefined);}} title="Replace the running rehearsal?" action="Replace rehearsal" onConfirm={()=>play(ending)}>
      {state?.windows?`It is open in ${state.windows===1?'a Director window':state.windows+' Director windows'}. The new one takes its place there too.`:'No Director window has it open now. It ends when the new one starts.'}</ConfirmDialog>
    {sample&&list&&!list.length&&<p className="text-[13px] leading-[17px] text-muted-foreground">For real data, record a match in its Director, under Setup, Recording, or add files that you have already.</p>}
    {text&&<p role="alert" className="text-warning">{text}</p>}
  </div>;
}

/** Transport of the recording, above the desk of the demo match. */
export default function PlaybackBar({disabled,secret}:Access){
  const navigate=useNavigate();
  const {state,set}=usePlayback();
  const [error,fail]=useState<string>();
  const [stopping,ask]=useState<string>();
  async function change(patch:{paused?:boolean;speed?:number;round?:number}){
    fail(undefined);
    try{set((await api.patch<State>('/playback',{...patch,key:state?.key},headers(secret))).data);}
    catch(e){fail(apiError(e,'Could not change the playback.'));}
  }
  async function stop(key?:string){
    fail(undefined);
    try{await api.delete('/playback',{...headers(secret),params:{key}});navigate('/director');}
    catch(e){fail(apiError(e,'Could not stop the playback.'));}
  }
  if(state?.state==='failed')return <p role="alert" className="text-warning">{state.error}</p>;
  if(state?.state!=='ready')return null;
  const {rounds,position,duration,paused,ended,speed,invented,key,windows=1}=state,others=windows-1,at=roundAt(rounds,position);
  const maps=[...new Set(rounds.map(r=>r.map))];
  return <section aria-label="Recording" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card p-2">
    <strong className="rounded-md border border-preview bg-preview-muted px-2 py-0.5 text-preview">Rehearsal, not on air</strong>
    <Button variant="outline" className="min-w-[104px]" disabled={disabled} onClick={()=>change({paused:!paused})}>
      {paused?<Play aria-hidden/>:<Pause aria-hidden/>}{ended?'Play again':paused?'Play':'Pause'}</Button>
    <div className="w-36"><Segmented label="Speed" value={String(speed)} disabled={disabled} onChange={v=>change({speed:Number(v)})}
      options={[1,2,4].map(n=>({value:String(n),name:n+'x'}))}/></div>
    <NativeSelect aria-label="Go to round" className="min-w-0 flex-[1_1_200px] sm:max-w-72" value={at} disabled={disabled} onChange={e=>change({round:Number(e.target.value)})}>
      {maps.map(map=><optgroup key={map} label={mapName(map)}>
        {rounds.map((r,i)=>r.map===map&&<option key={i} value={i}>{roundName(r)}</option>)}
      </optgroup>)}
    </NativeSelect>
    <span className="tabular-nums text-muted-foreground">{clock(position)} / {clock(duration)}</span>
    {invented&&<span className="text-[13px] text-muted-foreground">Sample map, invented</span>}
    <Button variant="outline" className="ml-auto" disabled={disabled} onClick={()=>others>0?ask(key):stop(key)}><Square aria-hidden/>Stop rehearsal</Button>
    <ConfirmDialog open={!!stopping} onOpenChange={on=>{if(!on)ask(undefined);}} title="Stop the rehearsal for everybody?" action="Stop for everybody" onConfirm={()=>stop(stopping)}>
      {others>0?`${others===1?'Another Director window has':others+' other Director windows have'} it open. To leave without stopping it, close this window or open another page.`:'No other Director window has it open any more.'}</ConfirmDialog>
    {error&&<p role="alert" className="w-full text-warning">{error}</p>}
  </section>;
}
