import {useCallback,useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import type {AxiosResponse} from 'axios';
import {useToast} from '@/contexts/ToastContext';
import {clashText,merge,pick,saveOver,type Loaded} from '@/lib/merge';
import {isOutage,retry} from '@/lib/retry';
import {leaving} from '@/lib/unsaved';
import {apiError,liveQuestion} from '@/services/api';

/** A value being edited, and whether it differs from what is saved. */
export function useDraft<T extends object>(initial:T|(()=>T)) {
  const [value,set] = useState(initial);
  const [saved,keep] = useState(value);
  const change = useCallback((patch:Partial<T>)=>set(v=>({...v,...patch})),[]);
  const reset = useCallback((next:T)=>{set(next);keep(next);},[]);
  /** Takes over what is saved now and keeps `next` as edited. */
  const rebase = useCallback((next:T,now:T)=>{set(next);keep(now);},[]);
  return {value,saved,change,reset,rebase,dirty:JSON.stringify(value)!==JSON.stringify(saved)};
}

type Source = {
  getAll:()=>Promise<AxiosResponse>;
  getOne:(id:number)=>Promise<AxiosResponse>;
  create:(data:object)=>Promise<unknown>;
  update:(id:number,data:object)=>Promise<unknown>;
  delete:(id:number,was?:object)=>Promise<unknown>;
};
/** Rows of a list page, with delete. `kind` is the singular used in messages. Changes by others show up on their own. */
export function useRows<T extends {id:number}>(source:Pick<Source,'getAll'|'delete'>,kind:string) {
  const {showToast} = useToast();
  const [rows,setRows] = useState<T[]>();
  const [version,bump] = useState(0);
  useEffect(()=>{
    let next:ReturnType<typeof setTimeout>|undefined;
    const stop=retry(()=>source.getAll(),({data})=>{setRows(data);next=setTimeout(()=>bump(v=>v+1),5000);},
      error=>showToast(apiError(error,'Could not load the '+kind+' list.'),'error'));
    return ()=>{stop();clearTimeout(next);};
  },[source,kind,showToast,version]);
  const reload = ()=>bump(v=>v+1);
  /** `was` is what the question showed. The server keeps a row that somebody changed since. */
  async function remove(id:number,was?:object) {
    try {
      await source.delete(id,was);
      setRows(old=>old?.filter(r=>r.id!==id));
      showToast(kind.charAt(0).toUpperCase()+kind.slice(1)+' deleted','success');
    } catch(error) {showToast(apiError(error,'Could not delete the '+kind+'.'),'error');}
    // A list that was loaded before must not bring the row back, and a refusal means that the list is old.
    reload();
  }
  return {rows,remove,reload};
}

/** Loads one record into a draft and saves it back. `read` turns the row into form values, it must be stable. */
export function useRecord<T extends object>(source:Source,kind:string,path:string,id:string|undefined,initial:T|(()=>T),read:(row:never)=>T) {
  const {showToast} = useToast();
  const navigate = useNavigate();
  const draft = useDraft<T>(initial);
  const {reset,rebase} = draft;
  const loaded = useRef<Loaded<T,object>>(undefined);
  const [saving,setSaving] = useState(false);
  const [ready,setReady] = useState<string>();
  const [gone,setGone] = useState(false);
  /** Set when saving would change a live match. The page asks, then saves with `live`. */
  const [question,ask] = useState<string>();
  const here = useRef(true);
  useEffect(()=>{here.current=true;return ()=>{here.current=false;};},[]);
  useEffect(()=>{
    if (!id) return;
    return retry(()=>source.getOne(Number(id)),({data})=>{const form=read(data as never);loaded.current={form,raw:data};reset(form);setReady(id);},error=>{
      showToast(apiError(error,'Could not load the '+kind+'.'),'error');
      if (!isOutage(error)) navigate(path);
    });
  },[source,kind,path,id,read,reset,navigate,showToast]);
  useEffect(()=>{
    if (!id||ready!==id) return;
    const timer=setInterval(()=>source.getOne(Number(id)).catch(error=>{if(error?.response?.status===404)setGone(true);}),5000);
    return ()=>clearInterval(timer);
  },[source,id,ready]);
  /** `shape` turns the form values into what the server takes. */
  async function save(shape:(value:T)=>object=v=>v,live=false) {
    setSaving(true);
    try {
      const key=Number(id),from=loaded.current;
      if (id && from) {
        const result = await saveOver(draft.value,from,(value,raw)=>source.update(key,{...shape(value),live,was:pick(raw,Object.keys(value))}),
          async()=>{const {data}=await source.getOne(key);return {form:read(data as never),raw:data as object};},merge);
        if ('clash' in result) {
          loaded.current=result.from;
          rebase(result.clash,result.from.form);
          return showToast(clashText(kind),'error');
        }
      } else await (id?source.update(key,shape(draft.value)):source.create(shape(draft.value)));
      showToast(kind.charAt(0).toUpperCase()+kind.slice(1)+' saved','success');
      // Another page may be open by now, with something typed in it.
      if (here.current) navigate(path,leaving);
    } catch(error) {
      const text=liveQuestion(error);
      if (text) ask(text);
      else showToast(apiError(error,'Could not save the '+kind+'.'),'error');
    }
    finally {setSaving(false);}
  }
  /** For FormPage. */
  const page = {dirty:draft.dirty,saving,loading:!!id&&ready!==id,gone:gone&&`This ${kind} was deleted. Nothing here can be saved any more.`};
  return {...draft,page,save,question,ask};
}
