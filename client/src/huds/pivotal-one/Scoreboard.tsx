import type {CSSProperties} from 'react';
import type {StageProps} from './Stage';
import Portrait from './Portrait';
import {fit} from './text';
import {sideColors} from './mint';
import './font.css';
import './one.css';
import './ingame.css';

/** Both teams above the running game, below the score, which stays in view and names the teams and the break. */
export default function Scoreboard({game,match,players,roster,sides,colors,caption}:StageProps){
  const stats=game?.stats;
  const teams=[match.team1_name,match.team2_name].map((name,i)=>({name,color:colors[i],
    rows:roster.filter(p=>p.team===sides[i]).slice(0,5).sort((a,b)=>(b.match_stats?.kills||0)-(a.match_stats?.kills||0)||(a.match_stats?.deaths||0)-(b.match_stats?.deaths||0))}));
  const all=teams.flatMap(t=>t.rows);
  const adr=(id:string)=>stats?.[id]?.adr??undefined;
  // All bars share one scale, so both teams can be compared.
  const scale=Math.max(100,...all.map(p=>adr(p.steamid)??0));
  const value=(id:string,kills=0)=>(adr(id)??0)*1000+kills;
  const best=[...all].sort((a,b)=>value(b.steamid,b.match_stats?.kills)-value(a.steamid,a.match_stats?.kills))[0];
  const noted=best&&value(best.steamid,best.match_stats?.kills)>0?best.steamid:'';
  return <section className="sb" aria-label="Scoreboard">
    {caption&&<h1>{caption}</h1>}
    <div className="sb-teams">{teams.map((t,i)=><div key={i} role="group" aria-label={t.name} style={sideColors(t.color) as CSSProperties}>
      <header><span/><span/><span>K</span><span>D</span><span>A</span><span>Duels</span><span>ADR</span></header>
      {t.rows.map((p,j)=>{
        const s=stats?.[p.steamid],m=p.match_stats;
        return <div key={p.steamid} className={p.steamid===noted?'best':''} style={{'--i':j} as CSSProperties}>
          <Portrait name={p.name} url={players.find(v=>v.steam_id&&v.steam_id===p.steamid)?.picture_url} side={p.team}/>
          <b style={{fontSize:Math.max(20,fit(p.name||'',30,190))}}>{p.name}</b><span>{m?.kills??'-'}</span><span>{m?.deaths??'-'}</span><span>{m?.assists??'-'}</span>
          <span>{s?.duels[1]?s.duels.join('/'):'-'}</span><strong>{s?.adr??'-'}</strong>
          <i style={{width:(adr(p.steamid)??0)/scale*100+'%'}}/>
        </div>;
      })}
      {!t.rows.length&&<p>Awaiting players</p>}
    </div>)}</div>
  </section>;
}
