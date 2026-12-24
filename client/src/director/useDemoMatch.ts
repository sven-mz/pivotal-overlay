import {useEffect,useState} from 'react';
import {matchesApi} from '@/services/api';
import type {Match} from '@/types/catalog';
import {demoMatch} from './playback';

/** The match a recording plays in. It is in no list, so the Director loads it by itself. */
export function useDemoMatch(on:boolean){
  const [state,set]=useState<{match?:Match}>();
  useEffect(()=>{
    if(!on)return;
    let active=true;
    const look=()=>matchesApi.getOne(demoMatch).then(({data})=>{if(active)set({match:data});},
      error=>{if(active&&error.response?.status===404)set({});});
    look();
    const timer=window.setInterval(look,3000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[on]);
  return on?state:undefined;
}
