import {useEffect,useState} from 'react';

type Install=Event & {prompt:()=>Promise<void>};
/** Names the window and makes it an app. Returns how to install it, where the browser offers that. */
export function useInstall() {
  const [install,setInstall]=useState<Install>();
  useEffect(()=>{
    document.title='Pivotal Director';
    function ready(e:Event) { e.preventDefault(); setInstall(e as Install); }
    window.addEventListener('beforeinstallprompt',ready);
    if ('serviceWorker' in navigator && import.meta.env.PROD)
      navigator.serviceWorker.register('/director-worker.js',{scope:'/director/'}).catch(()=>console.warn('The offline page of the Director app is not available'));
    return ()=>{
      document.title='Pivotal Overlay';
      window.removeEventListener('beforeinstallprompt',ready);
    };
  },[]);
  return install&&(()=>{install.prompt();setInstall(undefined);});
}
