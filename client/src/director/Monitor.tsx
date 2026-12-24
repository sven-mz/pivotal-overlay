import type {ReactNode} from 'react';
import {cn} from '@/lib/utils';

/** The overlay in 16:9, as large as its space allows. */
export function Picture({title,src,className}:{title:string;src:string;className?:string}) {
  return <iframe allowFullScreen title={title} src={src} tabIndex={-1} className={cn('block aspect-video w-full border-0 bg-[#2b3038] [color-scheme:light]',className)}/>;
}

/** A 16:9 view of the overlay. Red means viewers see it. */
export default function Monitor({title,label,note,src,live,warning,className}:{title:string;label?:string;note?:ReactNode;src:string;live?:boolean;warning?:boolean;className?:string}) {
  return <section aria-label={title} className={cn('min-w-0 overflow-hidden rounded-xl border-2 bg-card',live?'border-live':'border-edge',className)}>
    <div className="flex min-h-10 items-center gap-2.5 px-3.5">
      <span className={cn('rounded-md px-2.5 py-0.5 text-[13px] leading-[18px] font-bold whitespace-nowrap',live?'bg-live text-live-foreground':'bg-secondary')}>{title}</span>
      <strong className={cn('truncate font-semibold',warning&&'text-warning')}>{label}</strong>
      <span className="ml-auto whitespace-nowrap text-muted-foreground tabular-nums">{note}</span>
    </div>
    <Picture title={title} src={src}/>
  </section>;
}
