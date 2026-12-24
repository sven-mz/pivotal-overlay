import {useState} from 'react';
import {Input} from '@/components/ui/input';
import {NativeSelect} from '@/components/ui/native-select';

const presets=[5,10,15,30,60,120,300,600];
const name=(s:number)=>s<60?s+' seconds':s===60?'1 minute':s/60+' minutes';
/** Seconds to hold a scene for. `open` says what happens without a time. Any other number can be typed. */
export default function Duration({value,open,onChange}:{value:number;open:string;onChange:(seconds:number)=>void}) {
  const [custom,own]=useState(false);
  const typed=custom||value>0&&!presets.includes(value);
  return <div className="grid gap-1.5">
    <NativeSelect aria-label="Hold for" value={typed?'custom':value} onChange={e=>{const other=e.target.value==='custom';own(other);if(!other)onChange(+e.target.value);}}>
      <option value="0">{open}</option>
      {presets.map(s=><option key={s} value={s}>{name(s)}</option>)}
      <option value="custom">Other time</option>
    </NativeSelect>
    {typed&&<Input aria-label="Seconds" type="number" min={0} max={86400} value={value||''} placeholder="Seconds" onChange={e=>{own(true);onChange(Math.min(86400,Math.max(0,+e.target.value)));}}/>}
  </div>;
}
