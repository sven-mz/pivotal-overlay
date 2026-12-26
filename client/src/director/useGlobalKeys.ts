import {useEffect,useMemo,useState} from 'react';
import {desktopApp} from '@/config';
import {useStored} from '@/hooks/useStored';
import {globalFrom} from './keys';

/** Shortcuts that also work while CS2 or OBS is in front. Only the Director window of the desktop app has them. */
export function useGlobalKeys(here:boolean,perform:(action:string)=>void){
  const app=here?desktopApp:undefined;
  const [table,bind]=useStored('director.global',globalFrom);
  const [recording,record]=useState<string>();
  /** Actions whose key another program has. */
  const [taken,refuse]=useState<string[]>([]);
  // While a new key is chosen, the old ones must arrive here.
  const wanted=useMemo(()=>JSON.stringify(table.on&&!recording?Object.entries(table).filter(([action,key])=>action!=='on'&&key):[]),[table,recording]);
  useEffect(()=>{
    if(!app)return;
    let active=true;
    app.hotkeys(JSON.parse(wanted)).then(list=>{if(active)refuse(list??[]);},()=>{});
    return ()=>{active=false;app.hotkeys([]).catch(()=>{});};
  },[app,wanted]);
  useEffect(()=>app?.onHotkey(perform));
  return {here:!!app,table,bind,recording,record,taken};
}
