import {useCallback,useEffect,useState} from 'react';
import {useToast} from '@/contexts/ToastContext';
import {apiError,streamsApi,type Stream} from '@/services/api';

/** All streams, loaded again every few seconds because they start and end on their own. Undefined until the first answer. */
export function useStreams() {
  const {showToast} = useToast();
  const [streams,set] = useState<Stream[]>();
  const [revision,bump] = useState(0);
  useEffect(()=>{
    let active = true;
    const load = ()=>streamsApi.getAll().then(({data})=>{if(active)set(data);},()=>{});
    load();
    const timer = window.setInterval(load,5000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[revision]);
  const run = useCallback(async (work:()=>Promise<unknown>,done:string,failed:string)=>{
    try {await work();showToast(done,'success');} catch(error) {showToast(apiError(error,failed),'error');}
    bump(n=>n+1);
  },[showToast]);
  const setStatus = (stream:Stream,status:Stream['status'])=>
    run(()=>streamsApi.setStatus(stream.id,status),stream.name+(status==='live'?' is on air':' is over'),'Could not change the stream.');
  const remove = (stream:Stream)=>run(()=>streamsApi.delete(stream.id),'Stream deleted','Could not delete the stream.');
  return {streams,setStatus,remove};
}
