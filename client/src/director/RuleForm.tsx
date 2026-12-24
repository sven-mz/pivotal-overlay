import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';
import {useEdits} from '@/hooks/useEdits';
import {autoScenes,ruleFor} from './automation';
import {scenes,type Program,type Rule,type SavedRule,type Scene} from './program';

const label='grid min-w-0 gap-1 text-[13px] leading-[17px] font-semibold';
const help='text-[13px] leading-[17px] text-muted-foreground';
const numbers=[['duration','Duration (seconds)'],['cooldown','Pause after (seconds)']] as const;

type Props={rules:Program['rules'];own:Scene[];disabled?:boolean;note:(scene:Scene)=>string;remove:string;/** Resolves to whether the server took it. */onSave:(scene:Scene,rule:SavedRule)=>Promise<boolean>};
/** The automation rules of a match or a station, one scene at a time. `own` are the scenes with a rule saved right here. */
export default function RuleForm({rules,own,disabled,note,remove,onSave}:Props) {
  const [scene,choose]=useState<Scene>('scoreboard');
  const rule=ruleFor({rules},scene);
  // Changes stay while another scene is chosen, so a key names the scene and the field.
  const {value,set,drop,edits,clashing}=useEdits(key=>{
    const [s,field]=key.split('/'),v=ruleFor({rules},s as Scene)[field as keyof Rule];
    return typeof v==='number'?String(v):v;
  });
  const at=(field:keyof Rule)=>value(scene+'/'+field),change=(field:keyof Rule,v:string|boolean)=>set(scene+'/'+field,v);
  const others=clashing.filter(k=>k.startsWith(scene+'/')).map(k=>k.split('/')[1]);
  const said=[others.includes('enabled')&&(rule.enabled?'Show on its own':'Not on its own'),others.includes('transition')&&'Transition: '+(rule.transition==='cut'?'Cut':'Fade'),
    ...numbers.map(([k,text])=>others.includes(k)&&text+': '+rule[k])].filter(Boolean).join(', ');
  const dirty=Object.keys(edits).some(k=>k.startsWith(scene+'/'));
  /** What was typed goes only once the rule is really gone. */
  async function restore(){
    if(await onSave(scene,{remove:true,was:rule}))drop(scene+'/');
  }
  return <>
    <label className={label}>Scene<NativeSelect value={scene} onChange={e=>choose(e.target.value as Scene)}>
      {autoScenes.map(k=><option key={k} value={k}>{scenes[k]}{own.includes(k)?', own rule':''}{Object.keys(edits).some(e=>e.startsWith(k+'/'))?', not saved':''}</option>)}</NativeSelect></label>
    <form className="grid grid-cols-2 items-end gap-2" key={scene} onSubmit={e=>{
      e.preventDefault();
      onSave(scene,{enabled:at('enabled')===true,duration:Number(at('duration')),cooldown:Number(at('cooldown')),priority:rule.priority,transition:at('transition') as Rule['transition'],
        was:own.includes(scene)?rule:null});
    }}>
      <label className="col-span-2 flex items-center gap-2 font-semibold"><input className="size-4" checked={at('enabled')===true} onChange={e=>change('enabled',e.target.checked)} type="checkbox" name="enabled"/>Show on its own</label>
      <label className={label}>Transition<NativeSelect name="transition" value={String(at('transition'))} onChange={e=>change('transition',e.target.value)}><option value="cut">Cut</option><option value="fade">Fade</option></NativeSelect></label>
      {numbers.map(([k,text])=><label key={k} className={label}>{text}<Input name={k} value={String(at(k))} onChange={e=>change(k,e.target.value)} type="number" min={0} max={3600} required/></label>)}
      {said&&<p role="status" className="col-span-2 text-[13px] leading-[17px] text-warning">Somebody else saved {said}. Saving here replaces that.</p>}
      <Button variant="outline" className="col-span-2" disabled={disabled||!dirty}>Save rule</Button>
    </form>
    {own.includes(scene)&&<Button variant="outline" disabled={disabled} onClick={restore}>{remove}</Button>}
    <p className={help}>{note(scene)}</p>
    <p className={help}>A duration of 0 follows the event.</p>
  </>;
}
