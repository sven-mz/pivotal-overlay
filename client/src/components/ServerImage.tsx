import {useEffect,useState,type ComponentProps,type ReactNode} from 'react';
import {imageUrl} from '@/config';

type Props=Omit<ComponentProps<'img'>,'src'|'hidden'|'onError'|'onLoad'>&{url:string;fallback?:ReactNode};

function Attempt({url,fallback,loading,alt='',...rest}:Props) {
  const [attempt,next]=useState(0);
  const [failed,fail]=useState(false);
  useEffect(()=>{
    if(!failed)return;
    const timer=setTimeout(()=>next(n=>n+1),Math.min(15000,3000*(attempt+1)));
    return ()=>clearTimeout(timer);
  },[failed,attempt]);
  // A hidden lazy image never loads, so repeats are eager. The key makes the browser ask again.
  return <>{failed&&fallback}<img {...rest} key={attempt} alt={alt} src={imageUrl(url)} loading={attempt?undefined:loading}
    hidden={failed} onLoad={()=>fail(false)} onError={()=>fail(true)}/></>;
}
/** Image from the server or a link. Hidden while it cannot be loaded, and tried again until it can. */
export default function ServerImage(props:Props) {
  return <Attempt key={props.url} {...props}/>;
}
