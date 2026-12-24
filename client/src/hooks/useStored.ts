import {useCallback,useEffect,useState} from 'react';

type Table=Record<string,string>;
/** A table in the browser storage. Every window of the browser changes only its own entry and sees the changes of the others. */
export function useStored(name:string,read:(saved:string|null)=>Table) {
  const [table,show]=useState(()=>read(localStorage.getItem(name)));
  useEffect(()=>{
    const listen=(e:StorageEvent)=>{if(e.key===name||e.key===null)show(read(localStorage.getItem(name)));};
    window.addEventListener('storage',listen);
    return ()=>window.removeEventListener('storage',listen);
  },[name,read]);
  const set=useCallback((key:string,value:string)=>{
    const next={...read(localStorage.getItem(name)),[key]:value};
    localStorage.setItem(name,JSON.stringify(next));
    show(next);
  },[name,read]);
  return [table,set] as const;
}
