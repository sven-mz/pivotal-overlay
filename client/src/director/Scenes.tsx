import type {ComponentType,ReactNode} from 'react';
import {imageUrl} from '@/config';
import type {CS2GameState,Form} from '@/types/gamestate';
import type {HudProps} from '@/huds/registry';
import type {Profile} from '@/pages/overlay/Camera';
import {cardPlayer,isLate,ruleFor,runText,startsIn} from './automation';
import {awaitsGame,covers,moments,scenes,type Program,type Scene} from './program';
import './scenes.css';
import Moment from '../huds/pivotal-one/Moment';
import Stage from '../huds/pivotal-one/Stage';
import {MapShot} from '../huds/pivotal-one/Maps';
import Scoreboard from '../huds/pivotal-one/Scoreboard';
import PlayerCard from '../huds/pivotal-one/PlayerCard';
import Linger from '@/components/overlay/Linger';

export type MapRow={id:number;map_name:string;map_display_name:string;veto_type:string;veto_team:number;winner_team:number;team1_score:number;team2_score:number;status:string;
  team1_started_as?:string;map_radar_url?:string;map_radar_lower_url?:string|null;map_pos_x?:number|null;map_pos_y?:number|null;map_scale?:number|null;map_threshold?:number|null};
export type SceneProps={focus?:"duel"|"clutch";scene:Scene;game:CS2GameState|null;match:HudProps['match'];program:Program;maps:MapRow[];players:Profile[];now:number;settings:Record<string,string>;
  /** Numbers of the players in this event. */
  form:Form;children?:ReactNode};
const custom=import.meta.glob<ComponentType<SceneProps>>('../huds/*/scenes/*.tsx',{eager:true,import:'default'});

export function SceneView(props:SceneProps){
  const {scene,game,match,maps,players,program,now,settings,children}=props;
  const slug=String(match.hud_component||'pivotal-one');
  const Override=(scene==='game'&&props.focus&&custom['../huds/'+slug+'/scenes/'+props.focus+'.tsx'])||custom['../huds/'+slug+'/scenes/'+scene+'.tsx'];
  if(Override)return <Override {...props}/>;
  // Without data the parts of the HUD wait like the HUD itself. A full-screen stand-in would be a scene nobody chose.
  if(scene==='game'||scene==='economy'||scene==='bomb'||awaitsGame(scene,program,game)||(scene==='results'&&slug!=='pivotal-one'&&game?.map?.phase==='gameover'))return <>{children}<Linger/></>;
  const names=[match.team1_name,match.team2_name];
  const sides=[game?.team1Side||'CT',game?.team1Side==='T'?'CT':'T'];
  const colors=sides.map(s=>s==='CT'?settings.ct_color:settings.t_color);
  const list=Object.entries(game?.allplayers||{}).map(([id,p])=>({...p,steamid:p.steamid||id}));
  const win=game?.round?.win_team;
  const scores=game?.map ? sides.map(s=>s==='CT'?game.map!.team_ct.score:game.map!.team_t.score):[0,0];
  const ranked=[...list].sort((a,b)=>scene==='roundMvp'?(b.state?.round_kills||0)-(a.state?.round_kills||0):
    (b.match_stats?.mvps||0)-(a.match_stats?.mvps||0)||(b.match_stats?.kills||0)-(a.match_stats?.kills||0));
  const best=ranked[0];
  const selected=players.find(p=>String(p.id)===program.player);
  const winner=names[sides.indexOf(win||'')];
  const countdown=program.seconds?Math.max(0,program.seconds-Math.floor((now-program.takenAt)/1000)):scene==='starting'?startsIn({match_date:match.match_date as string|null|undefined},now):Math.ceil(Number(game?.phase_countdowns?.phase_ends_in||0));
  const lead:Partial<Record<Scene,string>>={
    ace:game?.events?.ace,clutchWin:game?.events?.clutch?.name,round:winner,
    mvp:best?.name,roundMvp:best?.name,
    // Other HUDs have no picture of the rounds, so they show the score.
    history:game?.map?`${names[0]}   ${scores.join(' – ')}   ${names[1]}`:undefined,
    champion:game?.result?.status==='completed' && game.result.wins1!==game.result.wins2?names[game.result.wins1>game.result.wins2?0:1]:undefined,
    loading:maps.find(m=>m.map_name===game?.map?.name)?.map_display_name || game?.map?.name?.replace(/^de_/,'') || maps.find(m=>m.status!=='completed'&&m.veto_type!=='ban')?.map_display_name,
    results:'Awaiting final score',
  };
  const lower=moments.includes(scene);
  const late=scene==='starting'&&!countdown&&isLate({match_date:match.match_date as string|null|undefined},now);
  const caption=(program.scene===scene?program.title:'')||(late?'Starting shortly':'');
  const shared={scene,game,match,maps,players,settings,sides,colors,scores,caption,roster:list};
  // These two leave the picture visible and look the same in every HUD. In a break the scoreboard covers it.
  const full=covers(scene,game);
  if(scene==='scoreboard'&&!full)return <>{children}<Linger><Scoreboard {...shared}/></Linger></>;
  if(scene==='playerCard'){
    // A player without a profile is named by Steam ID.
    const byHand=program.scene===scene,named=game?.allplayers?.[program.player]?program.player:game?.player?.steamid;
    return <>{children}<Linger><PlayerCard {...shared} caption={byHand?caption:runText(game)} selected={selected} featured={byHand?named:cardPlayer(game,Number(match?.max_regulation_rounds)||24,Number(match?.overtime_rounds_per_side)||3)} form={props.form}/></Linger></>;
  }
  const timed=!!(program.seconds && program.scene===scene||scene==='starting') && countdown>0;
  // Without their map these scenes say nothing, so every HUD gets the full picture.
  if(slug==='pivotal-one'||scene==='scoreboard'||scene==='killMap'||scene==='replay'){
    const held=program.scene===scene;
    const own=held&&program.seconds||program.planned;
    // One that stays until it is released or its moment ends starts again.
    const turn={every:Math.max(3,(own||ruleFor(program,scene).duration||12)/2),loop:!own&&(held||program.planned===0)};
    if(moments.includes(scene))return <>{children}<Linger><Moment key={scene} {...shared}/></Linger></>;
    // The logos are drawn by the sponsor slot. Behind them is a map of the series.
    if(scene==='sponsor'){
      const map=maps.find(m=>m.map_name===game?.map?.name)||maps.find(m=>m.map_name&&m.veto_type!=='ban');
      return <div className="piv-scene fs" data-scene={scene}>{map&&<div className="fs-back"><MapShot map={map} cover/></div>}</div>;
    }
    return <div className="piv-scene fs" data-scene={scene}>
      <Stage {...shared} countdown={timed?countdown:0} winner={names.indexOf(lead.champion||'')}
        featured={best} form={props.form} turn={turn} round={held?program.round:undefined}/>
    </div>;
  }

  // Plain layout for other HUDs, and for the few scenes without their own design.
  const grid=scene==='teams';
  const intro=['starting','next','break'].includes(scene);
  // Leave the scene name out of the top line when it is already the headline.
  const titled=scene!=='sponsor' && !caption && !lead[scene];
  return <>{lower&&children}<div className={'piv-scene'+(lower?' lower':'')+(scene==='sponsor'?' sponsor':'')}>
    <small>{scene==='sponsor'?'Presented by':[match.tournament_name,!titled&&scenes[scene]].filter(Boolean).join(' / ')}</small>
    {scene!=='sponsor'&&<h1>{caption||lead[scene]||(intro?names.join('   vs   '):scenes[scene])}</h1>}
    {(scene==='mvp'||scene==='roundMvp') && best && <strong>{scene==='mvp'?best.match_stats?.kills:best.state?.round_kills} kills</strong>}
    {scene==='clutchWin'&&game?.events?.clutch&&<strong>1 vs {game.events.clutch.count}</strong>}
    {grid&&<section>{names.map((name,i)=>{
      const roster=list.filter(p=>p.team===sides[i]);
      const profiles=players.filter(p=>p.team_id===match['team'+(i+1)+'_id']&&!p.is_coach||roster.some(r=>r.steamid===p.steam_id));
      return <article key={i}>
        <strong>{name} {game?.map?scores[i]:''}</strong>
        {roster.length?roster.slice(0,5).map(p=><div key={p.steamid}><span>{p.name}</span><b>{(p.match_stats?.kills??'-')+' K / '+(p.match_stats?.deaths??'-')+' D'}</b></div>):
        profiles.slice(0,5).map(p=><div key={p.id}>{p.picture_url&&<img className="size-12 rounded" src={imageUrl(p.picture_url)} alt=""/>}{p.nickname}</div>)}
      </article>;
    })}</section>}
    {['break','veto'].includes(scene)&&<article>{maps.filter(m=>m.map_name&&(scene==='veto'||m.veto_type!=='ban')).slice(0,9).map(m=>
      <div key={m.id}><span>{m.map_display_name||m.map_name}</span><b>{scene==='veto'?[names[m.veto_team-1],m.veto_type].filter(Boolean).join(' / '):m.status==='upcoming'?'Upcoming':m.team1_score+' - '+m.team2_score}</b></div>)}</article>}
    {!lower && timed?<strong className="scene-clock">{Math.floor(countdown/60)}:{String(countdown%60).padStart(2,'0')}</strong>:null}
  </div></>;
}
