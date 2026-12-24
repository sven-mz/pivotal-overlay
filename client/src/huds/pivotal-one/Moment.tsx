import type {CSSProperties} from 'react';
import type {StageProps} from './Stage';
import Portrait from './Portrait';
import {count,fit} from './text';
import './font.css';
import './one.css';
import './ingame.css';
import {sideColors} from './mint';

/** In-game card for the standout player of a round. Sits where the observed player card does. A won round itself is a line of the HUD under the winner's score. */
export default function Moment({scene,game,players,roster,sides,colors,caption}:StageProps){
  if(scene==='round')return null;
  const win=game?.round?.win_team;
  const event=game?.events;
  const player=scene==='ace'?roster.find(p=>p.name===event?.ace):
    scene==='clutchWin'?roster.find(p=>p.steamid===event?.clutch?.id):
    roster.filter(p=>!win||p.team===win).sort((a,b)=>(b.state?.round_kills||0)-(a.state?.round_kills||0)||(b.state?.round_totaldmg||0)-(a.state?.round_totaldmg||0))[0];
  const team=sides.indexOf(player?.team||'');
  const kills=player?.state?.round_kills||0,damage=player?.state?.round_totaldmg||0;
  const badge=scene==='ace'?'Ace':scene==='roundMvp'?'MVP':event?.clutch?'1v'+event.clutch.count:'Clutch';
  const name=caption||player?.name||(scene==='ace'?event?.ace:scene==='clutchWin'?event?.clutch?.name:'')||badge;
  const line=(scene==='clutchWin'?['Clutch won',kills&&count(kills,'kill')]:[kills&&count(kills,'kill'),damage&&damage+' damage']).filter(Boolean).join(', ');
  const picture=player&&players.find(p=>p.steam_id&&p.steam_id===player.steamid)?.picture_url;
  return <section className="moment" style={sideColors(colors[team]||'#acb4c1') as CSSProperties}>
    <Portrait name={name} url={picture} side={sides[team]}/>
    <div><h1 style={{fontSize:fit(name,50,250)}}>{name}</h1>{line&&<p>{line}</p>}</div>
    <strong>{badge}</strong>
  </section>;
}
