import type {Match} from '@/types/catalog';
import type {ObsState} from './Obs';
import {demoMatch} from './playback';
import {dataStatus,type Health} from './useHealth';
import type {Output} from './useOutput';

/** Something that needs a hand. One with a `key` may have been planned. */
export type Problem={text:string;key?:string};

/** Only what needs a hand. Without any there is nothing to read. */
export function problemsOf({match,out,health,obs,server,wanted}:{match?:Match;out:Output;health?:Health;obs:ObsState;server:boolean;/** Stops that were wanted. The next one counts again. */wanted:string[]}):Problem[] {
  if(!match)return [];
  const playing=match.id===demoMatch,live=match.status==='live';
  const texts=[
    !server&&'The server does not answer.',
    server&&!out.isConnected&&'No connection to the live feed.',
    obs.trouble&&'OBS does not answer. Check that it is running.',
    obs.lost&&`OBS no longer has the scene "${obs.lost}". Choose another one under OBS.`,
    live&&!playing&&health&&!health.outputs&&'The overlay is not open in OBS.',
  ];
  // With the wrong map the data arrives, but this match does not take it.
  const data=health?.wrong?health.wrong.text:live&&health&&!health.held&&!dataStatus(health,out.game).ok&&'No fresh data from CS2.';
  const named=(list:(string|false|undefined)[])=>list.filter((text):text is string=>!!text).map(text=>({text}));
  const notices=live&&!playing?obs.notices.filter(n=>!n.key||!wanted.includes(n.key)):[];
  return [...named(texts),...notices,...named([data])];
}
