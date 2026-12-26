import type {ReactNode} from 'react';
import {X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Picture} from './Monitor';
import type {Choice,Chosen} from './useChoice';

/** The chosen scene as it would look on air. The buttons below it are its children. */
export default function Preview({match,choice:{title,seconds,sponsor,player,round,layer},chosen:{scene,name,invented},onClose,children}:{match:string;choice:Choice;chosen:Chosen;onClose:()=>void;children:ReactNode}) {
  const params=new URLSearchParams({monitor:'1',cue:scene,title,seconds:String(seconds),sponsor:String(sponsor),player,round,...(layer&&{layer})});
  return <section aria-label="Preview" className="absolute inset-0 flex flex-col overflow-hidden rounded-xl border-2 border-preview bg-card">
    <div className="flex min-h-10 items-center gap-2.5 pr-1.5 pl-3.5"><span className="rounded-md bg-preview px-2.5 py-0.5 text-[13px] leading-[18px] font-bold text-preview-foreground">Preview</span>
      <strong className="truncate font-semibold">{name}</strong>{invented&&<span className="truncate text-[13px] text-muted-foreground">Demo data</span>}
      <Button variant="ghost" size="icon" className="ml-auto size-8 text-muted-foreground" aria-label="Close the preview" onClick={onClose}><X/></Button></div>
    <div className="grid min-h-0 flex-1 place-items-center bg-[#2b3038] [container-type:size]"><Picture title="Preview" src={'/overlay/'+match+'?'+params} className="w-[min(100cqw,calc(100cqh*16/9))]"/></div>
    <div className="flex items-center gap-2 p-3">{children}</div>
  </section>;
}
