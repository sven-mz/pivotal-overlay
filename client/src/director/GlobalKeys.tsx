import {useEffect,useState} from 'react';
import {X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {NativeSelect} from '@/components/ui/native-select';
import {shortcutOf} from './keys';
import {offered,scenes,type Scene} from './program';
import type {useGlobalKeys} from './useGlobalKeys';

const help='text-[13px] leading-[17px] text-muted-foreground';
const sceneOf=(action:string)=>action.startsWith('scene:')?action.slice(6) as Scene:undefined;

export default function GlobalKeys({keys:{table,bind,recording,record,taken},actions}:{keys:ReturnType<typeof useGlobalKeys>;actions:Record<string,string>}){
  const [note,say]=useState('');
  const name=(action:string)=>{const scene=sceneOf(action);return scene?scenes[scene]??scene:actions[action];};
  const rows=[...Object.keys(actions),...Object.keys(table).filter(k=>sceneOf(k)&&table[k])];
  useEffect(()=>{
    if(!recording)return;
    const listen=(e:KeyboardEvent)=>{
      e.preventDefault();e.stopPropagation();
      if(e.key==='Escape')return record(undefined);
      if(e.repeat||['Control','Alt','Shift','Meta','AltGraph'].includes(e.key))return;
      const key=shortcutOf(e),other=key&&Object.keys(table).find(k=>k!=='on'&&k!==recording&&table[k]===key);
      if(!key)return say('Use an F key, the number pad, or Ctrl + Shift with a letter or digit. Other keys are needed for typing.');
      if(other)return say(key+' is already used for '+name(other)+'.');
      say('');bind(recording,key);record(undefined);
    };
    // The shortcuts are off meanwhile, so a choice that is left open must not go on.
    const end=()=>record(undefined),press=(e:Event)=>{if(!(e.target as Element).closest?.('[data-key]'))end();};
    window.addEventListener('keydown',listen,true);
    window.addEventListener('pointerdown',press,true);
    window.addEventListener('blur',end);
    document.addEventListener('visibilitychange',end);
    return ()=>{
      window.removeEventListener('keydown',listen,true);
      window.removeEventListener('pointerdown',press,true);
      window.removeEventListener('blur',end);
      document.removeEventListener('visibilitychange',end);
    };
  });
  return <div className="grid gap-2 border-t pt-3">
    <label className="flex items-center gap-2 font-semibold"><input className="size-4" type="checkbox" checked={!!table.on} onChange={e=>bind('on',e.target.checked?'1':'')}/>Use in every program</label>
    <p className={help}>They work while CS2 or OBS is in front, and after this window was closed, but not before the Director was opened once. No other program gets these keys meanwhile.</p>
    {rows.map(action=><div key={action} className="flex items-center gap-1.5"><span className="min-w-0 flex-1 truncate">{name(action)}</span>
      <Button variant="outline" size="sm" className="min-w-28" data-key aria-label={'Key for '+name(action)} onClick={()=>{say('');record(recording===action?undefined:action);}}>
        {recording===action?'Press a key':table[action]||'None'}</Button>
      <Button variant="ghost" size="icon" aria-label={'Remove the key for '+name(action)} disabled={!table[action]} onClick={()=>bind(action,'')}><X/></Button></div>)}
    <NativeSelect aria-label="Add a scene" value="" onChange={e=>{say('');record('scene:'+e.target.value);}}>
      <option value="">Add a scene</option>
      {offered.filter(([k])=>!table['scene:'+k]).map(([k,label])=><option key={k} value={k}>{label}</option>)}</NativeSelect>
    {recording&&!rows.includes(recording)&&<p role="status" className="font-semibold">Press a key for {name(recording)}. Esc cancels.</p>}
    {note&&<p role="status" className="text-warning">{note}</p>}
    {taken.length>0&&<p role="status" className="text-warning">Another program already uses the key for {taken.map(name).join(', ')}. Choose a different one.</p>}
    <p className={help}>The key of a scene cuts to it at once, without the preview. Pressed again, it releases the scene.</p>
  </div>;
}
