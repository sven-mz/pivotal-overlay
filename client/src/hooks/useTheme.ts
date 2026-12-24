import {useLayoutEffect,useState} from 'react';

const STORAGE='pivotal-theme';
const read=()=>localStorage.getItem(STORAGE)==='light'?'light':'dark';

/** Light or dark for the admin. Only its menu calls this, so overlays never change. */
export function useTheme(){
  const [theme,set]=useState(read);
  useLayoutEffect(()=>{
    document.documentElement.dataset.theme=theme;
    return ()=>{delete document.documentElement.dataset.theme;};
  },[theme]);
  useLayoutEffect(()=>{
    // Other windows, such as a dock, follow at once.
    const follow=(e:StorageEvent)=>{if(e.key===STORAGE||e.key===null)set(read());};
    window.addEventListener('storage',follow);
    return ()=>window.removeEventListener('storage',follow);
  },[]);
  function toggle(){
    const next=theme==='light'?'dark':'light';
    localStorage.setItem(STORAGE,next);set(next);
  }
  return {theme,toggle};
}
