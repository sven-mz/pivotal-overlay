import {useEffect,useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import {MatchHeader} from '@/components/admin/match-header';
import {Pager,SortHead} from '@/components/admin/data-table';
import {Band,EmptyBand} from '@/components/admin/page';
import {Button} from '@/components/ui/button';
import {NativeSelect} from '@/components/ui/native-select';
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from '@/components/ui/table';
import {useTable} from '@/hooks/useTable';
import {cell,download} from '@/lib/csv';
import {clock} from '@/lib/board';
import {highlights,type HighlightRound} from '@/lib/highlights';
import {useDeleted} from '@/hooks/useDeleted';
import {useGameState} from '@/hooks/useGameState';
import {dataStatus,useHealth} from '@/director/useHealth';
import {useRadarPalette} from '@/hooks/useRadarPalette';
import type {Match,MatchMap} from '@/types/catalog';
import {hudColors,mapName} from '@/lib/match';
import {isOutage,retry} from '@/lib/retry';
import api from '@/services/api';
import RoundReplay from './RoundReplay';

type Player={steam:string;name:string;team:number;side:string;frags?:number;hs?:number;damage?:number;utility?:number;alive:boolean;traded:boolean;opening:boolean;clutch:number;assists?:number;mvps?:number;equipment?:number;cash?:number;kills?:number;deaths?:number};
type Round={map:string;n:number;winner:number|null;ct:number;players:Player[];score:number[];complete:boolean;observed:boolean;planted:boolean;ending?:string;replay?:boolean}&Pick<HighlightRound,'began'|'over'|'kills'>;
function stats(rounds:Round[]){
  const ids=new Set(rounds.flatMap(r=>r.players.map(p=>p.steam)));
  return Array.from(ids,id=>{
    const rows=rounds.flatMap(r=>r.players.filter(p=>p.steam===id).map(p=>({p,r})));
    const last=rows[rows.length-1].p;
    const valid=rows.filter(({r})=>r.complete&&r.observed);
    const damage=valid.filter(({p})=>Number.isFinite(p.damage));
    const total=damage.reduce((sum,{p})=>sum+p.damage!,0);
    const kills=valid.reduce((sum,{p})=>sum+(p.frags||0),0);
    const hs=valid.reduce((sum,{p})=>sum+(p.hs||0),0);
    const kast=valid.filter(({p,r})=>{
      const prior=rounds.find(v=>v.n===r.n-1)?.players.find(v=>v.steam===id);
      return p.alive||p.traded||p.frags||(p.assists||0)>(prior?.assists??(r.n===1?0:Infinity));
    }).length;
    const clutches=valid.filter(({p})=>p.clutch);
    return {Player:last.name,Team:last.team,K:last.kills,A:last.assists,D:last.deaths,MVP:last.mvps,
      Sample:valid.length,ADR:damage.length?Math.round(total/damage.length):null,
      'KAST %':valid.length?Math.round(kast*100/valid.length):null,'HS %':kills?Math.round(hs*100/kills):null,
      Openings:valid.length?valid.filter(v=>v.p.opening).length:null,
      '2K+':valid.length?valid.filter(v=>(v.p.frags||0)>1).length:null,
      Traded:valid.length?valid.filter(v=>v.p.traded).length:null,
      Clutches:valid.length?clutches.filter(v=>v.p.team===v.r.winner).length+'/'+clutches.length:null,
      Utility:valid.some(v=>v.p.utility!=null)?valid.reduce((n,v)=>n+(v.p.utility||0),0):null};
  }).sort((a,b)=>(b.K||0)-(a.K||0));
}
type Stat=ReturnType<typeof stats>[number];
/** The rounds of a demo count from the start of the recording, so there is no time of day. */
const dated=(at:number)=>at>1e11;
const time=(at?:number)=>at?!dated(at)?clock(Math.floor(at/1000)):new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):undefined;
const value=(k:keyof Stat)=>(row:Stat)=>k==='Clutches'&&row.Clutches?+row.Clutches.split('/')[0]:row[k];
export default function History(){
  const {id=''}=useParams();
  const {gameState:game,revision}=useGameState(id);
  const health=useHealth(id)?.health;
  const [match,setMatch]=useState<Match>();
  const [missing,lose]=useState(false);
  const gone=useDeleted(id)||missing,phase=game?.map?.phase,playing=game?.map?.name;
  const [map,choose]=useState('');
  const [recorded,set]=useState<Round[]>();
  const [error,warn]=useState('');
  const [pool,setPool]=useState<MatchMap[]>();
  const palette=useRadarPalette();
  /** The round whose replay is open, one at a time. */
  const [watched,watch]=useState('');
  useEffect(()=>retry(()=>api.get<Match>('/matches/'+id),r=>setMatch(r.data),e=>lose(!isOutage(e))),[id,revision,phase,playing]);
  useEffect(()=>retry(()=>api.get<MatchMap[]>('/matches/'+id+'/maps'),r=>setPool(r.data)),[id,revision,phase,playing]);
  useEffect(()=>{
    let active=true;
    function load(){api.get<Round[]>('/history/'+id).then(r=>{if(active){set(r.data);warn('');}}).catch(()=>{if(active)warn('History unavailable. Trying again.');});}
    load();const t=setInterval(load,10000);
    return ()=>{active=false;clearInterval(t);};
  },[id]);
  const data=recorded??[];
  const maps=[...new Set(data.map(r=>r.map))];
  const rounds=data.filter(r=>r.map===(map||maps[0]));
  const rows=stats(rounds);
  const heads=Object.keys(rows[0]??{}) as (keyof Stat)[];
  const table=useTable(rows,Object.fromEntries(heads.map(k=>[k,value(k)])) as Record<keyof Stat,ReturnType<typeof value>>,{initial:{by:'K',up:false},filter:map});
  if(!match||gone)return <p className="text-muted-foreground">{gone?<>This match no longer exists. <Link className="underline" to="/admin/matches">Go to matches</Link></>:'Loading match'}</p>;
  const names=[match.team1_name,match.team2_name];
  const best=highlights(rounds);
  // The list for whoever cuts the clips covers the whole series.
  const clips=()=>[['Map','Round','Player','Team','Moment','From','To','Date','Seconds into the round'],
    ...highlights(data).map(h=>[mapName(h.map),h.n,h.name,names[h.team-1],h.what,time(h.from),time(h.to),h.from&&dated(h.from)?new Date(h.from).toLocaleDateString('sv'):undefined,h.into])];
  return <>
    <MatchHeader match={match} game={game} fresh={dataStatus(health,game).ok} revision={revision}/>
    <Band className="flex flex-wrap items-center gap-2.5 !py-3">
      {!!maps.length&&<NativeSelect aria-label="Map" className="mr-auto w-44" value={map||maps[0]} onChange={e=>choose(e.target.value)}>{maps.map(m=><option key={m} value={m}>{mapName(m)}</option>)}</NativeSelect>}
      <Button variant="outline" disabled={!data.length} onClick={()=>download(id+'.json',JSON.stringify({match,rounds:data},null,2),'application/json')}>Series as JSON</Button>
      <Button variant="outline" disabled={!rows.length} onClick={()=>download(id+'.csv',[Object.keys(rows[0]),...rows.map(r=>Object.values(r))].map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv')}>Map as CSV</Button>
    </Band>
    {error&&<p role="alert" className="text-warning">{error}</p>}
    {!data.length&&!error&&<EmptyBand>{recorded?'No rounds recorded for this match.':'Loading rounds'}</EmptyBand>}
    {!!rounds.length&&<>
      <div className="grid gap-x-14 gap-y-6 md:grid-cols-2">{names.map((name,i)=>{
        const wins=rounds.filter(r=>r.winner===i+1);
        let streak=0,best=0;
        rounds.forEach(r=>{streak=r.winner===i+1?streak+1:0;best=Math.max(best,streak);});
        const split=(ct:boolean)=>{const set=rounds.filter(r=>r.winner && (r.ct===i+1)===ct);return set.filter(r=>r.winner===i+1).length+' of '+set.length;};
        const facts=[['Won as CT',split(true)],['Won as T',split(false)],['Best streak',best],['Pistol rounds',wins.filter(r=>r.n===1||r.n===(match.max_regulation_rounds||24)/2+1).length],['Retakes',wins.filter(r=>r.planted&&r.ct===i+1).length]];
        return <section key={i}><h2 className="text-lg font-semibold">{name}, {wins.length} rounds won</h2>
          <dl className="mt-1.5 flex flex-wrap gap-x-6 gap-y-1">{facts.map(([k,v])=><div key={k}><dt className="text-[13px] text-muted-foreground">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>
        </section>;
      })}</div>
      {!!rows.length&&<><Band aria-label="Players"><h2 className="font-semibold">Players</h2>
        <Table className="tabular-nums"><TableHeader><TableRow>{heads.map((k,i)=><SortHead key={k} table={table} by={k} right={!!i}>{k}</SortHead>)}</TableRow></TableHeader>
          <TableBody>{table.rows.map((row,i)=><TableRow key={i}>{Object.entries(row).map(([k,v],n)=><TableCell key={k} className={n?'text-right':'font-semibold'}>{v??'–'}</TableCell>)}</TableRow>)}</TableBody></Table>
        <p className="mt-3 max-w-[90ch] text-[13px] text-muted-foreground">Kills, assists, deaths and MVPs are the latest map totals. Everything else is estimated from rounds with complete game data. Trades use five seconds.</p></Band><Pager table={table}/></>}
      {!!best.length&&<Band aria-label="Highlights"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Highlights</h2>
          <Button variant="outline" size="sm" onClick={()=>download(id+'-highlights.csv',clips().map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv')}>Highlights of the series as CSV</Button></div>
        <Table className="tabular-nums"><TableHeader><TableRow>{['Round','Player','Team','Moment','From','To','Into the round'].map(c=><TableHead key={c}>{c}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{best.map(h=><TableRow key={h.n+h.name}><TableCell>{h.n}</TableCell><TableCell className="font-semibold">{h.name}</TableCell><TableCell>{names[h.team-1]}</TableCell><TableCell>{h.what}</TableCell>
            <TableCell>{time(h.from)??'–'}</TableCell><TableCell>{time(h.to)??'–'}</TableCell><TableCell>{h.into!==undefined?clock(h.into):'–'}</TableCell></TableRow>)}</TableBody></Table>
        <p className="mt-3 max-w-[90ch] text-[13px] text-muted-foreground">Aces, rounds won alone against two or more, and three or four kills. The times are those of this computer, to find the moments in a video, or in a demo the place in the recording. Rounds recorded before the times were saved have none.</p></Band>}
      <section><h2 className="pb-2 font-semibold">Rounds</h2>
        <div>{rounds.map(r=><details key={r.n} className="border-t"><summary className="flex min-h-10 flex-wrap items-center gap-x-4">
          <span className="w-20 font-semibold">Round {r.n}</span><span className="w-16 font-display text-lg font-extrabold">{r.score.join(' : ')}</span><span>{r.winner?names[r.winner-1]:'Unknown winner'}</span>
          <span className="text-muted-foreground">{[r.ending,!r.complete&&'incomplete'].filter(Boolean).join(', ')}</span></summary>
          {r.replay&&<Button variant="outline" size="sm" className="mb-3" onClick={()=>watch(watched===r.map+'/'+r.n?'':r.map+'/'+r.n)}>{watched===r.map+'/'+r.n?'Close the replay':'Watch the replay'}</Button>}
          {watched===r.map+'/'+r.n&&<RoundReplay match={id} name={r.map} n={r.n} palette={palette} loading={!pool} map={pool?.find(m=>m.map_name===r.map)} sides={hudColors(match.hud_settings)}/>}
          <div className="overflow-x-auto pb-3"><table className="w-full min-w-[560px] text-left"><thead className="text-[13px] text-muted-foreground"><tr>{['Player','Side','Kills','Damage','Cash','Equipment','Clutch'].map(c=><th key={c} scope="col" className="py-1 pr-3 font-medium">{c}</th>)}</tr></thead>
            <tbody>{r.players.map(p=><tr key={p.steam}><td className="py-1 pr-3 font-semibold">{p.name}</td><td>{p.side}</td><td>{p.frags??'–'}</td><td>{p.damage??'–'}</td><td>{p.cash!=null?'$'+p.cash:'–'}</td><td>{p.equipment!=null?'$'+p.equipment:'–'}</td><td>{p.clutch?'1v'+p.clutch:''}</td></tr>)}</tbody></table></div>
        </details>)}</div></section>
    </>}
  </>;
}
