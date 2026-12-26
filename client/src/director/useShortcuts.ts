import {useEffect,useState} from 'react';
import {useStored} from '@/hooks/useStored';
import {bindingsFrom} from './keys';
import {useGlobalKeys} from './useGlobalKeys';

/** The keys of this window, and those that also work in every other program. */
export function useShortcuts(perform:(action:string)=>void,disabled:boolean,dock:boolean) {
  const [on,turn]=useState(false);
  const [bindings,bind]=useStored('director.shortcuts',bindingsFrom);
  const everywhere=useGlobalKeys(!dock,perform);
  useEffect(()=>{
    if(!on||disabled)return;
    const listen=(e:KeyboardEvent)=>{
      if(e.repeat||e.ctrlKey||e.altKey||e.metaKey||/INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement)?.tagName))return;
      const action=Object.keys(bindings).find(k=>bindings[k]===e.key);
      if(!action)return;
      e.preventDefault();
      perform(action);
    };
    window.addEventListener('keydown',listen);return ()=>window.removeEventListener('keydown',listen);
  });
  return {on,turn,bindings,bind,everywhere};
}
export type Shortcuts=ReturnType<typeof useShortcuts>;
