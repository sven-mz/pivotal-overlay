import {Fragment,useEffect,useState,type CSSProperties,type ReactNode} from 'react';
import type {CS2Player} from '@/types/gamestate';
import type {MatchMap} from '@/types/catalog';
import type {SceneProps} from '@/director/Scenes';
import type {Profile} from '@/pages/overlay/Camera';
import History from './History';
import KillMap from './KillMap';
import Replay,{Loaded} from './Replay';
import {placeOn} from '@/lib/zones';
import {MapBar,MapImage,MapShot,Series,Veto} from './Maps';
import Portrait from './Portrait';
import Squad from './Squad';
import {useCutouts,type Person} from './cutouts';
import TeamLogo from './TeamLogo';
import {ink} from './ink';
import {mapName,playable} from './maprows';
import {notice} from './callouts';
import {halfOf,swaps,wonBy} from './rounds';
import {bestOf} from './series';
import {clockText,fit,fitAll} from './text';
import './font.css';
import './stage.css';

export type StageProps=Pick<SceneProps,'scene'|'game'|'match'|'maps'|'players'|'settings'> & {
  roster:CS2Player[];
  sides:string[];
  colors:string[];
  scores:number[];
  caption:string;
};
type Entry={id?:string|null;name:string;profile?:Profile;stats?:CS2Player['match_stats']};

/** Counts up once when the scene opens. Later changes show at once. */
function CountUp({value}:{value:number}){
  const [part,setPart]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches?1:0);
  useEffect(()=>{
    const start=performance.now()+500;
    let frame=requestAnimationFrame(function step(now){
      const t=Math.min(1,Math.max(0,(now-start)/700));
      setPart(p=>Math.max(p,1-(1-t)**3));
      if(t<1)frame=requestAnimationFrame(step);
    });
    return ()=>cancelAnimationFrame(frame);
  },[]);
  return <>{Math.round(value*part)}</>;
}

/** One team after the other. Returns to the first team only when the scene is held open. */
function Teams({pages,every,loop}:{pages:ReactNode[];every:number;loop:boolean}){
  const [page,turn]=useState(0);
  useEffect(()=>{
    const timer=setInterval(()=>turn(n=>loop?(n+1)%pages.length:Math.min(n+1,pages.length-1)),every*1000);
    return ()=>clearInterval(timer);
  },[every,loop,pages.length]);
  return pages[page];
}

/** The photo of the best player on the color of the side. One with a background fills its panel. */
function Hero({person}:{person:Person}){
  const cutout=useCutouts([person]);
  return cutout===undefined?<div className="fs-hero"/>:<div className={'fs-hero'+(cutout?'':' photo')}><Portrait {...person}/></div>;
}

/** Size of a name that may take two lines. */
function twoLines(name:string,max:number,width:number){
  const one=fit(name,max,width),word=name.split(/\s+/).reduce((a,b)=>b.length>a.length?b:a);
  return word===name||one>=max*.75?one:Math.min(Math.round(max*.75),fit(word,max,width),Math.floor(width*2*.8/(name.length*.5)));
}

/** Full-screen scenes. Each one leads with the thing viewers want to know at that moment. */
export default function Stage({scene,game,match,maps,players,settings,roster,sides,colors,scores,caption,countdown,winner,featured,form,turn,round}:StageProps&{
  countdown:number;winner:number;featured?:CS2Player;form:SceneProps['form'];turn:{every:number;loop:boolean};
  /** The round chosen for the replay, such as "de_nuke/7". */
  round?:string;
}){
  const names=[match.team1_name,match.team2_name];
  const ids=[match.team1_id,match.team2_id];
  const map=game?.map;
  const current=map?mapName(maps.find(m=>m.map_name===map.name)||{map_name:map.name,map_display_name:''}):'';
  const event=match.tournament_name||'';
  const games=bestOf(match.format),format='Best of '+games;
  const reg=Number(match.max_regulation_rounds)||24,half=Number(match.overtime_rounds_per_side)||3;
  const wins=[1,2].map(t=>maps.filter(m=>m.winner_team===t).length);
  const clock=countdown>0&&<span className="fs-clock">{clockText(countdown)}</span>;
  const logo=(i:number)=><TeamLogo match={match} team={i} settings={settings}/>;
  const profileOf=(p:CS2Player)=>players.find(q=>q.steam_id&&q.steam_id===p.steamid);
  const lineup=(i:number)=>{
    const live=roster.filter(p=>p.team===sides[i]);
    const list:Entry[]=live.length
      ?live.map(p=>({id:p.steamid,name:p.name,profile:profileOf(p),stats:p.match_stats}))
      :players.filter(p=>p.team_id!=null&&p.team_id===ids[i]&&!p.is_coach).map(p=>({id:p.steam_id,name:p.nickname,profile:p}));
    return list;
  };
  const people=(i:number):Person[]=>lineup(i).slice(0,5).map(p=>({name:p.name,url:p.profile?.picture_url,side:sides[i]}));

  /** `tag` hangs from the top edge. It carries the words or the countdown of the Director in scenes without a place for them. */
  const frame=(body:ReactNode,{back,tag=clock,style}:{back?:ReactNode;tag?:ReactNode;style?:CSSProperties}={})=><div className="fs-frame" style={style}>
    {back&&<div className="fs-back">{back}</div>}
    {tag&&<p className="fs-tag">{tag}</p>}
    {body}
  </div>;
  /** The score bar of the HUD at full width. `won` adds the maps each team has won. */
  const score=([a,b]:number[],top:string|false|ReactNode,sub:string,won?:number[])=><header className="fs-score">
    {names.map((name,i)=><div key={i} className="fs-team" style={ink(colors[i])}>{logo(i)}<div><h2 style={{fontSize:twoLines(name,59,400)}}>{name}</h2>
      {won&&games>1&&<span className="fs-pips">{Array.from({length:Math.floor(games/2)+1},(_,k)=><i key={k} className={k<won[i]?'on':''}/>)}</span>}</div></div>)}
    <b style={ink(colors[0])}>{a}</b>
    <div className="fs-mid">{typeof top==='string'?<h1 style={{fontSize:fit(top,63,270)}}>{top}</h1>:<strong>{top}</strong>}<small style={{fontSize:fit(sub,29,290)}}>{sub}</small></div>
    <b style={ink(colors[1])}>{b}</b>
  </header>;
  /** Both teams with what viewers wait for between them. */
  const faceoff=(title:string,timer:ReactNode=clock)=><div className="fs-field fs-faceoff">
    {names.map((name,i)=><section key={i} style={ink(colors[i],i*2)}>{logo(i)}<h2 style={{fontSize:twoLines(name,107,570)}}>{name}</h2></section>)}
    <div style={ink(undefined,1)}>
      <div>{timer?<><h1 style={{fontSize:twoLines(title,55,340)}}>{title}</h1><strong style={{fontSize:fit(clockText(countdown),169,375)}}>{timer}</strong></>:
        <h1 style={{fontSize:twoLines(title,92,340)}}>{title}</h1>}</div>
      <p>{event&&<b style={{fontSize:twoLines(event,52,350)}}>{event}</b>}<small>{format}</small></p>
    </div>
  </div>;
  /** For scenes that still wait for what they show. */
  const waiting=(title:string)=>frame(faceoff(title,false));
  const tables=()=>{
    const stats=game?.stats;
    return <div className={'fs-tables'+(stats?'':' plain')}>{names.map((name,i)=>{
      const rows=lineup(i).sort((a,b)=>(b.stats?.kills||0)-(a.stats?.kills||0)||(a.stats?.deaths||0)-(b.stats?.deaths||0)).slice(0,5);
      const sizes=fitAll(rows.map(p=>p.name),59,stats?330:440);
      return <section key={i} aria-label={name} style={ink(colors[i])}>
        <header><span>{current}</span><span>Kills</span>{!stats&&<span>Assists</span>}<span>Deaths</span>{stats&&<><span>ADR</span><span>KAST</span></>}</header>
        {rows.map((p,j)=>{
          const s=stats?.[p.id||''];
          return <div key={p.id||j} style={ink(undefined,j)}><b style={{fontSize:sizes[j]}}>{p.name}</b><span>{p.stats?.kills??'-'}</span>{!stats&&<span>{p.stats?.assists??'-'}</span>}<span>{p.stats?.deaths??'-'}</span>
            {stats&&<><span>{s?.adr??'-'}</span><span>{s?.kast!=null?s.kast+'%':'-'}</span></>}</div>;
        })}
        {!rows.length&&<p className="fs-empty">Awaiting players</p>}
      </section>;
    })}</div>;
  };
  const strips={game,match,maps,settings,colors,scores};

  switch(scene){
    case 'starting':return frame(faceoff(caption||'Starting soon'),{tag:null});
    case 'next':return frame(faceoff(caption||'Next match'),{tag:null});
    case 'teams':return <Teams {...turn} pages={names.map((name,i)=>{
      const list=people(i);
      return <Fragment key={i}>{frame(<div className="fs-field fs-stage">{list.length?<Squad word={name} logo={logo(i)} people={list}/>:
        <div className="fs-none">{logo(i)}<h1 style={{fontSize:fit(name,184,1560)}}>{name}</h1><p>Awaiting lineup</p></div>}</div>,{tag:(caption||clock)&&<>{caption} {clock}</>,style:ink(colors[i])})}</Fragment>;
    })}/>;
    case 'veto':return frame(<div className="fs-field"><header className="fs-title"><h1>{caption||'Map veto'}</h1><p>{event&&<b>{event}</b>}{format}</p></header><Veto key={String(match.id)} {...strips}/></div>);
    case 'loading':{
      const order=playable(maps);
      const row=order.find(m=>m.map_name===map?.name)||(map?undefined:order.find(m=>m.status!=='completed'));
      const title=row?mapName(row):current||'Awaiting map',small=caption||(row?'Map '+(order.indexOf(row)+1)+' of '+games:'');
      // Only the map: the score and the sides are shown in every other scene.
      return frame(<div className="fs-plates" key={title}>
        {small&&<p style={{fontSize:fit(small,70,1600)}}>{small}</p>}
        <h1 style={{fontSize:fit(title,313,1600)}}>{title}</h1>
      </div>,{back:row&&<MapShot key={row.map_name} map={row} cover/>});
    }
    case 'break':{
      const stop=game?.map?.phase==='intermission'||/^(paused|technical)/.test(game?.phase_countdowns?.phase??'')?notice(game!,reg,half)?.name:undefined;
      // After the last map the break is the overview of a finished series, not a pause.
      const over=game?.map?.phase==='gameover'&&game.result?.status==='completed';
      const title=caption||stop||(over?'Final':'Intermission');
      return frame(<div className="fs-field">{score(games>1||!map?wins:scores,clock||title,clock&&(caption||stop)||format)}<Series {...strips}/></div>,{tag:null});
    }
    case 'history':{
      if(!game?.map||game.map.phase==='warmup')return waiting(caption||'Awaiting rounds');
      const played=map!.team_ct.score+map!.team_t.score;
      const row=maps.find(m=>m.map_name===map!.name);
      // Until the side is known, look back from the one team 1 plays now. In a break that is still the old one.
      const turned=swaps(['gameover','intermission'].includes(map!.phase)?played-1:played,reg,half)%2===1;
      const startedAs=row?.team1_started_as==='T'||row?.team1_started_as==='CT'?row.team1_started_as:(sides[0]==='T')!==turned?'T':'CT';
      return frame(<div className="fs-field">{score(scores,current,caption||'Round history',wins)}
        <History key={map!.name+(played===0)} game={game} startedAs={startedAs} reg={reg} half={half} logos={[logo(0),logo(1)]} sideInks={{CT:ink(settings.ct_color),T:ink(settings.t_color)}}/></div>);
    }
    case 'killMap':{
      const row=maps.find(m=>m.map_name===map?.name),over=map?.phase==='gameover';
      const part=map&&halfOf(map.team_ct.score+map.team_t.score,reg,half);
      // After the last round the whole map counts, before that the half that was played last.
      const kills=(game?.kills??[]).filter(([n])=>over||part&&n>=part.from&&n<=part.to);
      if(!kills.length||!row?.map_radar_url||row.map_pos_x==null||row.map_pos_y==null||!row.map_scale)return waiting(caption||'Awaiting kills');
      return frame(<div className="fs-field">{score(scores,current,caption||'Kill map'+(over?'':', '+part!.name),wins)}
        <KillMap key={map!.name} kills={kills} map={row as MatchMap} theme={settings.radar_theme} colors={colors}/></div>);
    }
    case 'replay':{
      const [name=map?.name,n=game?.replay]=round?round.split('/'):[];
      const row=maps.find(m=>m.map_name===name),there=name===map?.name;
      return <Loaded match={String(match.id)} map={name} n={Number(n)||undefined} film={round?undefined:game?.film}>{film=>
        !film||!row||!placeOn(row)?waiting(caption||'Awaiting a replay')
          :frame(<div className="fs-field">{score(there||!row?scores:[row.team1_score,row.team2_score],row?mapName(row):current,caption||'Replay',wins)}
            <Replay key={film.map+film.n} round={film} map={row as MatchMap} theme={settings.radar_theme} colors={colors} names={names as string[]} seconds={turn.every*2} loop={turn.loop}/></div>)}</Loaded>;
    }
    // Only in a break. While the game is in the picture, the scoreboard is a part of the HUD.
    case 'scoreboard':return frame(<div className="fs-field">{score(scores,caption||game&&notice(game,reg,half)?.name||'Halftime',current,wins)}{tables()}</div>);
    case 'results':{
      if(map?.phase!=='gameover')return waiting(caption||'Awaiting final score');
      const series=games>1?game?.result:undefined,over=series?.status==='completed',won=game&&names[sides.indexOf(wonBy(game)??'')];
      return frame(<div className="fs-field">
        {score(games<2?scores:series?[series.wins1,series.wins2]:wins,games<2||over?'Final':'Series',caption||(games>1?format:current))}{games>1&&<MapBar {...strips}/>}{tables()}</div>,{tag:won?<>Map won, {won}</>:clock});
    }
    case 'champion':{
      if(winner<0)return waiting(caption||'Awaiting the winner');
      const list=people(winner),note=caption||event;
      return frame(<div className="fs-champion">
        {list.length>0?<Squad named={false} word="Champions" people={list}/>:<header className="fs-word"><h1 style={{fontSize:410}}>Champions</h1></header>}
        <div className="fs-winner">{logo(winner)}<h2 style={{fontSize:fit(names[winner],124,note?1050:1600)}}>{names[winner]}</h2>{note&&<p style={{fontSize:twoLines(note,64,520)}}>{note}</p>}</div></div>,{style:ink(colors[winner])});
    }
    // Says nothing about the match, because its numbers may be old.
    case 'issues':{
      const row=maps.find(m=>m.map_name===map?.name&&m.map_radar_url)||maps.find(m=>m.map_radar_url),title=caption||'Technical issues';
      return frame(<div className="fs-plates fs-issues"><h1 style={{fontSize:fit(title,300,1600)}}>{title}</h1><p>We’ll be right back</p></div>,{back:row&&<MapImage map={row} cover/>});
    }
    // Only the goodbye: the result has had its own scenes.
    case 'end':{
      const row=maps.find(m=>m.map_name===map?.name&&m.map_radar_url)||maps.find(m=>m.map_radar_url);
      return frame(<div className="fs-plates fs-end">
        {caption?<h1 style={{fontSize:fit(caption,300,1600)}}>{caption}</h1>:<h1 aria-label="Thanks for watching"><span>Thanks for</span><span>watching</span></h1>}
      </div>,{back:row&&<MapImage map={row} cover/>});
    }
  }

  // The best player of the map.
  const player=featured,profile=player&&profileOf(player),name=profile?.nickname||player?.name;
  if(!player||!name)return waiting(caption||'Awaiting MVP');
  const team=sides.indexOf(player.team);
  const stats=player.match_stats,live=game?.stats?.[player.steamid],past=form[profile?.steam_id||player.steamid||''];
  const numbers:[string,ReactNode][]=stats?[['Kills',<CountUp value={stats.kills}/>],
    ...(live?.adr!=null?[['ADR',<CountUp value={live.adr}/>]]:[['Deaths',<CountUp value={stats.deaths}/>]]) as [string,ReactNode][],
    ...(live?.kast!=null?[['KAST',<><CountUp value={live.kast}/>%</>]]:[['MVPs',<CountUp value={stats.mvps}/>]]) as [string,ReactNode][]]:
    past?[['K/D',past.kd.toFixed(2)],...(past.adr!=null?[['ADR',past.adr]]:[]) as [string,ReactNode][],...(past.kast!=null?[['KAST',past.kast+'%']]:[]) as [string,ReactNode][]]:[];
  return frame(<div className="fs-field fs-mvp" key={player.steamid}>
    <Hero person={{name,url:profile?.picture_url,side:sides[team]}}/>
    <section>
      <header><b>{caption||'Map MVP'}</b><span>{current}</span></header>
      <h1 style={{fontSize:fit(name,368,900)}}>{name}</h1>
      <h2>{team>=0&&<>{logo(team)}{names[team]}</>}</h2>
    </section>
    {numbers.length>0&&<dl>{numbers.map(([k,v],i)=><div key={k} style={ink(undefined,i)}><dd>{v}</dd><dt>{k}</dt></div>)}</dl>}
  </div>,{style:ink(colors[team]||colors[0])});
}
