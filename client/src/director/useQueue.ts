import {useState} from 'react';
import {canPlan,later,planOf,ruleFor,stageOf} from './automation';
import type {Air,DeskData} from './deskData';
import type {Queued,Stage} from './program';
import {sponsorsOn} from './sponsors';

/** The queue of Auto, for the moment that is on or for a later one. */
export function useQueue({match,out,details,fixed,send}:DeskData,{held}:Air) {
  const {game,program}=out;
  /** Up next shows a later moment instead of what comes first. Once that moment is on, it comes first itself. */
  const [early,look]=useState<Stage>();
  const finished=!game?.map&&match.status==='completed';
  const plannable=program.mode==='manual'||finished?[]:later.filter(s=>canPlan(game,s)),ahead=early&&plannable.find(s=>s===early);
  if(early&&game?.map&&!canPlan(game,early))look(undefined);
  // While a round is played the game data does not say whether there is a sponsor for the break.
  const plan=planOf(ahead?{...game!,sponsored:!!sponsorsOn(details.sponsors??[],'sponsor').length}:game,match,out.shown,out.elapsed,details.maps.some(m=>m.veto_type&&m.map_name),out.blocked,ahead);
  const save=(items:Queued[]|null,age?:number)=>send({queue:{stage:plan.stage,items,was:program.queue?.[plan.stage]?.items??null,...(items&&age!==undefined&&{age})}});
  const moment=stageOf(game);
  /** What comes before the queue on its own. */
  function intro() {
    if(plan.running||ahead)return;
    if(!game?.map)return match.status==='upcoming'?{name:'Starting soon',note:'Now, until CS2 sends data'}:undefined;
    if(program.hidden.includes('moments')||fixed.includes('moments'))return;
    return {name:'Round won',note:'When the round ends, on its own',seconds:ruleFor(program,'round').duration};
  }
  return {plan,ahead,finished,save,
    /** For the list on the screen. */
    list:{ahead,later:plannable,onAhead:look,plan:finished?{...plan,rows:[]}:plan,mode:program.mode,held:!!held,onChange:save,intro:intro(),
      here:moment==='timeout'?'Timeout':moment==='warmup'?'Warmup':moment==='buy'?'Buy time':'Next round'}};
}
export type Queue=ReturnType<typeof useQueue>;
