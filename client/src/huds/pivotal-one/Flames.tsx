import {useEffect,useRef} from 'react';
import {imageUrl} from '@/config';
import {getLogoUrl} from '@/utils/overlay';

/** Size of the picture and of the logo in it, which stands at the bottom center. Twice the size on screen, for clear edges. */
const W=184,H=176,LOGO=104,BOTTOM=36;
/** Steps per second. Flames need no more, and OBS draws the HUD all the time. */
const RATE=30;

/** Turns the soft haze between the flames clear and their bodies solid, so they get an outline. */
const EDGE=`url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><filter id="edge" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncA type="table" tableValues="0 0 .35 .85 1 1"/></feComponentTransfer></filter></svg>')}#edge")`;

/** Flames in the shape of the logo. They stand behind it, so the logo itself stays sharp.
    Each step moves the last picture up, bends it, lets it cool and lights the logo again. */
export default function Flames({url,lit}:{url:string;lit:boolean}){
  const ref=useRef<HTMLCanvasElement>(null);
  const on=useRef(lit);
  useEffect(()=>{on.current=lit;},[lit]);
  useEffect(()=>{
    const canvas=ref.current,view=canvas?.getContext('2d');
    if(!canvas||!view||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const layer=()=>{const c=document.createElement('canvas');c.width=W;c.height=H;return c.getContext('2d')!;};
    let now=layer(),next=layer(),frame=0,before=0,step=0,dark=RATE*2;
    const shape=layer(),logo=new Image();
    logo.onload=()=>{
      const ratio=(logo.naturalWidth||1)/(logo.naturalHeight||1),w=LOGO*Math.min(1,ratio),h=LOGO*Math.min(1,1/ratio);
      shape.drawImage(logo,(W-w)/2,H-BOTTOM-LOGO/2-h/2,w,h);
      shape.globalCompositeOperation='source-in';
      const heat=shape.createLinearGradient(0,H-BOTTOM-LOGO,0,H-BOTTOM);
      heat.addColorStop(0,'#ffa032');heat.addColorStop(1,'#ff6a10');
      shape.fillStyle=heat;shape.fillRect(0,0,W,H);
    };
    logo.src=imageUrl(getLogoUrl(url));
    const burn=()=>{
      step++;
      next.globalCompositeOperation='source-over';
      next.clearRect(0,0,W,H);
      next.globalAlpha=.955;
      for(let y=0;y<H;y+=2){
        const sway=Math.sin(y*.085+step*.23)*1.1+Math.sin(y*.037-step*.14)*.9;
        next.drawImage(now.canvas,0,y,W,2,sway,y-3,W,2);
      }
      next.globalAlpha=1;
      // Older flames turn red, and cold air eats gaps into them, which leaves tongues.
      next.globalCompositeOperation='source-atop';
      next.fillStyle='rgba(196,20,0,.075)';next.fillRect(0,0,W,H);
      next.globalCompositeOperation='destination-out';
      for(let i=0;i<9;i++){
        const x=Math.random()*W,y=Math.random()*(H-BOTTOM),r=7+Math.random()*13,cold=next.createRadialGradient(x,y,0,x,y,r);
        cold.addColorStop(0,'rgba(0,0,0,.6)');cold.addColorStop(1,'rgba(0,0,0,0)');
        next.fillStyle=cold;next.fillRect(x-r,y-r,r*2,r*2);
      }
      next.globalCompositeOperation='source-over';
      if(on.current){next.globalAlpha=.45+Math.random()*.25;next.drawImage(shape.canvas,0,0);next.globalAlpha=1;}
      [now,next]=[next,now];
      view.clearRect(0,0,W,H);
      view.drawImage(now.canvas,0,0);
    };
    const tick=(time:number)=>{
      frame=requestAnimationFrame(tick);
      if(time-before<1000/RATE-2)return;
      before=time;
      // Once the last flames have gone out there is nothing to draw.
      dark=on.current?0:dark+1;
      if(dark<RATE*2)burn();
    };
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[url]);
  return <canvas ref={ref} width={W} height={H} className="po-flames" style={{filter:EDGE}} aria-hidden="true"/>;
}
