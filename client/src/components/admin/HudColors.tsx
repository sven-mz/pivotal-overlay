import {useState,type FormEvent} from 'react';
import {Field,FormSection} from '@/components/admin/form';
import {ConfirmDialog} from '@/components/admin/page';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import type {Hud} from '@/huds/state';
import {useHudPart} from '@/hooks/useHudPart';
import api from '@/services/api';

type Colors={ct_color:string|null;t_color:string|null};
const read=(hud:Hud):Colors=>{const {ct_color=null,t_color=null}=JSON.parse(hud.settings);return {ct_color,t_color};};

/** The colors of CT and T in one HUD. */
export default function HudColors({hud,onSaved}:{hud:Hud;onSaved:(hud:Hud)=>void}){
  const put=(value:Colors,was?:Colors)=>api.put<Hud>('/huds/'+hud.id+'/colors',{...value,was});
  const {value,set,save,dirty,busy,locked}=useHudPart({hud,onSaved,read,send:put,label:'HUD colors'});
  const [asking,ask]=useState(false);
  return <form aria-label={hud.name+' colors'} onSubmit={(e:FormEvent)=>{e.preventDefault();save();}}>
    <FormSection title="Colors" hint="Applies to every event with this HUD. Light colors are easier to read on the dark panels.">
      <Field id={'ct-color-'+hud.id} label="CT" className="flex-[1_1_120px]"><Input type="color" className="w-20 p-1" value={value.ct_color??'#6daeff'} onChange={e=>set({ct_color:e.target.value})}/></Field>
      <Field id={'t-color-'+hud.id} label="T" className="flex-[1_1_120px]"><Input type="color" className="w-20 p-1" value={value.t_color??'#ffac55'} onChange={e=>set({t_color:e.target.value})}/></Field>
      <div className="flex w-full flex-wrap gap-2">
        <Button type="submit" disabled={locked}>Save colors</Button>
        {(hud.ct_color||hud.t_color)&&<Button type="button" variant="outline" disabled={busy||!hud.available} onClick={()=>ask(true)}>Use default colors</Button>}
      </div>
    </FormSection>
    <ConfirmDialog open={asking} onOpenChange={ask} title="Use the default colors?" action="Use default colors" onConfirm={()=>save(()=>put({ct_color:null,t_color:null}))}>
      {hud.live&&`This HUD is on in a live match: ${hud.live}. Its colors change at once. `}{dirty&&'The colors you picked but did not save are lost. '}CT and T go back to the colors {hud.name} came with, in every event with this HUD.</ConfirmDialog>
  </form>;
}
