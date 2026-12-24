import {useState,type FormEvent} from 'react';
import {Field,FormSection,ImageField} from '@/components/admin/form';
import {FormUploads} from '@/components/admin/form-context';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';
import type {Hud,PanelConfig,PanelInput} from '@/huds/state';
import {useHudPart} from '@/hooks/useHudPart';
import api from '@/services/api';

type Flat=Record<string,PanelConfig[string][string]>;
const read=(hud:Hud):Flat=>Object.fromEntries(Object.entries(hud.config).flatMap(([group,values])=>Object.entries(values).map(([name,v])=>[group+'\n'+name,v])));
function nest(flat:Flat){
  const config:PanelConfig={};
  for(const [key,v] of Object.entries(flat)){const [group,name]=key.split('\n');(config[group]??={})[name]=v;}
  return config;
}

/** The form a template describes in its panel.json. */
export default function HudSettings({hud,onSaved}:{hud:Hud;onSaved:(hud:Hud)=>void}){
  const {value:all,set:change,save,dirty,busy,locked}=useHudPart({hud,onSaved,read,label:'HUD settings',
    send:(value,was)=>api.put<Hud>('/huds/'+hud.id+'/config',{...nest(value),$was:nest(was)})});
  const [uploads,setUploads]=useState(0);
  const [count]=useState(()=>(n:number)=>setUploads(old=>old+n));
  function control(group:string,input:PanelInput){
    const id=hud.component+'-'+group+'-'+input.name,key=group+'\n'+input.name,value=all[key];
    const set=(v:string|number|boolean)=>change({[key]:v});
    if(input.type==='image')return <div key={id} className="w-full"><p className="mb-1 text-[13px] leading-[17px] font-semibold">{input.label}</p>
      <ImageField label={input.label} contain url={String(value)} onChange={set}/></div>;
    if(input.type==='checkbox')return <label key={id} className="flex flex-[1_1_200px] items-center gap-2 font-semibold">
      <input type="checkbox" className="size-4" checked={value===true} onChange={e=>set(e.target.checked)}/>{input.label}</label>;
    return <Field key={id} id={id} label={input.label}>{input.type==='select'?
      <NativeSelect value={String(value)} onChange={e=>set(e.target.value)}>{input.values?.map(o=><option key={o.name} value={o.name}>{o.label}</option>)}</NativeSelect>:
      input.type==='number'?<Input type="number" step="any" required value={Number.isNaN(value)?'':Number(value)} onChange={e=>set(e.target.valueAsNumber)}/>:
      input.type==='color'?<Input type="color" className="w-20 p-1" value={String(value)} onChange={e=>set(e.target.value)}/>:
      <Input value={String(value)} maxLength={2000} onChange={e=>set(e.target.value)}/>}</Field>;
  }
  return <FormUploads.Provider value={count}><form onSubmit={(e:FormEvent)=>{e.preventDefault();save();}} aria-label={hud.name+' settings'}>
    {hud.panel.map(group=><FormSection key={group.name} title={group.label}>{group.inputs.map(input=>control(group.name,input))}</FormSection>)}
    <div className="flex items-center justify-end gap-3 border-t py-2.5">
      <span role="status" className={dirty?'text-warning':'text-muted-foreground'}>{uploads?'Uploading the image':busy?'Saving':dirty?'Unsaved changes':'Applies to every event with this HUD'}</span>
      <Button type="submit" disabled={locked||uploads>0}>Save settings</Button></div>
  </form></FormUploads.Provider>;
}
