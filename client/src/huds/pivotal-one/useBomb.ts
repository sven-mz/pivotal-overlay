import {useState} from 'react';
import type {CS2GameState} from '@/types/gamestate';
import {bombTimes} from './rounds';

/** Follows the bomb. Remembers when it will explode, because a defuse replaces that countdown. */
export function useBomb(game:CS2GameState|null|undefined){
  const {map,round,bomb,phase_countdowns:clock,received}:Partial<CS2GameState>=game??{};
  const [fuse,setFuse]=useState<{round:string;end:number}|null>(null);
  const key=map?.name+'/'+map?.round;
  const defusing=bomb?.state==='defusing';
  const planted=round?.phase==='live'&&(round.bomb==='planted'||bomb?.state==='planted'||defusing);
  const known=received&&fuse?.round===key?(fuse.end-received)/1000:undefined;
  const times=bombTimes(defusing,bomb?.countdown,clock?.phase_ends_in,known);
  if(planted&&!defusing&&received&&times.left!=null){
    const end=received+times.left*1000;
    if(fuse?.round!==key||Math.abs(fuse.end-end)>250)setFuse({round:key,end});
  }
  return {known,planted,defusing,planting:bomb?.state==='planting'&&!planted,...times};
}
