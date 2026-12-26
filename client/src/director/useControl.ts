import {isAxiosError} from 'axios';
import {useEffect,useState} from 'react';
import {desktopServer} from '@/config';
import api,{adminKeyRequired,clearAdminKey,getAdminKey,rememberAdminKey} from '@/services/api';
import type {Change} from './deskData';

/** The admin key of this window and the commands it allows. */
export function useControl(matchId:string|undefined,server:boolean) {
  const [secret,setKey]=useState(getAdminKey);
  const [keyless,setKeyless]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    let active=true;
    adminKeyRequired().then(required=>{if(active)setKeyless(!required);});
    return ()=>{active=false;};
  },[server]);

  /** Resolves to whether the server took it. */
  async function ask(request:()=>Promise<unknown>) {
    setBusy(true);setNotice('');
    try {
      await request();
      return true;
    } catch (error) {
      if(isAxiosError(error) && error.response?.status===401) {
        setKey('');setNotice(desktopServer?'Check the admin key. The app on the server PC shows it under Settings.':'Check the server admin key.');
      } else if(isAxiosError(error) && error.response?.status===409) setNotice(error.response.data?.error||'Command failed. Check the match and server.');
      else setNotice('Command failed. Check the match and server.');
      return false;
    } finally {setBusy(false);}
  }
  const headers=(key:string)=>({headers:{Authorization:'Bearer '+key}});
  const send=(change:Change)=>ask(()=>api.patch('/director/'+matchId,change,headers(secret)));
  const unlock=(key:string)=>ask(async()=>{await api.post('/director/unlock',{},headers(key));rememberAdminKey(key);setKey(key);});
  return {secret,keyless,unlocked:keyless||!!secret,busy,notice,dismiss:()=>setNotice(''),send,unlock,lock:()=>{clearAdminKey();setKey('');}};
}
export type Control=ReturnType<typeof useControl>;
