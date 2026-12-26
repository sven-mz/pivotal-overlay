import {Button} from '@/components/ui/button';
import type {DeskData} from './deskData';
import {clock} from './text';
import type {Recovery} from './useRecovery';

/** What is wrong with the game data of the match, and the way out. */
export default function DeskNotices({desk:{out:{game},feed,details,disabled},recovery:{ask,run,error}}:{desk:DeskData;recovery:Recovery}) {
  const health=feed?.health,count=Object.keys(game?.allplayers||{}).length;
  const trouble=error||details.missing&&'Cannot load match details. Trying again.';
  return <>
    {health?.held&&<div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-warning bg-card px-3 py-2 text-warning"><span>Incoming scores are paused. Resume only after the game matches the restored score.</span>
      <Button size="sm" disabled={disabled} onClick={()=>run('resume')}>Resume</Button></div>}
    {health?.wrong?<div role="status" className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-warning bg-card px-3 py-2 text-warning"><span>{health.wrong.text}</span>
      {health.wrong.kind==='other'?<Button size="sm" disabled={disabled} onClick={()=>run('playInstead')}>Use this map</Button>
        :<Button size="sm" disabled={disabled} onClick={()=>ask('reopen')}>Reopen map</Button>}</div>
      :health?.warning&&<p className="text-warning">{health.warning}</p>}
    {health?.absent?.length?<p role="status" className="text-warning">Left the game: {health.absent.map(p=>`${p.name||p.steamid} (${p.team}, ${clock(Math.floor(p.for/1000))})`).join(', ')}. Consider a technical pause.</p>
      :game?.map?.phase==='live'&&count!==10&&<p className="text-warning">{count} of 10 players in the game data.</p>}
    {trouble&&<p role="status" className="text-warning">{trouble}</p>}
  </>;
}
