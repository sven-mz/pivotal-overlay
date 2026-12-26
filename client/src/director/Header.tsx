import type {ReactNode} from 'react';
import {Link} from 'react-router-dom';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {TeamLogo} from '@/components/admin/page';
import {Button} from '@/components/ui/button';
import {inApp} from '@/config';
import {useLive} from '@/contexts/LiveContext';
import {formatMatchDate} from '@/lib/dates';
import {bestOf,listPath,mapRound} from '@/lib/match';
import {Score} from '@/components/admin/score';
import {StatusLight} from '@/components/admin/status';
import type {Match} from '@/types/catalog';
import type {ObsState} from './Obs';
import {dataStatus,type Health} from './useHealth';
import type {Output} from './useOutput';

/** Top line of the Director window: the match on the left, what it is connected to on the right. `children` are the actions. */
export default function Header({match,out,health,obs,onObs,children}:{match?:Match;out:Output;health?:Health;obs:ObsState;onObs:()=>void;children:ReactNode}) {
  const {live,index,step,server}=useLive();
  const map=out.game?.map,data=dataStatus(health,out.game);
  const many=!!match&&live.length>1&&live[index]?.id===match.id;
  // Before a match it is normal that no data has come yet.
  const waiting=data.text==='Waiting'&&match?.status!=='live';
  const logo=<><img src="/logo.svg" alt="" className="size-6 shrink-0"/><span className="font-display text-xl font-extrabold">Pivotal</span></>;
  return <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b bg-card px-4 py-2 lg:px-5">
    {inApp?<div className="flex items-center gap-2.5">{logo}</div>:
      <Link to={match?listPath(match):'/admin/dashboard'} title="Back to admin" className="-ml-1 flex items-center gap-2.5 rounded-md px-1 py-0.5 hover:bg-secondary">{logo}<span className="sr-only">, back to admin</span></Link>}
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
      {match?<h1 className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-lg leading-6 font-semibold">
        <TeamLogo url={match.team1_logo_url} size={28}/><span>{match.team1_name}</span>
        <Score match={match} game={out.game} className="text-2xl leading-7"/>
        <span>{match.team2_name}</span><TeamLogo url={match.team2_logo_url} size={28}/></h1>:<h1 className="text-lg font-semibold">Director</h1>}
      {match&&<span className="text-muted-foreground">{map?mapRound(map)
        :match.status==='live'?bestOf(match.format):(match.status==='completed'?'Completed':'Not live yet')+(match.match_date?', '+formatMatchDate(match.match_date):'')}</span>}
      {many&&<div role="group" aria-label="Live match" className="flex items-center gap-1.5">
        <Button variant="outline" size="icon" className="size-(--control-sm)" aria-label="Previous live match" title="Previous live match" onClick={()=>step(-1)}><ChevronLeft/></Button>
        <span className="whitespace-nowrap text-muted-foreground">{index+1} of {live.length} live</span>
        <Button variant="outline" size="icon" className="size-(--control-sm)" aria-label="Next live match" title="Next live match" onClick={()=>step(1)}><ChevronRight/></Button>
      </div>}
    </div>
    <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1.5">
      {!server?<StatusLight tone="bad" label="Server">Offline</StatusLight>:match&&<>
        <button type="button" onClick={onObs} title="Open the OBS tab" className="rounded-sm">
          <StatusLight tone={obs.trouble?'bad':obs.connected?'ok':'idle'} label="OBS">{obs.connected?(obs.stream?'Streaming':'Not streaming')+(obs.record?', recording':''):obs.trouble?'Lost':'Not connected'}</StatusLight></button>
        <StatusLight tone={data.ok?'ok':waiting?'idle':'bad'} label="Game data">{data.text}</StatusLight>
      </>}
      <time className="text-base font-semibold tabular-nums">{new Date(out.now).toLocaleTimeString('en-GB')}</time>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  </header>;
}
