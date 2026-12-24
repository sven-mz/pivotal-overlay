import {useEffect,useState} from 'react';
import {imageUrl} from '@/config';

export type Person={name:string;url?:string;side?:string};

const known=new Map<string,boolean>();
const load=(url:string,readable:boolean)=>new Promise<HTMLImageElement|null>(done=>{
  const img=new Image();
  if(readable)img.crossOrigin='anonymous';
  img.onload=()=>done(img);
  img.onerror=()=>done(null);
  img.src=imageUrl(url);
});
/** Whether a photo has a transparent background: both upper corners are empty. */
async function isCutout(url:string){
  const img=await load(url,true);
  // Other servers may not let us look into the picture. One that is missing becomes a silhouette, which is cut out.
  if(!img)return !await load(url,false);
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=16;
  const ctx=canvas.getContext('2d')!;
  ctx.drawImage(img,0,0,16,16);
  const empty=[0,15].every(x=>ctx.getImageData(x,0,1,1).data[3]<32);
  known.set(url,empty);
  return empty;
}
/** True when every photo can stand in front of something else. Undefined until that is known. */
export function useCutouts(people:Person[]):boolean|undefined{
  const key=people.flatMap(p=>p.url||[]).join('\n');
  const [seen,set]=useState<{key:string;ok:boolean}>();
  useEffect(()=>{
    let active=true;
    Promise.all(key.split('\n').filter(Boolean).map(url=>known.get(url)??isCutout(url))).then(all=>{if(active)set({key,ok:all.every(Boolean)});});
    return ()=>{active=false;};
  },[key]);
  return seen?.key===key?seen.ok:undefined;
}
