import type {ReactNode} from 'react';
import {Button} from '@/components/ui/button';
import type {DeskData} from './deskData';
import type {Choice,Chosen} from './useChoice';
import type {Commands} from './useCommands';
import type {Queue} from './useQueue';

const addTo={timeout:'Add to timeout',intermission:'Add to break',gameover:'Add to map end'};

/** Puts what was chosen on air or in the queue. */
export default function Transport({desk:{out:{program},disabled},choice:{scene:picked,layer},chosen:{name,part,partTime,layerOn,unsponsored},queue:{ahead,finished,plan},commands:{take,add,rundown},hint}:{desk:DeskData;choice:Choice;chosen:Chosen;queue:Queue;commands:Commands;hint:(action:string)=>ReactNode}) {
  const idle=disabled||!picked||unsponsored;
  const full=program.mode==='manual'?rundown.length>=30:finished||plan.rows.length>=11;
  return <>
    <Button className="h-11 min-w-0 flex-1 bg-preview text-base font-bold text-preview-foreground hover:bg-preview/85" disabled={idle} onClick={()=>take('cut')}>
      <span className="truncate">{!picked?'Pick a scene':(layer?layerOn?'Hide ':'Show ':'Cut to ')+name}</span>{picked&&part&&!layerOn&&<span className="font-medium">{partTime} s</span>}{hint('cut')}</Button>
    <Button variant="outline" className="h-11" disabled={idle||!!layer} onClick={()=>take('fade')}>Fade {hint('fade')}</Button>
    <Button variant="outline" className="h-11" disabled={idle||!!layer||full} onClick={add}>{ahead?addTo[ahead]:'Add to queue'}</Button>
  </>;
}
