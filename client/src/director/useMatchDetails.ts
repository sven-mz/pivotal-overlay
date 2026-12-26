import {useEffect,useState} from 'react';
import {retry} from '@/lib/retry';
import type {Profile} from '@/pages/overlay/Camera';
import api,{playersApi} from '@/services/api';
import type {CS2GameState} from '@/types/gamestate';
import type {Queued} from './program';
import type {MapRow} from './Scenes';
import type {Sponsor} from './sponsors';

const nothing={maps:[] as MapRow[],sponsors:undefined as Sponsor[]|undefined,players:[] as (Profile & {team_short_name?:string})[]};
export type MatchDetails=typeof nothing & {/** They could not be loaded, and it keeps trying. */missing:boolean};

/** The maps, sponsors and players of a match. */
export function useMatchDetails(match:string,revision:number,game:CS2GameState|null):MatchDetails {
  const [details,set]=useState<MatchDetails>({...nothing,missing:false});
  useEffect(()=>retry(()=>Promise.all([api.get('/matches/'+match+'/maps'),api.get('/sponsors',{params:{match}}),playersApi.forMatch(match)]),
    ([maps,sponsors,players])=>set({maps:maps.data,sponsors:sponsors.data,players:players.data,missing:false}),
    ()=>set(d=>({...d,missing:true}))),[match,revision,game?.map?.name,game?.map?.phase]);
  return details;
}

/** What was chosen for a scene in a queue, in words. */
export function describe(item:Queued,{maps,sponsors,players}:MatchDetails,game:CS2GameState|null) {
  const [on,n]=item.round?.split('/')??[];
  const player=item.player==='observed'?'Observed player':players.find(p=>String(p.id)===item.player)?.nickname??game?.allplayers?.[item.player!]?.name??'Unknown player';
  return [item.title&&'"'+item.title+'"',item.player&&player,n&&'Round '+n+' on '+(maps.find(m=>m.map_name===on)?.map_display_name||on),
    item.sponsor&&'Sponsor '+(sponsors?.find(s=>s.id===item.sponsor)?.name??'unknown')].filter(Boolean).join(', ');
}
