import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {Button} from '@/components/ui/button';
import {useLive} from '@/contexts/LiveContext';
import {lastCompleted,upcomingOf} from '@/lib/dates';
import {matchName} from '@/lib/match';
import {retry} from '@/lib/retry';
import api from '@/services/api';
import {RecordingPicker} from './DemoPlayer';
import {Picture} from './Monitor';
import NextMatch from './NextMatch';
import SceneBoard from './SceneBoard';
import {samples,scenes,type Scene} from './program';

/** Director without a live match, laid out like the desk of one. Nothing runs until a rehearsal is started. */
export default function Rehearsal({disabled,secret}:{disabled:boolean;secret:string}) {
  const [hud,setHud]=useState<number|null>();
  const [picked,pick]=useState('game');
  useEffect(()=>retry(()=>api.get<{id:number;slug:string}[]>('/huds'),r=>setHud(r.data.find(h=>h.slug==='pivotal-one')?.id??null),()=>setHud(null)),[]);
  const {matches}=useLive(),last=lastCompleted(matches);
  return <>
    {last&&<p className="text-muted-foreground">Last match: <Link className="font-semibold text-foreground underline" to={'/director/console/'+last.id}>{matchName(last)}</Link></p>}
    <div className="flex flex-wrap items-stretch gap-4">
      <section aria-label="Rehearsal" className="flex min-h-[280px] min-w-0 flex-[440_1_340px] flex-col items-center justify-center gap-3 rounded-xl border-2 bg-card p-6 text-center">
        <h2 className="text-xl font-bold">No live match</h2>
        <p className="max-w-[46ch] text-muted-foreground">The Director opens a match as soon as it goes live. Until then you can rehearse the show. The OBS link and your matches do not change.</p>
        <RecordingPicker sample disabled={disabled} secret={secret}/>
      </section>
      <section aria-label="Preview" className="min-w-0 flex-[640_1_420px] overflow-hidden rounded-xl border-2 border-preview bg-card">
        <div className="flex min-h-10 items-center gap-2.5 px-3.5"><span className="rounded-md bg-preview px-2.5 py-0.5 text-[13px] leading-[18px] font-bold text-preview-foreground">Preview</span>
          <strong className="truncate font-semibold">{samples[picked]??scenes[picked as Scene]}</strong><span className="truncate text-[13px] text-muted-foreground">Invented data</span></div>
        {hud?<Picture title="Preview" src={'/preview/'+hud+'/'+(picked==='game'?'normal':picked)+'?monitor=1'}/>
          :hud===null&&<p className="p-3.5 text-warning">The preview is not available. Check the server.</p>}
      </section>
    </div>
    <div className="-mx-4 -mb-4 flex-1 border-t bg-card p-4 lg:-mx-5 lg:px-5"><SceneBoard selected={picked} onPick={pick} samples={samples}/></div>
  </>;
}

/** Beside it: what is left to do before the next match. */
export function Upcoming() {
  const {matches,loaded}=useLive();
  const [next,...after]=upcomingOf(matches);
  if(next)return <NextMatch key={next.id} match={next} after={after.slice(0,3)}/>;
  return loaded&&<section aria-label="Next match" className="grid justify-items-start gap-2">
    <h2 className="font-bold">No upcoming match</h2>
    <p className="text-[13px] leading-[17px] text-muted-foreground">Create one to get its OBS link and CS2 config.</p>
    <Button asChild size="sm"><Link to="/admin/matches/new">New match</Link></Button></section>;
}
