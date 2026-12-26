import {useCallback,useEffect,useState} from 'react';
import {StartCs2} from '@/components/admin/app-buttons';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';
import {desktopApp} from '@/config';
import {isOutage} from '@/lib/retry';
import {useUnsaved} from '@/lib/unsaved';
import api,{apiError} from '@/services/api';
import type {Match} from '@/types/catalog';
import type {CS2GameState} from '@/types/gamestate';
import {fillKeys,placeKey} from './keys';

const help='text-[13px] leading-[17px] text-muted-foreground';
const empty=():string[]=>Array(10).fill('');
type Keys=Record<string,number>;
const seatsOf=(keys:Keys)=>{
  const seats=empty();
  for(const [steam,key] of Object.entries(keys))seats[(key||10)-1]=steam;
  return seats;
};
const keysOf=(seats:string[]):Keys=>Object.fromEntries(seats.flatMap((steam,i)=>steam?[[steam,(i+1)%10]]:[]));

/** Gives every player one number key for the whole match, whatever side they are on. */
export default function Slots({match,game,station,left,disabled,secret}:{/** CS2 did not release the last keys yet. */left:boolean;match:Match;/** The match is on a station, so its CS2 is not the one of this PC. */station:boolean;game:CS2GameState|null;disabled:boolean;secret:string}){
  /** The keys that CS2 has now. Others can change them too. */
  const [saved,keep]=useState<string[]>();
  /** What was chosen here but not applied, and what was saved when that began. */
  const [draft,plan]=useState<{seats:string[];from:string}>();
  const seats=draft?.seats??saved??empty(),active=!!saved?.some(Boolean);
  const dirty=!!draft&&draft.seats.join()!==saved?.join(),replaced=dirty&&draft.from!==saved?.join();
  useUnsaved(dirty);
  const seat=(next:string[])=>plan({seats:next,from:draft?.from??saved?.join()??''});
  const [port,listen]=useState(()=>Number(localStorage.getItem('director.netcon'))||2020);
  const [busy,wait]=useState(false);
  const [note,tell]=useState<{text:string;bad:boolean;keys?:string}>();
  const path='/director/'+match.id+'/slots';
  const look=useCallback(()=>api.get<Keys>(path).then(({data})=>keep(seatsOf(data)),()=>{}),[path]);
  useEffect(()=>{
    look();
    const timer=window.setInterval(look,3000);
    return ()=>window.clearInterval(timer);
  },[look]);
  const live=Object.entries(game?.allplayers||{}).filter(([,p])=>p.team==='CT'||p.team==='T');
  async function send(next:string[]){
    wait(true);tell(undefined);
    const release=!next.some(Boolean);
    localStorage.setItem('director.netcon',String(port));
    try{
      await api.put(path,{port,slots:keysOf(next),was:keysOf(saved??empty())},{headers:{Authorization:'Bearer '+secret}});
      keep(next);plan(undefined);
      tell({text:release?'CS2 uses its normal keys again.':'The keys were sent to CS2 and are on the HUD.',bad:false,keys:next.join()});
    }catch(error){
      tell({text:apiError(error,isOutage(error)?'The server did not answer.':'Could not change the keys.'),bad:true});
      look();
    }finally{wait(false);}
  }
  return <>
    <p className={help}>Players keep their key after a side change. {desktopApp?.startCs2?<>CS2 needs its console port for that. {station?'Press Start CS2 in the app on the station PC.':'Start CS2 here, or add'}{!station&&<> <code className="whitespace-nowrap">-netconport {port}</code> to its launch options in Steam.</>}</>:<>Start CS2 with <code className="whitespace-nowrap">-netconport {port}</code>, on the server PC or on a station PC that is paired with the app.</>}</p>
    <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">{[0,5,1,6,2,7,3,8,4,9].map(i=>
      <label key={i} className="flex min-w-0 items-center gap-2 font-semibold"><span className="w-3 shrink-0">{(i+1)%10}</span>
        <NativeSelect className="min-w-0 flex-1" value={seats[i]} disabled={disabled||busy||!saved} onChange={e=>seat(placeKey(seats,i,e.target.value))}>
          <option value="">Empty</option>
          {seats[i]&&!live.some(([id])=>id===seats[i])&&<option value={seats[i]}>Not in the game</option>}
          {live.map(([id,p])=><option key={id} value={id}>{p.name}</option>)}
        </NativeSelect></label>)}</div>
    <label className="flex items-center justify-between gap-3 font-semibold">Console port<Input className="w-24" type="number" min={1024} max={65535} value={port||''} onChange={e=>listen(+e.target.value)}/></label>
    <div className="flex flex-wrap gap-1.5">
      {!station&&<StartCs2 size="sm" port={port}/>}
      <Button variant="outline" size="sm" disabled={disabled||busy||!saved||!live.length} onClick={()=>seat(fillKeys(game))}>Fill from game</Button>
      <Button size="sm" disabled={disabled||busy||!saved||replaced||!seats.some(Boolean)} onClick={()=>send(seats)}>Apply</Button>
      <Button variant="outline" size="sm" disabled={disabled||busy||!active&&!left} onClick={()=>send(empty())}>Release</Button>
    </div>
    {/* Apart from Apply, so a click on that never replaces keys which arrived in the same moment. */}
    {replaced&&<div role="status" className="grid gap-1.5"><p className="text-warning">Somebody else changed the keys while you chose yours.</p>
      <div className="flex flex-wrap gap-1.5"><Button variant="outline" size="sm" onClick={()=>plan(undefined)}>Show their keys</Button>
        <Button variant="outline" size="sm" disabled={disabled||busy} onClick={()=>send(seats)}>Replace their keys</Button></div></div>}
    {/* A success only counts until the keys are changed again, here or by somebody else. */}
    {note&&(note.bad||note.keys===saved?.join())&&<p role="status" className={note.bad?'text-warning':'text-muted-foreground'}>{note.text}</p>}
    <p className={help}>{active?'Fixed keys are active. Release them after the match, because CS2 can remember them.':left?'CS2 did not release the last keys yet. Press Release again once it runs.':'Apply again when a player joins, leaves or changes their name.'}</p>
  </>;
}
