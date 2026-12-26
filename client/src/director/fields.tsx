import type {ReactNode} from 'react';
import {Switch} from '@/components/ui/switch';

export function Field({label,children}:{label:string;children:ReactNode}) {
  return <label className="grid min-w-0 gap-1.5 text-[13px] leading-[18px] text-muted-foreground">{label}{children}</label>;
}
export function Toggle({label,checked,disabled,onChange}:{label:string;checked:boolean;disabled:boolean;onChange:(on:boolean)=>void}) {
  return <label className="flex min-h-11 items-center justify-between gap-2.5 border-t">{label}<Switch checked={checked} disabled={disabled} onCheckedChange={onChange}/></label>;
}
/** One line of a panel that opens. */
export function Fold({title,children}:{title:string;children:ReactNode}) {
  return <details className="group border-t first:border-t-0"><summary className="flex min-h-11 items-center justify-between font-semibold">{title}
    <span className="text-[13px] font-normal text-muted-foreground"><span className="group-open:hidden">Open</span><span className="hidden group-open:inline">Close</span></span></summary>
    <div className="grid gap-2 pb-3">{children}</div></details>;
}
