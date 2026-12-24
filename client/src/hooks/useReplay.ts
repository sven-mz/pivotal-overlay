import {useEffect,useState} from 'react';
import {isOutage,retry} from '@/lib/retry';
import type {Replay} from '@/lib/replay';
import {historyApi} from '@/services/api';

/** A recorded round, null when it has no replay and undefined while it loads. */
export function useReplay(match?:string,map?:string,n?:number){
  const key=[match,map,n].join('/');
  const [loaded,set]=useState<{key:string;round:Replay|null}>();
  useEffect(()=>{
    if(!match||!map||!n)return;
    return retry(()=>historyApi.replay(match,map,n),r=>set({key,round:r.data}),e=>{if(!isOutage(e))set({key,round:null});});
  },[key,match,map,n]);
  return loaded?.key===key?loaded.round:undefined;
}
