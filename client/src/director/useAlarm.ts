import {useEffect,useRef,useState} from 'react';

const title='Pivotal Director';
/** Short losses fix themselves, so only a problem that lasts is worth an alarm. */
const WAIT=2000;
let audio:AudioContext|undefined;
/** Two short tones. A browser stays silent until somebody has clicked in the window. */
export function beep(){
  audio??=new AudioContext();
  const at=audio,asked=Date.now();
  at.resume().then(()=>{
    // Held back until a click. By then it would be an alarm for something old.
    if(Date.now()-asked>1000)return;
    for(const [start,pitch] of [[0,880],[.22,660]]){
      const tone=at.createOscillator(),level=at.createGain(),from=at.currentTime+start;
      tone.frequency.value=pitch;
      level.gain.setValueAtTime(0,from);
      level.gain.linearRampToValueAtTime(.25,from+.02);
      level.gain.linearRampToValueAtTime(0,from+.18);
      tone.connect(level).connect(at.destination);
      tone.start(from);tone.stop(from+.2);
    }
  }).catch(()=>{});
}
/** Calls the operator back to this window: one sound for every new problem, and a title that flashes until all are gone. */
export function useAlarm(problems:string[],sound:boolean){
  const text=problems.join('\n');
  const heard=useRef(new Set<string>());
  const [lasting,last]=useState('');
  useEffect(()=>{
    const timer=setTimeout(()=>last(text),text?WAIT:0);
    return ()=>clearTimeout(timer);
  },[text]);
  useEffect(()=>{
    const now=lasting?lasting.split('\n'):[],fresh=now.some(p=>!heard.current.has(p));
    heard.current=new Set(now);
    if(fresh&&sound)beep();
  },[lasting,sound]);
  useEffect(()=>{
    if(!lasting)return;
    let on=false;
    const flash=()=>{on=!on;document.title=on?'⚠ '+lasting.split('\n')[0]:title;};
    flash();
    const timer=setInterval(flash,1000);
    return ()=>{clearInterval(timer);document.title=title;};
  },[lasting]);
}
