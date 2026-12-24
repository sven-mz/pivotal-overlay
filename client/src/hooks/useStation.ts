import {useEffect,useState} from 'react';
import {isAxiosError} from 'axios';
import {stationsApi,type Station} from '@/services/api';

/** A station and the match on it. Without an answer the last state stays, so a short outage changes nothing. */
export function useStation(id?:string) {
  const [state,set] = useState<{id:string;station?:Station;gone?:boolean}>();
  useEffect(()=>{
    if (!id) return;
    let active = true;
    const load = ()=>stationsApi.getOne(id).then(({data})=>{if (active) set({id,station:data});})
      .catch(error=>{if (active && isAxiosError(error) && error.response?.status===404) set({id,gone:true});});
    load();
    const timer = window.setInterval(load,2000);
    return ()=>{active = false;window.clearInterval(timer);};
  },[id]);
  return state?.id===id ? state : undefined;
}
