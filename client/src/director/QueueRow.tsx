import type {ReactNode} from 'react';
import {ChevronDown,ChevronUp,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {cn} from '@/lib/utils';
import {scenes,type Queued} from './program';

/** One scene of a queue with its controls. `first` and `last` are the ends it can be moved to. `fixed` takes the place of the controls while it is on air. */
export default function QueueRow({item,note,about,open,first,last,disabled,fixed,strong,onSeconds,onMove,onRemove}:{item:Queued;note:string;
  /** What was chosen for it, such as a caption or a player. */
  about?:string;/** Says what happens without seconds. */open:string;first:boolean;last:boolean;disabled:boolean;fixed?:ReactNode;strong?:boolean;
  onSeconds:(seconds:number)=>void;onMove:(by:-1|1)=>void;onRemove:()=>void}){
  const name=scenes[item.scene];
  return <li className="flex min-h-[58px] items-center gap-1 border-t py-1">
    <div className="min-w-0 flex-1 pr-2"><div className="font-semibold">{name}</div>
      {about&&<div className="truncate text-[13px] leading-[18px]" title={about}>{about}</div>}
      <div className={cn('text-[13px] leading-[18px]',strong?'text-foreground':'text-muted-foreground')}>{note}</div></div>
    {fixed??<>
      <label className="mr-1 flex items-center gap-1.5 text-[13px] text-muted-foreground">
        {/* Sent when it is done, so typing 15 does not first plan 1 second. */}
        <Input key={item.seconds} aria-label={'Seconds for '+name} defaultValue={item.seconds||''} placeholder={open} inputMode="numeric" disabled={disabled}
          className="h-(--control-sm) w-[54px] px-2 text-right font-semibold tabular-nums"
          onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}
          onBlur={e=>{const seconds=Math.min(3600,Number(e.target.value.replace(/\D/g,''))||0);e.target.value=seconds?String(seconds):'';
            if(seconds!==item.seconds)onSeconds(seconds);}}/>s</label>
      <Button variant="outline" size="icon" className="size-(--control-sm)" aria-label={`Move ${name} up`} disabled={disabled||first} onClick={()=>onMove(-1)}><ChevronUp/></Button>
      <Button variant="outline" size="icon" className="size-(--control-sm)" aria-label={`Move ${name} down`} disabled={disabled||last} onClick={()=>onMove(1)}><ChevronDown/></Button>
      <Button variant="ghost" size="icon" className="size-(--control-sm) text-muted-foreground" aria-label={'Remove '+name} disabled={disabled} onClick={onRemove}><X/></Button></>}
  </li>;
}
