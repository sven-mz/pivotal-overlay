import {useEffect,useState} from 'react';
import {imageUrl} from '@/config';

export type Calibration={player_id:number;zoom:number;x:number;y:number;mirror:number;delay:number};
export type Profile={id:number;steam_id:string|null;nickname:string;picture_url?:string;camera_url?:string;team_id?:number;is_coach?:number;calibration?:Calibration};

export default function Camera({url,name,inline=false,profile,monitor=false}:{url:string;name:string;inline?:boolean;profile?:Profile;monitor?:boolean}) {
  const [attempt,retry]=useState(0);
  const [status,set]=useState<'loading'|'playing'|'retry'|'embed'>('loading');
  /** Failed and did not play since. */
  const [down,fall]=useState(false);
  const c=profile?.calibration;
  const [ready,start]=useState(!c?.delay);
  useEffect(()=>{
    const timer=setTimeout(()=>start(true),c?.delay||0);
    return ()=>clearTimeout(timer);
  },[c?.delay]);
  useEffect(()=>{
    if(!ready||status==='playing'||status==='embed')return;
    const timer=setTimeout(()=>{
      if(status==='retry'){retry(n=>n+1);set('loading');}
      else{set('retry');fall(true);}
    },status==='retry'?5000:12000);
    return ()=>clearTimeout(timer);
  },[status,ready]);
  if(!ready)return null;
  let embed='';
  try{
    const parsed=new URL(url);
    if(parsed.origin==='https://vdo.ninja' && parsed.searchParams.has('view')){
      const q=new URLSearchParams({view:parsed.searchParams.get('view')!,cleanoutput:'1',noaudio:'1'});
      if(parsed.searchParams.has('room'))q.set('room',parsed.searchParams.get('room')!);
      embed='https://vdo.ninja/?'+q;
    }
  }catch{ /* no usable source */ }
  const props={src:url,onError:()=>{set('retry');fall(true);},className:'size-full object-cover'};
  const play=()=>{set('playing');fall(false);};
  if(status==='retry'&&!profile?.picture_url&&!monitor)return null;
  return <aside className={inline?'relative w-full aspect-video overflow-hidden bg-black':'absolute bottom-44 left-1/2 -translate-x-1/2 w-72 aspect-video overflow-hidden rounded-lg z-50'}>
    {status==='retry' ? profile?.picture_url && <img className="size-full object-contain" src={imageUrl(profile.picture_url)} alt={name}/> :
      <div key={attempt} className="size-full" style={{transform:'translate('+(c?.x||0)+'%,'+(c?.y||0)+'%) scale('+(c?.zoom||1)+') scaleX('+(c?.mirror?-1:1)+')'}}>
        {embed?<iframe title={name} className="size-full border-0" allow="autoplay" src={embed} onLoad={()=>set('embed')}/>:
          /\.m?jpe?g(?:[?#]|$)/i.test(url)?<img {...props} alt={name} onLoad={play}/>:
          <video {...props} muted autoPlay playsInline onPlaying={play} onEnded={()=>set('retry')} onWaiting={()=>set('loading')}/>}
      </div>}
    {monitor && <span className="absolute inset-x-2 bottom-2 w-fit bg-black/80 text-white px-2 text-xs">{down?'This camera cannot be loaded. Trying again. Until then the HUD shows the '+(profile?.picture_url?'photo.':'silhouette.')
      :{embed:'Viewer loaded',loading:'Loading',playing:'Playing',retry:'Loading'}[status]}</span>}
  </aside>;
}
