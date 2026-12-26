import {ChevronDown} from 'lucide-react';
import {Link,useNavigate} from 'react-router-dom';
import {Button} from '@/components/ui/button';
import {DropdownMenu,DropdownMenuContent,DropdownMenuItem,DropdownMenuTrigger} from '@/components/ui/dropdown-menu';
import {Input} from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';
import {useMatchActions} from '@/hooks/useMatchActions';
import type {useStation} from '@/hooks/useStation';
import {useTheme} from '@/hooks/useTheme';
import {formatMatchDate} from '@/lib/dates';
import {bestOf,mapRound,matchName,scoreOf} from '@/lib/match';
import {cn} from '@/lib/utils';
import type {Match} from '@/types/catalog';
import {demoMatch} from './playback';
import type {Control} from './useControl';
import type {Output} from './useOutput';

/** Asks for the admin key, or gives it back. */
export function Access({control:{keyless,secret,busy,lock,unlock}}:{control:Control}) {
  if(keyless)return null;
  return secret?<Button variant="outline" onClick={lock}>Lock</Button>:
    <form className="flex gap-1.5" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const token=String(new FormData(form).get('key')).trim();form.reset();if(token)unlock(token);}}>
      <Input name="key" type="password" autoComplete="off" placeholder="Server admin key" aria-label="Server admin key" required className="w-44"/>
      <Button disabled={busy}>Unlock</Button>
    </form>;
}

export function LinksMenu({match,matchId}:{match?:Match;matchId?:string}) {
  const {copy,copyOverlay}=useMatchActions(),{theme,toggle}=useTheme();
  const suffix=matchId?'/'+matchId:'';
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild><Button variant="outline">Links <ChevronDown/></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="app">
      {match?.status==='live' && <DropdownMenuItem asChild><Link to={'/admin/matches/'+match.id+'/live'}>Live view</Link></DropdownMenuItem>}
      {match && <DropdownMenuItem asChild><Link to={'/director/dock'+suffix} target="_blank" rel="opener">Open dock</Link></DropdownMenuItem>}
      <DropdownMenuItem onSelect={()=>copy(location.origin+'/director/dock'+suffix,'Dock link copied')}>Copy dock link</DropdownMenuItem>
      {match && <DropdownMenuItem onSelect={()=>copyOverlay(match.id)}>Copy OBS link</DropdownMenuItem>}
      <DropdownMenuItem onSelect={toggle}>{theme==='light'?'Dark':'Light'} mode</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

/** The top of the dock in OBS: which match, what is on air, and the score. */
export function DockHeader({match,matchId,matches,fixed,place,out,server,control}:{match?:Match;matchId?:string;matches:Match[];/** Whether the dock follows a station. `place` is empty until that is loaded. */fixed:boolean;place?:ReturnType<typeof useStation>;out:Output;server:boolean;control:Control}) {
  const navigate=useNavigate();
  const score=scoreOf(out.game),map=out.game?.map;
  const note=!match?undefined:map?mapRound(map):match.status==='live'?bestOf(match.format):
    (match.status==='completed'?'Completed':'Not live yet')+(match.match_date?', '+formatMatchDate(match.match_date):'');
  return <div className="flex flex-col gap-2">
    {fixed?<h1 className="font-bold">{place?.gone?'Unknown station':place?.station?.name??'Loading station'}{match&&<span className="font-normal text-muted-foreground">, {matchName(match)}</span>}</h1>:<NativeSelect aria-label="Match" value={matchId || ''} onChange={e=>{navigate('/director/dock'+(e.target.value?'/'+e.target.value:''));control.dismiss();}}>
      <option value="">Select a match</option>
      {[...matches].sort((a,b)=>Number(b.status==='live')-Number(a.status==='live')).map(m=><option key={m.id} value={m.id}>{matchName(m)}{m.status==='live'?', live':m.match_date?', '+formatMatchDate(m.match_date):''}</option>)}
    </NativeSelect>}
    <div className="flex flex-wrap items-center gap-2">
      {match&&<strong className={cn('rounded-sm px-1.5',out.alert?'text-warning':match.id===demoMatch?'bg-secondary':'bg-live text-live-foreground')}>{out.output}</strong>}
      {score&&<strong className="font-display text-xl">{score.first} : {score.second}</strong>}
      <span className={cn('text-muted-foreground',!server&&'text-warning')}>{!server?'Server offline':note}</span>
      <span className="ml-auto"><Access control={control}/></span>
    </div>
  </div>;
}
