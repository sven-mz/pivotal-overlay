import {useEffect,useRef,useState} from 'react';
import {SERVER_URL} from '@/config';
import KillFeed from '@/components/overlay/KillFeed';
import Radar from '@/components/overlay/Radar';
import type {MatchMap} from '@/types/catalog';
import {bombDown} from './pivotal-one/rounds';
import type {Hud,HudState} from './state';

type Props={hud:Hud;state:HudState;maps:MatchMap[];settings:Record<string,string>;visible:boolean;playing:boolean;
  /** Port of a development server on this PC. Only previews use it. */
  dev?:string;explain:boolean};

/** Runs a HUD template in a sandbox. It only gets messages and cannot reach this page or the server's API. */
export default function TemplateHud({hud,state,maps,settings,visible,playing,dev,explain}:Props){
  const frame=useRef<HTMLIFrameElement>(null);
  // Counts up, because a template that reloads needs the state again.
  const [ready,hello]=useState(0);
  const [late,wait]=useState(false);
  useEffect(()=>{
    const listen=(e:MessageEvent)=>{
      if(e.source===frame.current?.contentWindow&&e.data?.type==='pivotal:ready')hello(n=>n+1);
    };
    window.addEventListener('message',listen);
    const timer=setTimeout(()=>wait(true),5000);
    return ()=>{window.removeEventListener('message',listen);clearTimeout(timer);};
  },[]);
  useEffect(()=>{
    // The sandbox has no origin that could be named here.
    if(ready)frame.current?.contentWindow?.postMessage({...state,type:'pivotal:state'},'*');
  },[ready,state]);
  const {game,program:{hidden}}=state;
  const map=maps.find(m=>m.map_name===game?.map?.name);
  return <>
    {/* Not 'visible': that would show a match that is still loading out of sight. */}
    <iframe ref={frame} title={hud.name} sandbox="allow-scripts" allow="autoplay" tabIndex={-1} src={dev?'http://localhost:'+dev+'/':SERVER_URL+'/huds/'+hud.component+'/index.html'}
      className="pointer-events-none absolute inset-0 size-full border-0" style={{visibility:visible?'inherit':'hidden',colorScheme:'normal'}}/>
    {playing&&hud.radar&&!hidden.includes('radar')&&game?.allplayers&&map?.map_radar_url&&map.map_pos_x!=null&&
      <div className="absolute [&>div]:bg-transparent" style={{left:hud.radar.left,top:hud.radar.top,width:hud.radar.size,height:hud.radar.size}}>
        <Radar allPlayers={game.allplayers} grenades={game.grenades} bomb={game.bomb} spectatingId={game.player?.steamid} zoom={bombDown(game)&&!hidden.includes('zoom')} settings={settings}
          mapData={{radar_url:map.map_radar_url,radar_lower_url:map.map_radar_lower_url||null,pos_x:map.map_pos_x,pos_y:map.map_pos_y,scale:map.map_scale,threshold:map.map_threshold??null}}/>
      </div>}
    {playing&&hud.killfeed&&!hidden.includes('feed')&&<div className="absolute" style={{right:hud.killfeed.right,top:hud.killfeed.top}}>
      <KillFeed kills={state.kills} settings={settings} spectating={game?.player?.name}/></div>}
    {explain&&late&&!ready&&<div className="absolute inset-x-0 top-1/2 text-center text-3xl text-white"><span className="rounded bg-black/80 px-6 py-3">
      {hud.name} does not answer. Does it call connectHud?{dev?' Is the server on port '+dev+' running, with CORS allowed?':''}</span></div>}
  </>;
}
