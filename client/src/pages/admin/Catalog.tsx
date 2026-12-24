import {useEffect,useState} from 'react';
import {isAxiosError} from 'axios';
import {Field,FormPage,FormSection} from '@/components/admin/form';
import {NothingFound,Pager,SearchBar,SortHead} from '@/components/admin/data-table';
import {ConfirmDialog,EmptyRow,PageHeader,RowActions} from '@/components/admin/page';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from '@/components/ui/table';
import {useToast} from '@/contexts/ToastContext';
import {useSearch,useTable} from '@/hooks/useTable';
import {clashText,merge,pick,saveOver} from '@/lib/merge';
import {hudName} from '@/lib/hud';
import {retry} from '@/lib/retry';
import api,{liveQuestion} from '@/services/api';

const sections = {
  tournaments:{title:'Events',kind:'event',hint:'Sets the rules and the HUD for its matches.',columns:['Rules','HUD'],empty:'No events yet. Matches can also run without one.'},
  rulesets:{title:'Rulesets',kind:'ruleset',hint:'Shared by every event that uses it.',columns:['Regulation rounds','Overtime rounds per side'],empty:'No rulesets yet.'},
};
type Section = keyof typeof sections;
type Row = {id:number;name:string;display_name?:string;hud_id?:number;ruleset_id?:number;slug?:string;
  component?:string;hud_name?:string;ruleset_name?:string;max_regulation_rounds?:number;overtime_rounds_per_side?:number;
  sponsors?:string|null;matches?:number;match_names?:string|null;events?:string|null};
type Data = Record<Section|'huds',Row[]>;
function message(error:unknown) {
  return isAxiosError(error) && error.response?.data?.error || 'Request failed. Check your connection and admin key.';
}

/** Why a row cannot be deleted. */
const used = (row:Row) => row.matches ? `Matches of this event: ${row.match_names}${row.matches>3?` and ${row.matches-3} more`:''}. Give them another event first.`
  : row.events ? `Events with this ruleset: ${row.events}. Give them another ruleset first.` : undefined;

export default function Catalog({section}:{section:Section}) {
  const {showToast} = useToast();
  const [data,setData] = useState<Data>();
  const [draft,setDraft] = useState<Row>();
  const [start,setStart] = useState<Row>();
  const [busy,setBusy] = useState(false);
  const [question,ask] = useState<string>();
  const [revision,refresh] = useState(0);
  const {title,kind,hint,columns,empty} = sections[section];
  // Loaded again every few seconds, so the list and the choices in the form show what others did.
  useEffect(()=>{
    let next:ReturnType<typeof setTimeout>|undefined;
    const stop=retry(()=>Promise.all(['tournaments','rulesets','huds'].map(async k=>[k,(await api.get('/'+k)).data])),
      entries=>{setData(Object.fromEntries(entries) as Data);next=setTimeout(()=>refresh(n=>n+1),5000);},e=>showToast(message(e),'error'));
    return ()=>{stop();clearTimeout(next);};
  },[revision,showToast]);
  const rows = data?.[section];
  const cells = (row:Row)=>section==='tournaments'?[row.ruleset_name,row.hud_name]:
    [row.max_regulation_rounds,row.overtime_rounds_per_side];
  const search = useSearch(rows,row=>section==='tournaments'?[row.name,...cells(row)]:[row.name]);
  const table = useTable(search.found,{name:row=>row.name,first:row=>cells(row)[0],second:row=>cells(row)[1]},{initial:{by:'name',up:true},filter:search.query});
  function open(row?:Row) {setDraft(row);setStart(row);}
  async function send(request:()=>Promise<unknown>,done:string,failed?:()=>string|undefined) {
    setBusy(true);
    try {await request();showToast(done,'success');open();}
    catch(e) {
      const live=liveQuestion(e);
      if(live)ask(live);
      else showToast(failed?.()??message(e),'error');
    }
    finally {setBusy(false);refresh(n=>n+1);}
  }
  /** `live` says that the operator agreed to change a live match. */
  async function save(live=false) {
    if (!draft || !start) return;
    if (!draft.id) return send(()=>api.post('/'+section,draft),label+' saved');
    const url='/'+section+'/'+draft.id,keys=['name',...section==='tournaments'?['ruleset_id','hud_id']:['max_regulation_rounds','overtime_rounds_per_side']];
    let clash=false;
    await send(async()=>{
      const result=await saveOver(draft,{form:start,raw:start},(value,raw)=>api.put(url,{...value,live,was:pick(raw,keys)}),
        async()=>{const row=(await api.get<Row>(url)).data;return {form:row,raw:row};},merge);
      if('clash' in result){clash=true;setDraft(result.clash);setStart(result.from.form);throw Error();}
    },label+' saved',()=>clash?clashText(kind):undefined);
  }
  const label = kind.charAt(0).toUpperCase()+kind.slice(1);

  if (draft && data) {
    const edit = (patch:Partial<Row>)=>setDraft({...draft,...patch});
    const select = (id:string,name:string,key:'ruleset_id'|'hud_id',options:Row[])=>{
      const known=options.some(o=>o.id===draft[key]);
      return <Field id={id} label={name} hint={draft[key]&&!known?`The chosen ${name==='HUD'?name:name.toLowerCase()} was deleted. Choose another one.`:undefined}>
      <NativeSelect required value={known ? draft[key] : ''} onChange={e=>edit({[key]:Number(e.target.value)||undefined})}>
        <option value="">Choose</option>{options.map(o=><option key={o.id} value={o.id}>{hudName(o,options)}</option>)}</NativeSelect></Field>;};
    return <FormPage title={draft.id?'Edit '+(start?.name||kind):'New '+kind} onBack={()=>open()} saving={busy} dirty={JSON.stringify(draft)!==JSON.stringify(start)}
      save={(draft.id?'Save ':'Create ')+kind} onSave={()=>save()}
      gone={!!draft.id && !rows?.some(r=>r.id===draft.id) && `This ${kind} was deleted. Nothing here can be saved any more.`}>
      <FormSection title={label} hint={hint}>
        <Field id="name" label="Name"><Input autoFocus required value={draft.name} onChange={e=>edit({name:e.target.value})}/></Field>
      </FormSection>
      {section==='tournaments' && <FormSection title="Rules">
        {select('ruleset','Ruleset','ruleset_id',data.rulesets)}</FormSection>}
      {section==='tournaments' && <FormSection title="Design" hint="The OBS link stays the same.">
        {select('hud','HUD','hud_id',data.huds)}</FormSection>}
      {section==='rulesets' && <FormSection title="Rounds" hint="24 rounds mean first to 13.">
        <Field id="regulation" label="Regulation rounds"><Input type="number" min={2} max={100} step={2} data-error="Use an even number from 2 to 100." required value={draft.max_regulation_rounds ?? ''} onChange={e=>edit({max_regulation_rounds:e.target.valueAsNumber || undefined})}/></Field>
        <Field id="overtime" label="Overtime rounds per side"><Input type="number" min={1} max={30} data-error="Use a whole number from 1 to 30." required value={draft.overtime_rounds_per_side ?? ''} onChange={e=>edit({overtime_rounds_per_side:e.target.valueAsNumber || undefined})}/></Field></FormSection>}
      <ConfirmDialog open={!!question} onOpenChange={on=>{if(!on)ask(undefined);}} title="Change a live match?" action="Save anyway" onConfirm={()=>save(true)}>{question}</ConfirmDialog>
    </FormPage>;
  }

  const create = <Button disabled={!data} onClick={()=>open({id:0,name:'',max_regulation_rounds:24,overtime_rounds_per_side:3,
      hud_id:data?.huds.find(h=>h.slug==='pivotal-one')?.id,ruleset_id:data?.rulesets[0]?.id})}>New {kind}</Button>;
  return <>
    <PageHeader title={title}>{create}</PageHeader>
    <Table band className="min-w-[620px]" toolbar={<SearchBar search={search} kind={kind} label={'Search '+title.toLowerCase()} placeholder={section==='tournaments'?'Search name, rules or HUD':'Search name'}/>}>
      <TableHeader><TableRow><SortHead table={table} by="name">Name</SortHead>{columns.map((c,i)=><SortHead key={c} table={table} by={i?'second':'first'}>{c}</SortHead>)}<TableHead className="w-32 text-right">Actions</TableHead></TableRow></TableHeader>
      <TableBody>
        {search.active && !search.found.length && <NothingFound columns={columns.length+2} kind={kind} onClear={()=>search.setQuery('')}/>}
        {!search.active && !rows?.length && <EmptyRow columns={columns.length+2}>{rows?empty:'Loading'}</EmptyRow>}
        {table.rows.map(row=><TableRow key={row.id}><TableCell className="font-semibold">{row.name}</TableCell>
          {cells(row).map((c,i)=><TableCell key={i} className="whitespace-normal">{c}</TableCell>)}
          <TableCell><RowActions kind={kind} name={row.name} onEdit={()=>open(row)} used={used(row)}
            warning={(row.sponsors?`These sponsors lose the event: ${row.sponsors}. `:'')+'This cannot be undone.'}
            onDelete={()=>send(()=>api.delete('/'+section+'/'+row.id,{data:{was:{name:row.name,sponsors:row.sponsors}}}),label+' deleted')}/></TableCell></TableRow>)}
      </TableBody>
    </Table>
    <Pager table={table}/>
  </>;
}
