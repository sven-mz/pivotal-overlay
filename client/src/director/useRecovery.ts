import {useState} from 'react';
import {scoreOf} from '@/lib/match';
import api,{apiError} from '@/services/api';
import type {DeskData} from './deskData';

type Question='reset'|'restore'|'reopen';
type Score={a:string;b:string};

/** Puts the score of a match right, when CS2 and the match differ. */
export function useRecovery({match,out:{game},feed,details,secret}:DeskData) {
  /** Rounds that were typed. They belong to one map and start with its score. */
  const [typed,score]=useState<Partial<Score>&{map:number}>();
  /** The score that somebody is asked to confirm. */
  const [offer,propose]=useState({map:0,name:'',a:0,b:0});
  const [asking,put]=useState<Question>();
  const [error,warn]=useState('');
  const last=details.maps.filter(m=>m.status==='live'||m.status==='completed').at(-1);
  const now=last?.status==='live'&&game?.map?.name===last.map_name?scoreOf(game):null;
  const own=typed&&typed.map===last?.id?typed:undefined;
  const a=own?.a??String(now?.first??last?.team1_score??0),b=own?.b??String(now?.second??last?.team2_score??0);
  function ask(question:Question){
    if(question==='restore'&&last)propose({map:last.id,name:last.map_display_name,a:+a,b:+b});
    put(question);
  }
  async function run(action:Question|'resume'|'playInstead'){
    try{
      await api.post('/recovery/'+match.id,{action,confirm:match.id,mapId:action==='reopen'?last?.id:offer.map,a:offer.a,b:offer.b,map:feed?.health?.wrong?.map},{headers:{Authorization:'Bearer '+secret}});
      // While input is paused the banner says so, in every window and until somebody resumes it.
      warn('');score(undefined);
    }catch(e){warn(apiError(e,'Recovery failed. Verify the match, selected map and admin key.'));}
  }
  return {last,a,b,valid:[a,b].every(n=>/^\d{1,3}$/.test(n)),offer,asking,error,ask,run,
    close:()=>put(undefined),
    type:(part:Partial<Score>)=>{if(last)score({...own,map:last.id,...part});}};
}
export type Recovery=ReturnType<typeof useRecovery>;
