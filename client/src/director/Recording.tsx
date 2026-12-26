import {dataPath} from '@/config';
import {useEffect,useState} from 'react';
import {Button} from '@/components/ui/button';
import api,{apiError} from '@/services/api';

const help='text-[13px] leading-[17px] text-muted-foreground';
type Status={recording:boolean;file?:string;started?:number;packets?:number;last?:string;error?:string};

/** Records the raw game data of this match into server/data/recordings, to test with real data or play the match again. */
export default function Recording({match,disabled,secret}:{match:string;disabled:boolean;secret:string}){
  const [state,set]=useState<Status>({recording:false});
  const [busy,wait]=useState(false);
  const [error,fail]=useState<string>();
  const path='/director/'+match+'/recording';
  useEffect(()=>{
    let active=true;
    const look=()=>api.get<Status>(path).then(({data})=>{if(active)set(old=>({...data,last:old.last}));},()=>{});
    look();
    const timer=window.setInterval(look,5000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[path]);
  async function toggle(){
    wait(true);fail(undefined);
    try{
      const {data}=await api.put<Status>(path,{on:!state.recording},{headers:{Authorization:'Bearer '+secret}});
      set(data);
    }catch(e){fail(apiError(e,'Could not change the recording.'));}
    finally{wait(false);}
  }
  return <>
    <p className={help}>Keeps every change of the game data in a file in {dataPath('recordings')}. Play it later as a rehearsal, here or in the Director without a live match.</p>
    {state.recording?<p className="text-warning">Recording since {new Date(state.started!).toLocaleTimeString()}, {state.packets} packets, {state.file}</p>
      :state.last&&<p className={help}>Saved {state.last}, {state.packets} packets.</p>}
    <Button variant={state.recording?'destructive':'outline'} disabled={disabled||busy} onClick={toggle}>{state.recording?'Stop recording':'Start recording'}</Button>
    {(error||state.error)&&<p role="status" className="text-warning">{error||state.error}</p>}
  </>;
}
