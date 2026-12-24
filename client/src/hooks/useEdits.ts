import {useState} from 'react';
import {clashes,open,withEdit,type Edits,type Value} from '@/lib/edits';
import {useUnsaved} from '@/lib/unsaved';

/** Fields that others can change too. Only what was entered here is kept, the rest follows `saved`.
    A change ends when it is saved, and leaving the page before asks. */
export function useEdits(saved:(key:string)=>Value) {
  const [all,put]=useState<Edits>({});
  const edits=open(all,saved);
  if(edits!==all)put(edits);
  useUnsaved(Object.keys(edits).length>0);
  return {
    edits,
    value:(key:string)=>edits[key]?.to??saved(key),
    set:(key:string,to:Value)=>put(now=>withEdit(now,key,saved(key),to)),
    /** Forgets the changes whose key begins with `start`. */
    drop:(start:string)=>put(now=>Object.fromEntries(Object.entries(now).filter(([key])=>!key.startsWith(start)))),
    clashing:clashes(edits,saved),
  };
}
