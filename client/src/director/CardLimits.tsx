import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {useEdits} from '@/hooks/useEdits';
import type {Card,SavedCard} from './program';

const fields:[keyof Card,string,number][]=[['kills','Kills at least',50],['rounds','Within rounds',10],['any','Rounds between two cards',30],['same','Rounds for the same player',30],['seconds','Duration (seconds)',30]];

/** The limits of the player card in the buy time, for a match or a station. Saves only the limits that were changed. `own` says that they are saved right here. */
export default function CardLimits({card,own,remove,disabled,onSave}:{card:Card;own:boolean;remove:string;disabled?:boolean;/** Resolves to whether the server took it. */onSave:(card:SavedCard)=>Promise<boolean>}) {
  const {value,set,drop,edits,clashing}=useEdits(key=>String(card[key as keyof Card]));
  async function restore(){
    if(await onSave({remove:true,was:card}))drop('');
  }
  return <><form className="grid grid-cols-2 items-end gap-2" onSubmit={e=>{
    e.preventDefault();
    const changed=Object.keys(edits) as (keyof Card)[];
    onSave({...Object.fromEntries(changed.map(k=>[k,Number(edits[k].to)])),was:Object.fromEntries(changed.map(k=>[k,card[k]]))});
  }}>
    {fields.map(([k,label,max])=><label key={k} className="grid min-w-0 gap-1 text-[13px] leading-[17px] font-semibold">{label}
      <Input name={k} value={String(value(k))} onChange={e=>set(k,e.target.value)} type="number" min={1} max={max} required/></label>)}
    {clashing.length>0&&<p role="status" className="col-span-2 text-[13px] leading-[17px] text-warning">Somebody else saved {fields.filter(([k])=>clashing.includes(k)).map(([k,label])=>label+': '+card[k]).join(', ')}. Saving here replaces that.</p>}
    <Button variant="outline" className="col-span-2" disabled={disabled||!Object.keys(edits).length}>Save limits</Button>
  </form>
  {own&&<Button variant="outline" disabled={disabled} onClick={restore}>{remove}</Button>}</>;
}
