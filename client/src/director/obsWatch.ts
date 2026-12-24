/** What OBS says about its stream or recording. */
export type Status={active:boolean;reconnecting?:boolean;skipped?:number;total?:number};
export type Watch={active:boolean;/** It ran and has not come back. */missing:boolean;stops:number;reconnecting:boolean;slow:boolean;trail:{at:number;skipped:number;total:number}[]};
export const unwatched:Watch={active:false,missing:false,stops:0,reconnecting:false,slow:false,trail:[]};

/** Milliseconds and frames that dropped frames are judged by, so a short hiccup is no alarm. */
const SPAN=30000,FRAMES=300;
export function watch(was:Watch,now:Status,at:number):Watch{
  const stopped=was.active&&!now.active;
  const next={active:now.active,missing:!now.active&&(stopped||was.missing),stops:was.stops+(stopped?1:0),reconnecting:now.active&&!!now.reconnecting};
  if(!now.active)return {...next,slow:false,trail:[]};
  const point={at,skipped:now.skipped??0,total:now.total??0};
  // A new stream counts from zero.
  const trail=[...was.trail.filter(p=>at-p.at<=SPAN&&p.total<=point.total&&p.skipped<=point.skipped),point];
  const frames=point.total-trail[0].total,share=frames?(point.skipped-trail[0].skipped)/frames:0;
  // Between the two limits nothing changes, so the warning does not flicker.
  return {...next,trail,slow:frames<FRAMES?was.slow:share>=.05||was.slow&&share>=.01};
}
/** `key` names one stop, so a wanted one can be put aside and the next one counts again. */
export type Notice={text:string;key?:string};
export const notices=(stream:Watch,record:Watch):Notice[]=>[
  ...(stream.missing?[{text:'The stream has stopped in OBS.',key:'stream'+stream.stops}]:[]),
  ...(stream.reconnecting?[{text:'OBS lost the connection to the stream and tries again.'}]:
    stream.slow?[{text:'OBS drops frames of the stream. The upload is too slow or unstable.'}]:[]),
  ...(record.missing?[{text:'The recording has stopped in OBS.',key:'record'+record.stops}]:[]),
];
