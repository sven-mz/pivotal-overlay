import {useEffect,useState} from 'react';
import {useParams} from 'react-router-dom';
import api from '@/services/api';
import Overlay from './Overlay';

/** Time for the next match to load out of sight. Until then the previous one stays on air. */
const LOADING=2500;

/** OBS links that outlive a match: the one of a station shows the match on it, the other one the current match. */
export default function CurrentOverlay() {
  const {stationId}=useParams();
  const [current,setCurrent]=useState<string|null>(null);
  const [shown,show]=useState<string|null>(null);
  useEffect(()=>{
    let active=true;
    // Without an answer the last match stays. A deleted station shows nothing.
    const load=()=>(stationId?api.get<{match_id:string|null}>('/stations/'+stationId).then(r=>r.data.match_id):api.get<{id:string|null}>('/current').then(r=>r.data.id))
      .then(id=>{if(active)setCurrent(id);}).catch(e=>{if(active&&e?.response?.status===404)setCurrent(null);});
    load();
    const timer=window.setInterval(load,2000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[stationId]);
  useEffect(()=>{
    if(current===shown)return;
    const timer=window.setTimeout(()=>show(current),shown&&current?LOADING:0);
    return ()=>window.clearTimeout(timer);
  },[current,shown]);
  const ids=[...new Set([shown,current])].filter(id=>id!==null);
  return <>{ids.map(id=><div key={id} className="fixed inset-0" style={{visibility:id===shown?'visible':'hidden'}}><Overlay id={id} shown={id===shown} follows={!stationId}/></div>)}</>;
}
