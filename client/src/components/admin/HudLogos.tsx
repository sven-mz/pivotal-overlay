import type {FormEvent} from 'react';
import {FormSection} from '@/components/admin/form';
import {Segmented} from '@/components/admin/page';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import type {Hud} from '@/huds/state';
import type {Match} from '@/types/catalog';
import {useHudPart} from '@/hooks/useHudPart';
import api from '@/services/api';

const WHITE='#ffffff';
const BLACK='#000000';
const modes=[{value:'original',name:'Original'},{value:'white',name:'White'},{value:'own',name:'Own color'}] as const;
/** Sponsors can also be black, on a light plate. */
const sponsorModes=[modes[0],modes[1],{value:'black',name:'Black'},modes[2]] as const;
type Mode=typeof sponsorModes[number]['value'];
type Choice={mode:Mode;color:string};
/** `black` is only a mode of its own for sponsors. For team logos black is an own color. */
const choice=(color?:string,black=false):Choice=>!color?{mode:'original',color:WHITE}:color.toLowerCase()===WHITE?{mode:'white',color}:black&&color.toLowerCase()===BLACK?{mode:'black',color}:{mode:'own',color};
const colorOf=({mode,color}:Choice)=>mode==='original'?null:mode==='white'?WHITE:mode==='black'?BLACK:color;
const colors=({team,sponsor}:{team:Choice;sponsor:Choice})=>({team_logo_color:colorOf(team),sponsor_logo_color:colorOf(sponsor)});
const read=(hud:Hud)=>{
  const {team_logo_color,sponsor_logo_color}:Partial<Match>=JSON.parse(hud.settings);
  return {team:choice(team_logo_color),sponsor:choice(sponsor_logo_color,true)};
};

function Logos({label,value,options=modes,onChange}:{label:string;value:Choice;options?:readonly {value:Mode;name:string}[];onChange:(value:Choice)=>void}){
  return <div className="flex flex-[1_1_280px] flex-col gap-1">
    <span className="text-[13px] leading-[17px] font-semibold">{label}</span>
    <div className="flex gap-2">
      <div className="flex-1"><Segmented label={label} value={value.mode} options={[...options]} onChange={mode=>onChange({...value,mode})}/></div>
      {value.mode==='own'&&<Input type="color" aria-label={label+' color'} className="w-20 p-1" value={value.color} onChange={e=>onChange({mode:'own',color:e.target.value})}/>}
    </div>
  </div>;
}

/** Shows all team or sponsor logos of one HUD in a single color. */
export default function HudLogos({hud,onSaved}:{hud:Hud;onSaved:(hud:Hud)=>void}){
  const {value:{team,sponsor},set,save,locked}=useHudPart({hud,onSaved,read,send:(value,was)=>api.put<Hud>('/huds/'+hud.id+'/logos',{...colors(value),was:colors(was)}),label:'logo colors'});
  return <form aria-label={hud.name+' logos'} onSubmit={(e:FormEvent)=>{e.preventDefault();save();}}>
    <FormSection title="Logos" hint="Applies to every event with this HUD. A single color needs logos with a transparent background. Others turn into a filled box. Sponsors in their original colors stand on their brand color, black ones on a light plate.">
      <Logos label="Team logos" value={team} onChange={team=>set({team})}/>
      <Logos label="Sponsor logos" value={sponsor} options={sponsorModes} onChange={sponsor=>set({sponsor})}/>
      <div className="w-full"><Button type="submit" disabled={locked}>Save logos</Button></div>
    </FormSection>
  </form>;
}
