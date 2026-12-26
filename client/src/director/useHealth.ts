import {useEffect,useState} from 'react';
import api from '@/services/api';
import type {CS2GameState} from '@/types/gamestate';

/** `absent` are players of this map gone from the game data, `for` milliseconds. */
export type Health = {age:number|null;held:boolean;outputs:number;warning?:string;
  /** Outputs on the fixed OBS link, whatever match they show now. */
  fixed?:number;
  /** The station of the match. `age` also counts data from the CS2 menu. */
  station?:{name:string;age:number|null;/** An app is paired with it, so its CS2 gets the observer keys. */app:boolean};
  /** CS2 plays a map that this match does not expect now. `urgent` when it is a real round. */
  wrong?:{kind:'other'|'again';map:string;name:string;text:string;urgent:boolean};
  /** Why the last automatic backup failed. */
  backup?:string;
  /** CS2 did not release the fixed keys of the match yet. */
  keysLeft?:boolean;
  absent?:{steamid:string;name:string;team:string;for:number}[]};

export type Feed={health?:Health;latency:number};
export function useHealth(match?:string,revision=0) {
  const [state,set] = useState<{match:string;health?:Health;latency:number}>();
  useEffect(()=>{
    if (!match) return;
    let active = true;
    async function refresh() {
      const start = performance.now();
      try {
        const {data} = await api.get<Health>('/diagnostics/'+match,{timeout:2500});
        if (active) set({match:match!,health:data,latency:Math.round(performance.now()-start)});
      } catch {if (active) set({match:match!,latency:0});}
    }
    refresh();
    const timer = window.setInterval(refresh,2000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[match,revision]);
  return state?.match===match ? state : undefined;
}

/** The same for several matches at once. */
export function useHealths(matches:string[]) {
  const ids = matches.join();
  const [state,set] = useState<Record<string,Health>>({});
  useEffect(()=>{
    if (!ids) return;
    let active = true;
    async function refresh() {
      const list = await Promise.all(ids.split(',').map(id=>api.get<Health>('/diagnostics/'+id,{timeout:2500}).then(r=>[[id,r.data]],()=>[])));
      if (active) set(Object.fromEntries(list.flat()));
    }
    refresh();
    const timer = window.setInterval(refresh,2000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[ids]);
  return state;
}

export function dataStatus(health:Health|undefined,game:CS2GameState|null) {
  if (!health) return {text:'Offline',ok:false};
  if (health.held) return {text:'Paused',ok:false};
  if (game?.map?.phase==='gameover') return {text:'Final',ok:true};
  if (health.age===null) return {text:'Waiting',ok:false};
  if (health.age>60000) return {text:'Lost',ok:false};
  return {text:(health.age/1000).toFixed(1)+' s ago',ok:health.age<=6000};
}
