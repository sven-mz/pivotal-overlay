import {useEffect,useState,type ReactNode} from 'react';
import {Link} from 'react-router-dom';
import {Check} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {AddToObs,StartCs2} from '@/components/admin/app-buttons';
import {InstallConfig} from '@/components/admin/install-config';
import {TeamLogo} from '@/components/admin/page';
import {useMatchActions} from '@/hooks/useMatchActions';
import {formatMatchDate} from '@/lib/dates';
import {bestOf,matchName} from '@/lib/match';
import {connections} from '@/lib/readiness';
import {gsiApi,matchMapsApi} from '@/services/api';
import type {Match} from '@/types/catalog';
import {useHealth} from './useHealth';

function Step({done,title,note,children}:{done:boolean;title:string;note:string;children:ReactNode}) {
  return <li className="flex min-h-[50px] flex-wrap items-center justify-end gap-x-2.5 gap-y-1.5 border-t py-2">
    {done?<span className="grid size-[22px] shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Check aria-label="Done" className="size-3.5" strokeWidth={3}/></span>
      :<span role="img" aria-label="Open" className="size-[22px] shrink-0 rounded-full border-2 border-warning"/>}
    <div className="min-w-0 flex-[1_1_150px]"><div className="font-semibold">{title}</div>
      <div className={'text-[13px] leading-[17px] '+(done?'text-muted-foreground':'text-warning')}>{note}</div></div>
    {children}
  </li>;
}

/** Checklist for the match that comes next. */
export default function NextMatch({match,after=[]}:{match:Match;after?:Match[]}) {
  const {copyOverlay,saveConfig}=useMatchActions();
  const health=useHealth(match.id)?.health;
  const [veto,setVeto]=useState<{set:number;all:number}>();
  useEffect(()=>{
    let active=true;
    matchMapsApi.getAll(match.id).then(({data})=>{
      if(active)setVeto({set:data.filter((m:{map_id:number|null})=>m.map_id).length,all:data.length});
    }).catch(()=>{});
    return ()=>{active=false;};
  },[match.id,match]);
  const ready=!!veto&&veto.all>0&&veto.set===veto.all;
  const {obs,data}=connections(health)??{obs:{ok:false,note:'Checking'},data:{ok:false,note:'Checking'}};
  return <section aria-label="Next match" className="flex min-w-0 flex-col">
    <h2 className="font-bold">Next match</h2>
    <div className="mt-1.5 flex flex-wrap items-center gap-2 font-semibold">
      <TeamLogo url={match.team1_logo_url}/><TeamLogo url={match.team2_logo_url}/>{matchName(match)}</div>
    <p className="mt-0.5 mb-2.5 text-muted-foreground">{bestOf(match.format)}{match.match_date&&', '+formatMatchDate(match.match_date)}</p>
    <ul>
      <Step done={ready} title="Teams and veto" note={!veto?'Checking':ready?`All ${veto.all} maps are set`:`${veto.set} of ${veto.all} maps are set`}>
        <Button asChild variant="outline" size="sm"><Link to={'/admin/matches/'+match.id+'/edit'}>Edit</Link></Button></Step>
      <Step done={obs.ok} title="OBS overlay" note={obs.note}>
        <AddToObs id={match.id} size="sm"/>
        <Button variant="outline" size="sm" onClick={()=>copyOverlay(match.id)}>Copy link</Button></Step>
      <Step done={data.ok} title="CS2 data" note={data.note}>
        {health?.station?<Button asChild variant="outline" size="sm"><Link to="/admin/stations">Stations</Link></Button>:<><Button variant="outline" size="sm" onClick={()=>saveConfig(match)}>Download</Button>
        <InstallConfig size="sm" install={live=>gsiApi.install(match.id,live)}/><StartCs2 size="sm"/></>}</Step>
    </ul>
    <Button asChild className="mt-2.5"><Link to={'/director/console/'+match.id}>Open this match</Link></Button>
    {!!after.length&&<><h3 className="mt-auto pt-4 pb-1.5 font-bold">After that</h3>
      <ul>{after.map(m=><li key={m.id} className="flex min-h-10 flex-wrap items-center justify-between gap-x-2.5 border-t py-1.5">
        <Link to={'/director/console/'+m.id} className="flex min-w-0 items-center gap-2 font-semibold hover:text-accent-foreground"><TeamLogo url={m.team1_logo_url}/><TeamLogo url={m.team2_logo_url}/>{matchName(m)}</Link>
        <span className="whitespace-nowrap text-muted-foreground">{m.match_date&&formatMatchDate(m.match_date)}</span></li>)}</ul></>}
  </section>;
}
