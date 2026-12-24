import type {CSSProperties} from 'react';
import type {Profile} from '@/pages/overlay/Camera';
import type {Form} from '@/types/gamestate';
import type {StageProps} from './Stage';
import Portrait from './Portrait';
import {fit} from './text';
import {sideColors} from './mint';
import './font.css';
import './one.css';
import './ingame.css';

/** One player above the running game: the one chosen in the Director, otherwise the featured one. */
export default function PlayerCard({game,match,players,roster,sides,colors,caption,selected,featured,form}:StageProps&{selected?:Profile;featured?:string;form:Form}){
  const player=selected?roster.find(p=>selected.steam_id&&p.steamid===selected.steam_id):roster.find(p=>p.steamid===featured);
  const id=player?.steamid||selected?.steam_id||'';
  const profile=selected||players.find(p=>p.steam_id&&p.steam_id===id);
  const name=profile?.nickname||player?.name;
  if(!name)return null;
  const team=player?sides.indexOf(player.team):[match.team1_id,match.team2_id].findIndex(t=>t!=null&&t===profile?.team_id);
  const live=game?.stats?.[id],past=form[id],m=player?.match_stats;
  const now=m&&[['Kills',m.kills],['Deaths',m.deaths],['Assists',m.assists],['ADR',live?.adr],['KAST',live?.kast]];
  const before=past&&[['K/D',past.kd.toFixed(2)],['ADR',past.adr],['KAST',past.kast]];
  const rows=(now||before||[]).filter(([,v])=>v!=null);
  return <section key={id||name} className="pc" style={sideColors(colors[team]||'#acb4c1') as CSSProperties}>
    <Portrait name={name} url={profile?.picture_url} side={sides[team]}/>
    <div className="pc-name"><span>{caption||[match.team1_name,match.team2_name][team]}</span><h1 style={{fontSize:fit(name,48,235)}}>{name}</h1><p>{now?'This map':before?'This event':''}</p></div>
    <dl>{rows.map(([k,v])=><div key={k} className={k==='KAST'?'percent':undefined}><dt>{k}</dt><dd>{v}{k==='KAST'&&<small>%</small>}</dd></div>)}</dl>
  </section>;
}
