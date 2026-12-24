import {useState} from 'react';
import {useToast} from '@/contexts/ToastContext';
import type {Hud} from '@/huds/state';
import {latestHud} from '@/lib/hud';
import {clashText,merge,saveOver} from '@/lib/merge';
import {useUnsaved} from '@/lib/unsaved';
import {apiError} from '@/services/api';

const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
type Part<T>={
  hud:Hud;onSaved:(hud:Hud)=>void;
  /** The values of this form in a HUD. */
  read:(hud:Hud)=>T;
  /** Saves `value`. The server refuses when one of the values is no longer as in `was`. */
  send:(value:T,was:T)=>Promise<{data:Hud}>;
  /** For messages, such as "HUD colors". */
  label:string;
};
/** One form of the HUD page. It holds only what was changed in it. The rest follows the HUD, which others can change too. */
export function useHudPart<T extends object>({hud,onSaved,read,send,label}:Part<T>){
  const {showToast}=useToast();
  /** `base` is what the changed fields were when their change began. */
  const [{edit,base},update]=useState<{edit:Partial<T>;base:Partial<T>}>({edit:{},base:{}});
  const [busy,setBusy]=useState(false);
  const saved=read(hud),value={...saved,...edit};
  const dirty=!same(value,saved);
  useUnsaved(dirty);
  const only=(from:object,keys:string[])=>Object.fromEntries(Object.entries(from).filter(([k])=>keys.includes(k))) as Partial<T>;
  function set(patch:Partial<T>){
    update(old=>{
      const next={...old.edit,...patch};
      // A field that is back at the saved value follows the HUD again.
      const keys=Object.keys(next).filter(k=>busy||!same(next[k as keyof T],saved[k as keyof T]));
      return {edit:only(next,keys),base:only({...saved,...old.base},keys)};
    });
  }
  /** Keeps the changes that `keep` names and measures them against `now`. */
  function settle(now:T,keep:(key:keyof T,typed:unknown)=>boolean){
    update(old=>{
      const keys=Object.entries(old.edit).filter(([k,v])=>keep(k as keyof T,v)).map(([k])=>k);
      return {edit:only(old.edit,keys),base:only(now,keys)};
    });
  }
  /** `reset` saves other values than the form shows and drops what was typed. */
  async function save(reset?:()=>Promise<{data:Hud}>){
    setBusy(true);
    let latest=hud;
    try{
      if(reset){const {data}=await reset();update({edit:{},base:{}});onSaved(data);}
      else{
        const from={...saved,...base};
        const result=await saveOver(value,{form:from,raw:from},async(next,was)=>(await send(next,was)).data,async()=>{
          latest=await latestHud(hud);
          return {form:read(latest),raw:read(latest)};
        },merge);
        if('clash' in result){
          settle(result.from.form,()=>true);
          onSaved(latest);
          return showToast(clashText('HUD'),'error');
        }
        // Something may have been typed while this was saving.
        settle(read(result.done),(key,typed)=>!same(typed,value[key]));
        onSaved(result.done);
      }
      showToast(label.charAt(0).toUpperCase()+label.slice(1)+' saved','success');
    }catch(error){showToast(apiError(error,'Could not save the '+label+'.'),'error');}
    finally{setBusy(false);}
  }
  return {value,set,save,dirty,busy,locked:busy||!dirty||!hud.available};
}
