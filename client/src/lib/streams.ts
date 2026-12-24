import type {Match} from '../types/catalog.ts';
import type {Stream} from '../services/api.ts';
import {parseServerDate} from './dates.ts';

const time = (value:string|null)=>value?parseServerDate(value).getTime():Infinity;

/** On air first come, planned by their start, and what is over with the latest first. */
export function sortStreams(streams:Stream[]) {
  const of = (status:Stream['status'])=>streams.filter(s=>s.status===status);
  return {
    live:of('live').sort((a,b)=>time(a.started_at)-time(b.started_at)),
    planned:of('planned').sort((a,b)=>time(a.start_at)-time(b.start_at)||0),
    over:of('over').sort((a,b)=>time(b.ended_at)-time(a.ended_at)),
  };
}

/** The matches of a stream in its order. */
export function matchesOf(stream:Stream,matches:Match[]) {
  return stream.matches.flatMap(id=>matches.find(m=>m.id===id)??[]);
}

/** Where a stream stands: the match being played, else the last one played, and the one that comes next. */
export function placeOf(list:Match[]) {
  const live = list.find(m=>m.status==='live');
  return {live,last:list.filter(m=>m.status==='completed').at(-1),next:list.find(m=>m.status==='upcoming'),done:!!list.length&&list.every(m=>m.status==='completed')};
}

/** "45 min", "2 h 5 min" or "3 days". */
export function span(ms:number) {
  const min = Math.max(0,Math.floor(ms/60000));
  if (min>=2880) return Math.floor(min/1440)+' days';
  if (min<60) return min+' min';
  return Math.floor(min/60)+' h'+(min%60?` ${min%60} min`:'');
}

/** How long a stream was on air, or has been until now. Undefined without a start. */
export function lengthOf(stream:Stream,now=Date.now()) {
  return stream.started_at?span((stream.ended_at?time(stream.ended_at):now)-time(stream.started_at)):undefined;
}

/** "Starts in 2 h 5 min". Late once the planned start has passed. */
export function countdown(stream:Stream,now=Date.now()) {
  if (!stream.start_at) return {text:'No start time',late:true};
  const left = time(stream.start_at)-now;
  return left>0?{text:'Starts in '+span(left+59999),late:false}:{text:span(-left)+' past its start',late:true};
}
