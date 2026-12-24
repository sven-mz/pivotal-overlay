type Failure={response?:{status?:number}};
/** The server did not answer or broke down. A refused request (4xx) stays refused, so it is not worth repeating. */
export function isOutage(error:unknown) {
  const status=(error as Failure|undefined)?.response?.status;
  return !status||status>=500;
}

/** Loads data and keeps trying while the server is down. `failed` hears about the first failure only.
    Returns a function that stops it, so an effect can return the call. */
export function retry<T>(load:()=>Promise<T>,done:(value:T)=>void,failed?:(error:unknown)=>void,wait=3000) {
  let active=true,told=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  function run() {
    load().then(value=>{if(active)done(value);},error=>{
      if(!active)return;
      if(!told){told=true;failed?.(error);}
      if(active&&isOutage(error))timer=setTimeout(run,wait);
    });
  }
  run();
  return ()=>{active=false;clearTimeout(timer);};
}
