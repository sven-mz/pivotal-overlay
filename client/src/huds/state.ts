import type {CS2GameState} from '../types/gamestate.ts';
import type {Match,MatchMap,Player} from '../types/catalog.ts';
import type {Clutch,Program,Scene} from '../director/program.ts';
import type {Kill} from '../hooks/useKillFeed.ts';
import {parseServerDate} from '../lib/dates.ts';
import {getLogoFilter,getLogoUrl,tintFilter} from '../utils/overlay.ts';
import {callout,disconnected,notice} from './pivotal-one/callouts.ts';

type Value=string|number|boolean;
export type PanelInput={type:'text'|'image'|'color'|'number'|'checkbox'|'select';name:string;label:string;value:Value;values?:{name:string;label:string}[]};
export type PanelGroup={name:string;label:string;inputs:PanelInput[]};
export type PanelConfig=Record<string,Record<string,Value>>;
/** A HUD as the server lists it. `template` is false for Pivotal One, which is part of this client. */
export type Hud={id:number;name:string;component:string;settings:string;blocks_json?:string;available:number;ct_color:string|null;t_color:string|null;hidden:string[];template:boolean;/** The live matches that show it. */live?:string|null;version:string;author:string;
  scenes:string[];radar:{left:number;top:number;size:number}|null;killfeed:{right:number;top:number}|null;panel:PanelGroup[];config:PanelConfig};

type Source={assets:string;scene:Scene;transition:string;now:number;game:CS2GameState|null;match:Match;maps:MatchMap[];players:Player[];kills:Kill[];
  focus:Clutch|null;program:Program;settings:Record<string,string>;config:PanelConfig};

/** What a template receives. Templates of other people rely on it: add fields, but never rename or remove one.
    The types for them are in huds/starter/pivotal-hud.d.ts. */
export function hudState({assets,scene,transition,now,game,match,maps,players,kills,focus,program,settings,config}:Source){
  const url=(path?:string|null)=>path?/^https?:/.test(path)?path:assets+path:'';
  const people=players.map(p=>({id:p.id,nickname:p.nickname,firstName:p.first_name||'',lastName:p.last_name||'',country:p.country||'',
    steamId:p.steam_id||'',teamId:p.team_id??null,coach:!!p.is_coach,picture:url(p.picture_url),camera:p.camera_url||''}));
  const profiles=new Map(people.filter(p=>p.steamId).map(p=>[p.steamId,p]));
  const ingame=Object.entries(game?.allplayers||{}).filter(([,p])=>p.state).map(([id,p])=>({...p,steamid:p.steamid||id}));
  const wins=[1,2].map(n=>maps.filter(m=>m.winner_team===n).length);
  const rules={reg:match.max_regulation_rounds||24,half:match.overtime_rounds_per_side||3,format:match.format,wins};
  const teams=[0,1].map(i=>{
    const side:'CT'|'T'=(game?.team1Side==='T')!==Boolean(i)?'T':'CT';
    const stats=side==='CT'?game?.map?.team_ct:game?.map?.team_t;
    const logo=program.hidden.includes('logos')?'':(i?match.team2_logo_url:match.team1_logo_url)||'';
    return {id:i?match.team2_id:match.team1_id,name:i?match.team2_name:match.team1_name,shortName:(i?match.team2_short_name:match.team1_short_name)||'',
      logo:url(getLogoUrl(logo)),logoFilter:tintFilter(settings.team_logo_color)||getLogoFilter(logo)||'',side,color:side==='CT'?settings.ct_color:settings.t_color,
      score:stats?.score??0,mapsWon:wins[i],timeouts:stats?.timeouts_remaining??0,lossStreak:stats?.consecutive_round_losses??0,
      callout:game?.map&&!program.hidden.includes('callouts')?callout(game,side,i,rules,now)||'':'',
      players:ingame.filter(p=>p.team===side).sort((a,b)=>(a.observer_slot||10)-(b.observer_slot||10)).slice(0,5)
        .map(p=>({...p,profile:profiles.get(p.steamid)??null}))};
  });
  const stop=game&&!program.hidden.includes('callouts')?notice(game,rules.reg,rules.half):undefined;
  const gone=game&&!program.hidden.includes('callouts')?disconnected(game,now):undefined;
  return {api:1,assets,scene,transition,game,teams,notice:stop?{name:stop.name,detail:stop.detail||''}:null,disconnected:gone??null,
    match:{id:match.id??'',format:match.format,tournament:match.tournament_name||'',stage:'',organizer:'',
      startsAt:match.match_date?parseServerDate(match.match_date).toISOString():null,regulationRounds:rules.reg,overtimeRoundsPerSide:rules.half},
    maps:maps.filter(m=>m.map_name).map(m=>({name:m.map_name,displayName:m.map_display_name||m.map_name,veto:m.veto_type,vetoTeam:m.veto_team,
      status:m.status,winner:m.winner_team,score:[m.team1_score,m.team2_score],current:m.map_name===game?.map?.name})),
    players:people,kills,
    clutch:focus&&{duel:focus.duel,label:focus.label,solo:focus.solo?.steamid??null},
    program:{title:program.scene===scene?program.title:'',player:program.player,takenAt:program.takenAt,seconds:program.seconds,cameras:program.cameras,hidden:program.hidden},
    config:Object.fromEntries(Object.entries(config).map(([group,values])=>[group,
      Object.fromEntries(Object.entries(values).map(([k,v])=>[k,typeof v==='string'&&/^\/images\//.test(v)?url(v):v]))]))};
}
export type HudState=ReturnType<typeof hudState>;
