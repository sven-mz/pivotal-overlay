import {useEffect,useState,type ReactNode} from 'react';

const reduced=()=>typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Keeps a card on screen for a moment after it goes, marked `piv-leaving`, so it can fade out instead of vanishing.
 * The wrapper is always there and takes no space, so a card that stays is never mounted again and does not replay its entrance.
 */
export default function Linger({children,ms=280}:{children?:ReactNode;ms?:number}){
  const shown=children||null;
  const [last,setLast]=useState<ReactNode>(shown);
  if(shown&&shown!==last)setLast(shown);
  const leaving=!shown&&last!=null;
  useEffect(()=>{
    if(!leaving)return;
    const timer=window.setTimeout(()=>setLast(null),reduced()?0:ms);
    return ()=>window.clearTimeout(timer);
  },[leaving,ms]);
  const card=shown||last;
  return card?<div className={leaving?'piv-leaving':undefined} style={{display:'contents'}}>{card}</div>:null;
}
