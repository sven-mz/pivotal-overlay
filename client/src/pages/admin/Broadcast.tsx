import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {imageUrl} from '@/config';
import {retry} from '@/lib/retry';
import {clashText,merge,mergeLists,pick,saveOver} from '@/lib/merge';
import {useUnsaved} from '@/lib/unsaved';
import api,{apiError,liveQuestion,sponsorsApi,tournamentsApi} from '@/services/api';
import {Field,FormPage,FormSection,ImageField} from '@/components/admin/form';
import {Pager,SortHead} from '@/components/admin/data-table';
import {Band,ConfirmDialog,EmptyBand,EmptyRow,PageHeader,RowActions} from '@/components/admin/page';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from '@/components/ui/table';
import {useToast} from '@/contexts/ToastContext';
import {useRows} from '@/hooks/useEntity';
import {useTable} from '@/hooks/useTable';
import {offered} from '@/director/program';
import {isMain,ROOM,sponsorScene,type Sponsor} from '@/director/sponsors';
import type {Player} from '@/types/catalog';
import Camera,{type Calibration,type Profile} from '../overlay/Camera';

/** The other scenes follow one of these. */
const choices=offered.filter(([k])=>!sponsorScene[k]);
const fresh: Sponsor={id:0,name:'',logo:'',group_name:'Partner',seconds:10,placement:'top',screens:JSON.stringify(choices.map(([k])=>k)),tournaments:'[]'};
const places={top:'Top (Pivotal One: above the kill feed)',bottom:'On the player card',left:'Left edge (Pivotal One: under the radar)',right:'Right edge (Pivotal One: above the kill feed)'};
/** Everything the form can change. */
const fields=['name','logo','group_name','seconds','placement','screens','tournaments','color'];
/** Why a sponsor never shows, if so. */
const unseen=(s:Sponsor)=>s.tournaments==='[]'?'Choose an event.':s.screens==='[]'?'Choose a scene.':'';
function toggle<T>(values:T[],v:T){return values.includes(v)?values.filter(i=>i!==v):[...values,v];}
/** For comparing. The order of events and scenes means nothing. */
const plain=(s?:Sponsor)=>s&&JSON.stringify(pick({...s,screens:JSON.parse(s.screens).sort(),tournaments:JSON.parse(s.tournaments).sort()},fields));
const grid='grid w-full grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-3 gap-y-2';

export function Sponsors(){
  const {showToast}=useToast();
  const {rows,remove,reload}=useRows<Sponsor>(sponsorsApi,'sponsor');
  const events=useRows<{name:string;id:number}>(tournamentsApi,'event').rows;
  const [draft,set]=useState<Sponsor>();
  const [start,begin]=useState<Sponsor>();
  const [busy,lock]=useState(false);
  /** Set when saving would take the logo off a live match. */
  const [question,ask]=useState<string>();
  const table=useTable(rows??[],{name:r=>r.name,shown:r=>r.impressions||0,airtime:r=>r.airtime||0});
  function open(row?:Sponsor){set(row);begin(row);}
  async function save(live=false){
    if(!draft||!start)return;
    if(!draft.logo)return showToast('Add a logo first.','error');
    const post=(value:Sponsor,was?:object)=>sponsorsApi.save({...value,screens:JSON.parse(value.screens),tournaments:JSON.parse(value.tournaments),live,was});
    lock(true);
    try{
      let saved=draft;
      if(!draft.id)await post(draft);
      else{
        const result=await saveOver(draft,{form:start,raw:start},async(value,raw)=>{await post(value,pick(raw,fields));return value;},async()=>{
          const row=(await sponsorsApi.getAll()).data.find((s:Sponsor)=>s.id===draft.id)??start;
          return {form:row,raw:row};
        },(mine,from,theirs)=>mergeLists(mine,from,theirs,['screens','tournaments']));
        if('clash' in result){set(result.clash);begin(result.from.form);return showToast(clashText('sponsor'),'error');}
        saved=result.done;
      }
      showToast(unseen(saved)?'Sponsor saved, but it does not show yet. '+unseen(saved):'Sponsor saved','success');
      open();
      reload();
    }catch(error){
      const text=liveQuestion(error);
      if(text)ask(text);
      else showToast(apiError(error,'Could not save the sponsor.'),'error');
    }finally{lock(false);}
  }
  if(draft){
    const edit=(patch:Partial<Sponsor>)=>set({...draft,...patch});
    const screens:string[]=JSON.parse(draft.screens),tournaments:number[]=JSON.parse(draft.tournaments);
    const lost=events?tournaments.filter(id=>!events.some(t=>t.id===id)):[];
    return <FormPage title={draft.id?'Edit '+(start?.name||'sponsor'):'New sponsor'} onBack={()=>open()} dirty={plain(draft)!==plain(start)} saving={busy} loading={!events}
      gone={!!draft.id&&!!rows&&!rows.some(r=>r.id===draft.id)&&'This sponsor was deleted. Nothing here can be saved any more.'} save={draft.id?'Save sponsor':'Create sponsor'}
      onSave={()=>save()}>
      <FormSection title="Sponsor" hint="The main sponsor comes first and stays on screen when the partners take turns.">
        <Field id="name" label="Name"><Input required value={draft.name} onChange={e=>edit({name:e.target.value})}/></Field>
        <Field id="group" label="Role"><NativeSelect value={isMain(draft)?'Main':'Partner'} onChange={e=>edit({group_name:e.target.value})}><option value="Main">Main sponsor</option><option value="Partner">Partner</option></NativeSelect></Field>
      </FormSection>
      <FormSection title="Logo" hint="The logo in its own colors stands on the brand color, unless the HUD shows sponsor logos in white or black. Without a brand color it stands on the dark panel.">
        <ImageField label="Logo" contain wide dark={!draft.color} url={draft.logo} onChange={logo=>edit({logo})}/>
        <Field id="color" label="Brand color"><div className="flex gap-2">
          <Input id="color" type="color" className="w-20 p-1" value={draft.color||'#101114'} onChange={e=>edit({color:e.target.value})}/>
          {draft.color?<Button type="button" variant="outline" onClick={()=>edit({color:null})}>No brand color</Button>:<span className="self-center text-muted-foreground">None, the dark panel</span>}
        </div></Field></FormSection>
      <FormSection title="Display" hint={`Pivotal One shows one logo at a time above the kill feed. Full-screen scenes show ${ROOM.plates} at a time, the main sponsor always. Elsewhere logos stay on screen together. They only take turns when more than ${ROOM.hud} share a place in the HUD or more than ${ROOM.full} the sponsor scene.`}>
        <Field id="seconds" label="Seconds per turn"><Input type="number" min={2} max={3600} data-error="Use a whole number from 2 to 3600." required value={draft.seconds||''} onChange={e=>edit({seconds:+e.target.value})}/></Field>
        <Field id="placement" label="Place in the HUD"><NativeSelect value={draft.placement} onChange={e=>edit({placement:e.target.value})}>
          {Object.entries(places).map(([k,name])=><option key={k} value={k}>{name}</option>)}</NativeSelect></Field>
      </FormSection>
      <FormSection title="Events" hint="Only matches of these events show the sponsor."><div className={grid}>
        {events&&!events.length&&!lost.length&&<p className="col-span-full text-muted-foreground">Create an event first, then choose it here.</p>}
        {[...events??[],...lost.map(id=>({id,name:'Deleted event'}))].map(t=><label className="flex items-center gap-2" key={t.id}><input className="size-4" type="checkbox" checked={tournaments.includes(t.id)} onChange={()=>edit({tournaments:JSON.stringify(toggle(tournaments,t.id))})}/>{t.name}</label>)}
        {!!lost.length&&<p className="col-span-full text-warning">A chosen event was deleted. Untick it before you save.</p>}
        {!!events?.length&&!tournaments.length&&<p className="col-span-full text-warning">Without an event the sponsor does not show.</p>}</div></FormSection>
      <FormSection title="Scenes" hint="Round cards, the scoreboard and the player card follow Game HUD. Starting soon and Thanks for watching go together."><div className={grid}>{choices.map(([k,name])=>
        <label className="flex items-center gap-2" key={k}><input className="size-4" type="checkbox" checked={screens.includes(k)} onChange={()=>edit({screens:JSON.stringify(toggle(screens,k))})}/>{name}</label>)}
        {!screens.length&&<p className="col-span-full text-warning">Without a scene the sponsor does not show.</p>}</div></FormSection>
      <ConfirmDialog open={!!question} onOpenChange={on=>{if(!on)ask(undefined);}} title="Change a live match?" action="Save anyway" onConfirm={()=>save(true)}>{question}</ConfirmDialog>
    </FormPage>;
  }
  return <>
    <PageHeader title="Sponsors"><Button onClick={()=>open(fresh)}>New sponsor</Button></PageHeader>
    <Table band className="min-w-[680px]">
      <TableHeader><TableRow><SortHead table={table} by="name">Sponsor</SortHead><TableHead>Role</TableHead><TableHead>Per turn</TableHead>
        <SortHead table={table} by="shown">Shown</SortHead><SortHead table={table} by="airtime">Time on screen</SortHead><TableHead className="w-32 text-right">Actions</TableHead></TableRow></TableHeader>
      <TableBody>
        {!rows?.length&&<EmptyRow columns={6}>{rows?'No sponsors yet. Add one to show its logo on the HUD.':'Loading sponsors'}</EmptyRow>}
        {table.rows.map(r=><TableRow key={r.id}>
          <TableCell><div className="flex items-center gap-2.5 font-semibold"><img className="h-7 w-20 rounded-sm bg-[#101114] object-contain p-0.5" style={{background:r.color||undefined}} src={imageUrl(r.logo)} alt=""/><span>{r.name}{unseen(r)&&<span className="block text-[13px] leading-[17px] font-normal text-warning">Not shown. {unseen(r)}</span>}</span></div></TableCell>
          <TableCell>{isMain(r)?'Main sponsor':'Partner'}</TableCell><TableCell>{r.seconds} s</TableCell><TableCell>{r.impressions||0} times</TableCell><TableCell>{r.airtime||0} s</TableCell>
          <TableCell><RowActions kind="sponsor" name={r.name} onEdit={()=>open(r)} warning={(r.live?`This sponsor is set up for a live match: ${r.live}. Its logo no longer shows there. `:'')+'Its airtime report is deleted too. This cannot be undone.'}
            onDelete={()=>remove(r.id,{name:r.name,group_name:r.group_name,live:r.live})}/></TableCell>
        </TableRow>)}
      </TableBody>
    </Table>
    <Pager table={table}/>
    <p className="max-w-[80ch] text-[13px] text-muted-foreground">Estimated by the overlays that were open. Rehearsals are left out. This does not measure viewers.</p>
  </>;
}

const ranges={zoom:['Zoom',1,4,0.05],x:['Left or right',-100,100,1],y:['Up or down',-100,100,1],delay:['Show after (ms)',0,10000,100]} as const;
const neutral=(player:Profile):Calibration=>({player_id:player.id,x:0,y:0,zoom:1,mirror:0,delay:0});
/** For comparing. */
const look=(c:Calibration)=>JSON.stringify([c.zoom,c.x,c.y,!!c.mirror,c.delay]);
/** A player with a camera. `gone` says why the card cannot be saved any more. */
type Filmed=Player&{gone?:string};
/** Why the HUD never shows the camera, if so. */
const hidden=(p:Player)=>p.is_coach?'The HUD does not show this camera, because the player is a coach.':!p.steam_id?'The HUD does not show this camera, because the player has no Steam ID.':'';
function CalibrationCard({player,onSaved}:{player:Filmed;onSaved:(next:Calibration)=>void}){
  const {showToast}=useToast();
  const current=player.calibration||neutral(player);
  const [c,set]=useState(current);
  const [saved,keep]=useState(current);
  /** The server state that this card knows. */
  const [seen,see]=useState(look(current));
  const [busy,lock]=useState(false);
  const dirty=look(c)!==look(saved);
  // Others may have saved this camera. What is being edited stays, and saving joins both.
  if(!dirty&&!busy&&look(current)!==seen){see(look(current));set(current);keep(current);}
  useUnsaved(dirty&&!player.gone);
  const [trial,remount]=useState(0);
  async function save(){
    lock(true);
    try{
      const result=await saveOver(c,{form:saved,raw:saved},async(value,was)=>{await api.put('/calibration/'+player.id,{...value,was});return value;},async()=>{
        const now=(await api.get<Calibration[]>('/calibration')).data.find(row=>row.player_id===player.id)??neutral(player);
        return {form:now,raw:now};
      },merge);
      const next='clash' in result?result.clash:result.done,now='clash' in result?result.from.form:next;
      keep(now);
      see(look(now));
      onSaved(now);
      // A slider may have moved while this was saving.
      set(edited=>merge(edited,c,next).value);
      if('clash' in result)showToast(player.nickname+': '+clashText('camera'),'error');else showToast('Camera of '+player.nickname+' saved','success');
    }catch(error){showToast(player.nickname+': '+apiError(error,'Could not save the camera.'),'error');}
    finally{lock(false);}
  }
  const note=player.gone||hidden(player);
  return <section aria-label={player.nickname} className="grid content-start gap-2.5">
    <div className="flex items-center justify-between"><h2 className="font-semibold">{player.nickname}</h2>{player.gone!==DELETED&&<Button asChild variant="outline" size="sm"><Link to={'/admin/players/'+player.id+'/edit'}>Change source</Link></Button>}</div>
    {note?<p className="text-warning">{note}</p>:player.live&&<p className="text-warning">In the live match {player.live}. What you save shows on the HUD at once.</p>}
    {!player.gone&&<><Camera key={trial+player.camera_url!} inline monitor name={player.nickname} url={player.camera_url!} profile={{...player,calibration:c}}/>
    {(Object.keys(ranges) as (keyof typeof ranges)[]).map(k=><label key={k} className="grid grid-cols-[110px_1fr_48px] items-center gap-3">
      {ranges[k][0]}<input type="range" min={ranges[k][1]} max={ranges[k][2]} step={ranges[k][3]} value={c[k]} onChange={e=>set({...c,[k]:+e.target.value})}/><output className="text-right">{c[k]}</output></label>)}
    <div className="flex items-center gap-2"><label className="mr-auto flex items-center gap-2"><input className="size-4" type="checkbox" checked={!!c.mirror} onChange={e=>set({...c,mirror:+e.target.checked})}/>Mirror</label>
      <span role="status" className="text-muted-foreground">{busy?'Saving':dirty?'Unsaved changes':''}</span>
      <Button variant="outline" onClick={()=>remount(n=>n+1)}>Test</Button>
      <Button disabled={busy||!dirty} onClick={save}>Save camera</Button></div></>}
  </section>;
}
const DELETED='This player was deleted.';
export function Cameras(){
  const [items,set]=useState<Filmed[]>();
  const [failed,fail]=useState(false);
  const [version,bump]=useState(0);
  // Changes by others show up on their own.
  useEffect(()=>{
    let next:ReturnType<typeof setTimeout>|undefined;
    const stop=retry(()=>Promise.all([api.get<Player[]>('/players'),api.get<Calibration[]>('/calibration')]),([p,c])=>{
      const all:Filmed[]=p.data.map(v=>({...v,calibration:c.data.find(row=>row.player_id===v.id)}));
      // Cards keep their place. One that is gone says so instead of vanishing during an edit.
      set(old=>[...(old??[]).map(o=>{
        const now=all.find(v=>v.id===o.id);
        return now?.camera_url?now:{...o,...now,gone:now?'This player no longer has a camera.':DELETED};
      }),...all.filter(v=>v.camera_url&&!old?.some(o=>o.id===v.id))]);
      fail(false);
      next=setTimeout(()=>bump(n=>n+1),5000);
    },()=>fail(true));
    return ()=>{stop();clearTimeout(next);};
  },[version]);
  function took(id:number,calibration:Calibration){
    set(old=>old?.map(p=>p.id===id?{...p,calibration}:p));
    // A list that was asked for before the save must not bring the old picture back.
    bump(n=>n+1);
  }
  const count=items?.filter(p=>!p.gone).length;
  return <><PageHeader title="Cameras" note={count?count+' set up':undefined}/>
    {failed?<p className="text-warning">Could not load the cameras. Trying again.</p>:!items?<p className="text-muted-foreground">Loading cameras</p>:!items.length&&
      <EmptyBand><p>No player has a camera yet. Add a camera address to a player, then adjust the picture here.</p><Button asChild variant="outline"><Link to="/admin/players">Go to players</Link></Button></EmptyBand>}
    {!!items?.length&&<Band className="grid grid-cols-[repeat(auto-fill,minmax(min(360px,100%),1fr))] gap-x-10 gap-y-10">{items.map(p=><CalibrationCard key={p.id} player={p} onSaved={next=>took(p.id,next)}/>)}</Band>}</>;
}
