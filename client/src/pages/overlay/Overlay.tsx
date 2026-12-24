import {simulationDuration, simulationFrame, simulationRound as simulationStart} from '@/huds/pivotal-one/timeline';
import {readThemes} from '@/components/overlay/radarTheme';
import {SERVER_URL} from '@/config';
import {demoGame, sampleReplay, simulationLayer, simulationMaps, simulationGame} from '@/huds/pivotal-one/simulation';
import type {Match,MatchMap,Player} from '@/types/catalog';
import {matchPortraits} from '@/director/roster';
import {SceneView} from '@/director/Scenes';
import {tintFilter} from '@/utils/overlay';
import SponsorSlot from '@/director/SponsorSlot';
import {sponsorsOn,type Sponsor} from '@/director/sponsors';
import type {Form,Starts} from '@/types/gamestate';
import {cardPlayer,useClock,useScene} from '@/director/automation';
import {shownNow,withHud,gameScenes,covers,sceneNamed} from '@/director/program';
import type {Calibration} from './Camera';
import { detectClutch,forCue,onAir } from '@/director/program';
import Results from './Results';
import SimulationPlayer from './SimulationPlayer';
import {retry} from '@/lib/retry';
import api from '@/services/api';
import PivotalOne from '@/huds/pivotal-one';
import TemplateHud from '@/huds/TemplateHud';
import {hudState,type Hud} from '@/huds/state';
import {sampleForm,sampleGame,sampleKills,sampleMaps,sampleProfiles,sampleStarts,sampleTeams} from '@/huds/pivotal-one/sample';

import { useState, useEffect, useCallback, useMemo, type CSSProperties, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import Boundary from '../../components/Boundary';
import { useGameState } from '../../hooks/useGameState';
import { matchesApi, matchMapsApi, playersApi } from '../../services/api';

const monitor = window.self !== window.top && new URLSearchParams(location.search).has('monitor');
const query=new URLSearchParams(location.search);
const layer=simulationLayer(query.get('map'));
const simulationBackdrop = layer === 'de_dust2' ? '/pivotal-preview.jpg'
  : SERVER_URL+'/images/map_screenshots/'+layer.replace(/_lower$/, '')+'.jpg';
const staged=monitor?sceneNamed(query.get('cue')):undefined;
// Lets a developer preview a template straight from their own server on this PC.
// A link can start the simulation at a given second.
const start=Math.max(0,Math.floor(Number(query.get('t'))||0))%simulationDuration;
const dev=/^\d{2,5}$/.exec(query.get('dev')||'')?.[0];
const BASE_WIDTH = 1920;
const BASE_HEIGHT = 1080;

/** Fades in once. Later scene changes inside the same layer leave it alone. */
function Layer({transition,children}:{transition:string;children:ReactNode}){
  const [fade]=useState(transition==='fade');
  return <div className={fade?'piv-fade':''} data-transition={transition}>{children}</div>;
}

type Props={id?:string;shown?:boolean;/** On the fixed OBS link, which goes from match to match. */follows?:boolean};
// Viewers see the game without graphics until it works again, never an error.
const fault=monitor||location.pathname.startsWith('/preview')?<div className="grid h-screen w-screen place-items-center bg-gray-900 text-xl font-medium text-white/60">The overlay has a fault. Trying again.</div>
  :<div className="broadcast-overlay h-screen" style={{background:'transparent'}}/>;
export default function Overlay(props:Props) {
  return <Boundary fallback={fault}><Picture {...props}/></Boundary>;
}

/** `shown` is false while the overlay loads out of sight. Sponsors get no airtime then. */
function Picture({id,shown=true,follows=false}:Props) {
  const {matchId:linked,hudId,mode} = useParams();
  const matchId=id??linked;
  const [tick,setTick]=useState(start);
  const [paused,setPaused]=useState(false);
  const simulating=!!hudId&&mode==='simulation';
  const frame=hudId && mode==='simulation' ? simulationFrame(tick) : undefined;
  const preview=staged || frame?.scene || (hudId?sceneNamed(mode):undefined);
  const live = useGameState(matchId,monitor?'monitor':'output',follows);
  const [radarTheme, setRadarTheme] = useState('');
  useEffect(() => {
    return retry(() => api.get('/settings'), ({data}) => {
      const themes = readThemes(data.radar_theme || data.mirage_theme);
      setRadarTheme(JSON.stringify(themes.palettes[themes.active]));
    }, () => console.warn('Using last available radar theme'));
  }, [live.revision]);
  useEffect(()=>{
    if(!simulating || paused) return;
    // Restarts on every tick, so a jump gets its full first second.
    const timer=window.setTimeout(()=>setTick(t=>(t+1)%simulationDuration),1000);
    return ()=>window.clearTimeout(timer);
  },[simulating,paused,tick]);
  const demo=useMemo(()=>{
    if(hudId && mode==='replay') return {...sampleGame(mode),film:sampleReplay('de_mirage')};
    if(!hudId || mode!=='simulation') return sampleGame(mode);
    return simulationGame(layer,tick);
  },[hudId,mode,tick]);
  const [profiles, setPlayers] = useState<Player[]>([]);
  const [matchData, setMatchData] = useState<Match|null>(null);
  const [savedMaps, setMatchMaps] = useState<MatchMap[]>([]);
  // Only the preview of the Director, and only once the server had time to send real data.
  const [waited,wait]=useState(false);
  const empty=!!staged&&gameScenes.includes(staged)&&live.isConnected&&!live.gameState?.map;
  useEffect(()=>{
    if(!empty)return;
    const timer=window.setTimeout(()=>wait(true),800);
    return ()=>{window.clearTimeout(timer);wait(false);};
  },[empty]);
  const invented=useMemo(()=>empty&&waited&&matchData?demoGame(staged!,matchData,profiles,savedMaps):null,[empty,waited,profiles,matchData,savedMaps]);
  const gameState = hudId ? demo : invented?.game ?? live.gameState;
  const kills = hudId ? sampleKills(demo) : invented ? sampleKills(invented.game) : live.kills;
  const situation = detectClutch(gameState);
  const focus = situation && onAir(live.program,situation) ? situation : null;
  const [hud,setHud]=useState<Hud|null>(null);
  const [sponsors,setSponsors]=useState<Sponsor[]>();
  const [previewStart]=useState(Date.now);
  // Without a sponsor the scene would go out empty, so the show carries on as if it was not taken.
  const unsponsored=live.program.scene==='sponsor'&&!!sponsors&&!sponsorsOn(sponsors,'sponsor',live.program.sponsor).length;
  // The preview of a layer shows it for as long as it is selected.
  const part=preview&&query.get('layer')||'',at=useClock();
  const lit=[shownNow(live.program,at),part].filter(Boolean).join();
  const base=useMemo(()=>{
    const p=withHud(live.program,matchData,lit);
    return part?{...p,shown:{...p.shown,[part]:Infinity}}:p;
  },[live.program,matchData,lit,part]);
  const chosen=useMemo(()=>preview?{...base,scene:preview,clear:false,title:query.get('title')||'',player:query.get('player')||'',round:query.get('round')||'',seconds:Number(query.get('seconds'))||0,sponsor:Number(query.get('sponsor'))||0,takenAt:previewStart}:unsponsored?{...base,scene:null}:base,[base,preview,previewStart,unsponsored]);
  const {scene,item,manual,now,transition,stale}=useScene(gameState,chosen,matchData,preview);
  const cued=preview||manual?chosen:forCue(chosen,item);
  // On its own the player card picks its player itself, not the one last chosen by hand.
  const featured=scene==='playerCard'&&cued.scene!==scene?cardPlayer(gameState,matchData?.max_regulation_rounds||24,matchData?.overtime_rounds_per_side||3):undefined;
  const program=featured?{...cued,player:String(profiles.find(p=>p.steam_id===featured)?.id??'')}:cued;
  // Between two full-screen scenes the game must not flash through while the next one fades in.
  const full=covers(scene,gameState);
  const [trail,setTrail]=useState({scene,full,covered:false});
  if(trail.scene!==scene||trail.full!==full)setTrail({scene,full,covered:trail.full&&full});
  const show=(key:string)=>!program.hidden.includes(key);
  const matchMaps=invented?.maps??savedMaps;
  const [form,setForm]=useState<Form>({});
  const [starts,setStarts]=useState<Starts>({});
  const [matchError, setMatchError] = useState<string | null>(null);
  const [scale, setScale] = useState(()=>Math.min(window.innerWidth / BASE_WIDTH, window.innerHeight / BASE_HEIGHT));

  // Responsive scaling
  const updateScale = useCallback(() => {
    const scaleX = window.innerWidth / BASE_WIDTH;
    const scaleY = window.innerHeight / BASE_HEIGHT;
    setScale(Math.min(scaleX, scaleY));
  }, []);

  useEffect(() => {
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, [updateScale]);

  const currentMapName = gameState?.map?.name;
  const team1Side: 'CT' | 'T' = gameState?.team1Side ?? 'CT';
  const settings = useMemo(() => {
    if (!matchData) return null;
    const part = (key:string,saved?:string) => base.hidden.includes(key) ? 'false' : saved || 'true';
    return {
      // Everything on air uses these two.
      ct_color: matchData.ct_color || '#6daeff',
      t_color: matchData.t_color || '#ffac55',
      team_logo_color: matchData.team_logo_color || '',
      radar_theme: radarTheme,
      show_player_pictures: matchData.show_player_pictures || 'true',
      show_team_logos: part('logos',matchData.show_team_logos),
      show_kill_feed: matchData.show_kill_feed || 'true',
      show_player_money: part('money',matchData.show_player_money),
      show_player_kd: part('record',matchData.show_player_kd),
      show_grenades: part('utility',matchData.show_grenades),
      show_bomb_timer: part('bomb',matchData.show_bomb_timer),
      show_equipment_icons: matchData.show_equipment_icons || 'true',
      score_bar_style: matchData.score_bar_style || 'expanded',
      max_regulation_rounds: matchData.max_regulation_rounds?.toString() || '24',
      primary_font: matchData.primary_font || 'Inter',
    };
  }, [matchData, radarTheme, base.hidden]);

  useEffect(() => {
    let active = true;
    if (hudId) {
      api.get<Hud>('/huds/'+hudId).then(({data})=>{
        if (!active) return;
        setHud(data);
        setMatchData({ ...JSON.parse(data.settings),hud_settings:data.settings,hud_component:data.component,template_blocks_json:data.blocks_json,
          hud_hidden:JSON.stringify(data.hidden),...sampleTeams,
          team1_id:1,team2_id:2,format:'BO3',tournament_name:'Pivotal Open'});
        setPlayers(sampleProfiles);
        setForm(sampleForm);
        setMatchMaps(mode==='simulation' ? simulationMaps(sampleMaps(),layer) : sampleMaps(Number(query.get('step')||7)));
      }).catch(()=>{if(active)setMatchError('HUD unavailable');});
      const stop=retry(()=>api.get('/sponsors'),r=>setSponsors(r.data));
      return ()=>{active=false;stop();};
    }
    if (!matchId) return;
    function refresh(id:string) {
      matchesApi.getOne(id).then(({data})=>{
        if (!active) return;
        setMatchData({...JSON.parse(data.hud_settings || '{}'),...data});
        setMatchError(null);
        if (data.hud_component!=='pivotal-one') api.get<Hud>('/huds/'+data.hud_id).then(r=>{if(active)setHud(r.data);})
          .catch(error=>console.error('Failed to load the HUD:',error));
      }).catch(()=>{if(active)setMatchError('Match unavailable');});
      Promise.all([playersApi.forMatch(matchId),api.get<Calibration[]>('/calibration')]).then(([response,cal])=>{
        if(active)setPlayers(response.data.map((p:Player)=>({...p,calibration:cal.data.find(c=>c.player_id===p.id)})));
      }).catch(error=>console.error('Failed to load players:',error));
    }
    refresh(matchId);
    const stop=retry(()=>api.get('/sponsors',{params:{match:matchId}}),r=>setSponsors(r.data));
    const interval = window.setInterval(()=>refresh(matchId),15000);
    return () => {active=false;stop();window.clearInterval(interval);};
  }, [hudId,matchId,live.revision,mode]);

  useEffect(() => {
    if (!matchId || hudId) return;
    let active=true;
    const load=()=>matchMapsApi.getAll(matchId).then(({data})=>{
      if(active)setMatchMaps(data);
    }).catch(error=>console.error('Failed to load match maps:',error));
    load();
    api.get<Form>('/form/'+matchId).then(({data})=>{if(active)setForm(data);}).catch(error=>console.error('Failed to load player numbers:',error));
    const interval=window.setInterval(load,15000);
    return ()=>{active=false;window.clearInterval(interval);};
  }, [matchId,hudId,live.revision,currentMapName,gameState?.map?.phase]);

  // Where the players on the server usually start, looked up again for every round.
  const roster=Object.keys(gameState?.allplayers??{}).sort().join(),round=gameState?.map?.round,habits=!!matchData&&(matchData.hud_component||'pivotal-one')==='pivotal-one';
  const real=!!matchId&&!hudId&&!invented&&habits;
  useEffect(()=>{
    if(!real||!currentMapName||!roster)return;
    let active=true;
    api.get<Starts>('/starts/'+matchId,{params:{map:currentMapName,players:roster}}).then(({data})=>{if(active)setStarts(data);})
      .catch(error=>console.error('Failed to load usual positions:',error));
    return ()=>{active=false;};
  },[real,matchId,currentMapName,roster,round]);
  const usual=useMemo(()=>hudId?mode==='simulation'?sampleStarts(simulationGame(layer,simulationStart)):sampleStarts(demo):invented?sampleStarts(invented.game):starts,[hudId,mode,demo,invented,starts]);

  // Status messages are for previews. On air, the game stays visible until the HUD is ready.
  const output = !monitor && !hudId;
  if (program.clear || (scene==='game' && stale && !monitor) || (output && !matchData)) return <div className="broadcast-overlay h-screen" style={{background:monitor?'#2b3038':'transparent'}} />;
  if (matchError && !matchData) {
    return (
      <div className="w-screen h-screen flex items-center justify-center bg-gray-900">
        <div className="text-red-400 text-xl font-medium bg-black/50 px-8 py-4 rounded-lg">
          {matchError}
        </div>
      </div>
    );
  }

  if (!matchData || !settings) {
    return (
      <div className="w-screen h-screen flex items-center justify-center bg-gray-900">
        <div className="text-white/60 text-lg font-medium bg-black/50 px-6 py-3 rounded-lg">
          Loading match data...
        </div>
      </div>
    );
  }

  const players=matchPortraits(profiles,gameState?.allplayers,team1Side,matchData.team1_id,matchData.team2_id);
  // Another HUD than Pivotal One. It draws the scenes it names itself and gets the plain layout for all others.
  const custom = (matchData.hud_component || 'pivotal-one') !== 'pivotal-one';
  const template = custom && hud?.component===matchData.hud_component ? hud : null;
  const own = !!template?.scenes.includes(scene);
  const playing = !!gameState && !full;
  const final = !own && scene==='results' && gameState?.map?.phase==='gameover';
  return (
    <div className="broadcast-overlay w-screen h-screen overflow-hidden" data-hud={matchData.hud_component || 'pivotal-one'} style={{ '--team-logo-filter': tintFilter(settings.team_logo_color),fontFamily: settings.primary_font,background:final?'#101114':hudId?`#22252c url(${mode==='simulation'?simulationBackdrop:'/pivotal-preview.jpg'}) center/cover`:monitor?'#2b3038':'transparent' } as CSSProperties}>
      <div
        style={{
          width: BASE_WIDTH,
          height: BASE_HEIGHT,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          // Stops Windows from smoothing text with ClearType, which leaves red and blue edges in OBS.
          willChange: 'transform',
        }}
        className="relative"
      >
        {trail.covered&&!own&&<div className="absolute inset-0 bg-[#101114]"/>}
        {/* Outside the layer, because a scene change must not load the template again. */}
        {template&&<TemplateHud key={template.component} hud={template} maps={matchMaps} settings={settings} visible={own||playing} playing={playing} dev={hudId?dev:undefined} explain={!output}
          state={hudState({assets:SERVER_URL,scene,transition,now,game:gameState,match:matchData,maps:matchMaps,players,kills,focus,program,settings,config:template.config})}/>}
        <Layer key={gameState&&!full?'hud':scene} transition={transition}>
        {!own&&<SceneView focus={focus?(focus.duel?'duel':'clutch'):undefined} scene={scene} now={now} game={gameState} match={matchData} maps={matchMaps} players={players} program={program} settings={settings} form={form}>
        {gameState && final ? <Results game={gameState} match={matchData} settings={settings} /> : gameState && custom ? null : gameState ? (
          <PivotalOne game={gameState} match={matchData} maps={matchMaps} players={players} program={program} scene={scene} focus={focus} kills={kills} settings={settings} now={now} starts={usual}/>
        ) : output ? null : (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="text-white/60 text-lg font-medium bg-black/50 px-6 py-3 rounded-lg">
              Waiting for CS2 game data...
            </div>
          </div>
        )}
        </SceneView>}
        {show('sponsor') && (hudId || matchId) && <SponsorSlot scene={scene} hud={own||!full} joined={!custom} tint={tintFilter(matchData.sponsor_logo_color)} color={matchData.sponsor_logo_color}
          now={hudId?Math.max(0,now-previewStart):now} selected={hudId?Number(query.get('sponsor')):program.sponsor}
          items={sponsors??[]} explain={(monitor||!!hudId)&&!!sponsors} report={hudId||monitor||!shown?undefined:live.report}/>}
        </Layer>
      </div>
      {simulating&&<SimulationPlayer tick={tick} paused={paused} onSeek={setTick} onPause={setPaused}/>}
    </div>
  );
}


