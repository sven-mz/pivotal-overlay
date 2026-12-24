import type {ReactNode} from 'react';
import {cn} from '@/lib/utils';

/** ok is working, idle is not yet needed, bad needs a hand. */
export type Tone='ok'|'idle'|'bad';

/** One state of the broadcast, the same in the admin and the Director: a dot, what it is about, and its state. */
export function StatusLight({tone,label,children,className}:{tone:Tone;label?:string;children:ReactNode;className?:string}) {
  return <span className={cn('flex items-center gap-2 whitespace-nowrap',className)}>
    <span aria-hidden className={cn('size-2 shrink-0 rounded-full',tone==='ok'?'bg-ok':tone==='bad'?'bg-warning':'bg-muted-foreground/60')}/>
    {label&&<span className="text-muted-foreground">{label}</span>}
    <span className={cn('font-semibold',tone==='bad'&&'text-warning',tone==='idle'&&'text-muted-foreground')}>{children}</span>
  </span>;
}
