import {useEffect,useRef,useState} from 'react';
import {Maximize,Minimize,Pause,Play,SkipBack,SkipForward} from 'lucide-react';
import {simulationChapters as chapters,simulationDuration as duration} from '@/huds/pivotal-one/timeline';

const clock=(s:number)=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
/** Index of the chapter that plays at this second. */
const chapterAt=(tick:number)=>chapters.filter(c=>c.start<=tick).length-1;

/** Controls of the match simulation: play, pause and jump to a chapter. Shows on mouse movement and while paused. */
export default function SimulationPlayer({tick,paused,onSeek,onPause}:{tick:number;paused:boolean;onSeek:(tick:number)=>void;onPause:(paused:boolean)=>void}){
  const [awake,setAwake]=useState(true);
  useEffect(()=>{
    let timer=0;
    const wake=()=>{setAwake(true);window.clearTimeout(timer);timer=window.setTimeout(()=>setAwake(false),2500);};
    wake();
    window.addEventListener('pointermove',wake);
    window.addEventListener('keydown',wake);
    return ()=>{window.clearTimeout(timer);window.removeEventListener('pointermove',wake);window.removeEventListener('keydown',wake);};
  },[]);
  const [full,setFull]=useState(!!document.fullscreenElement);
  useEffect(()=>{
    const change=()=>setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange',change);
    return ()=>document.removeEventListener('fullscreenchange',change);
  },[]);
  // Inside the preview on the HUD page this works because its frame allows full screen.
  const toggleFull=()=>{
    if(document.fullscreenElement)void document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(()=>{});
  };
  const current=chapterAt(tick);
  const jump=(by:number)=>{
    // Back goes to the start of this chapter first, unless it has only just begun.
    const index=by<0&&tick-chapters[current].start>1?current:current+by;
    onSeek(chapters[(index+chapters.length)%chapters.length].start);
  };
  // Registered once: waking the bar re-renders during the key press, and a listener swapped then would miss it.
  const keys=useRef<(e:KeyboardEvent)=>void>(()=>{});
  useEffect(()=>{
    keys.current=e=>{
      if(e.altKey||e.ctrlKey||e.metaKey)return;
      const actions:Record<string,()=>void>={' ':()=>onPause(!paused),k:()=>onPause(!paused),
        ArrowLeft:()=>jump(-1),ArrowRight:()=>jump(1),',':()=>onSeek((tick-1+duration)%duration),'.':()=>onSeek((tick+1)%duration),f:toggleFull};
      const number=Number(e.key);
      if(number>=1&&number<=9&&chapters[number-1])actions[e.key]=()=>onSeek(chapters[number-1].start);
      if(!actions[e.key])return;
      e.preventDefault();
      actions[e.key]();
    };
  });
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>keys.current(e);
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[]);
  const shown=awake||paused;
  const button='grid size-8 shrink-0 place-items-center rounded-md hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white';
  return <div role="group" aria-label="Simulation player"
    className={'absolute inset-x-0 bottom-0 z-50 bg-gradient-to-t from-black/85 via-black/60 to-transparent px-4 pb-3 pt-10 font-sans text-[13px] text-white transition-opacity duration-300 '+(shown?'opacity-100':'pointer-events-none opacity-0')}>
    <div className="relative mb-2 h-4">
      <input type="range" aria-label="Position" min={0} max={duration-1} step={1} value={tick} onChange={e=>onSeek(Number(e.target.value))}
        aria-valuetext={clock(tick)+', '+chapters[current].name}
        className="absolute inset-x-0 top-1/2 h-1 w-full -translate-y-1/2 cursor-pointer accent-white"/>
      {chapters.slice(1).map(c=><span key={c.start} aria-hidden className="pointer-events-none absolute top-1/2 h-2.5 w-0.5 -translate-y-1/2 bg-white/70"
        style={{left:`calc(${c.start/(duration-1)} * (100% - 16px) + 8px)`}}/>)}
    </div>
    <div className="flex items-center gap-1">
      <button type="button" className={button} aria-label="Previous chapter" title="Previous chapter (←)" onClick={()=>jump(-1)}><SkipBack className="size-4"/></button>
      <button type="button" className={button} aria-label={paused?'Play':'Pause'} title={(paused?'Play':'Pause')+' (Space)'} onClick={()=>onPause(!paused)}>
        {paused?<Play className="size-4"/>:<Pause className="size-4"/>}</button>
      <button type="button" className={button} aria-label="Next chapter" title="Next chapter (→)" onClick={()=>jump(1)}><SkipForward className="size-4"/></button>
      <span className="ml-1 shrink-0 tabular-nums text-white/80">{clock(tick)} / {clock(duration)}</span>
      <span className="ml-2 hidden shrink-0 font-semibold min-[1200px]:inline">{chapters[current].name}</span>
      {/* Too narrow for every chapter, as in the preview on the HUD page. */}
      <select aria-label="Chapter" value={chapters[current].start} onChange={e=>onSeek(Number(e.target.value))}
        className="ml-auto min-w-0 rounded-md border border-white/25 bg-black/60 px-2 py-1 text-white min-[1200px]:hidden">
        {chapters.map((c,i)=><option key={c.start} value={c.start}>{i<9?i+1+'. ':''}{c.name}</option>)}
      </select>
      <div className="ml-auto hidden min-w-0 flex-wrap justify-end gap-1 min-[1200px]:flex">
        {chapters.map((c,i)=><button key={c.start} type="button" onClick={()=>onSeek(c.start)} aria-current={i===current||undefined}
          title={i<9?`${c.name} (${i+1})`:c.name}
          className={'shrink-0 rounded-full px-2.5 py-1 hover:bg-white/20 '+(i===current?'bg-white text-black hover:bg-white':'bg-white/10')}>{c.name}</button>)}
      </div>
      <button type="button" className={button+' ml-1'} aria-label={full?'Exit full screen':'Full screen'} title={(full?'Exit full screen':'Full screen')+' (F)'} onClick={toggleFull}>
        {full?<Minimize className="size-4"/>:<Maximize className="size-4"/>}</button>
    </div>
  </div>;
}
