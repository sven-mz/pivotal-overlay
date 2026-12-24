import {duelWinnerHealth,sampleGame,sampleMaps,sampleNames} from './sample';
import {simulationFrame} from './timeline';
import type {CS2GameState} from '@/types/gamestate';
import type {Match,MatchMap,Player} from '@/types/catalog';
import {radarLabel} from '@/components/overlay/radarTheme';
import type {Replay} from '@/lib/replay';
import {bestOf} from './series';
import {playable} from './maprows';
import routes from './routes.json';

// Registered origins, scales and floor thresholds from the map catalog.
const maps: Record<string, [number, number, number, number?]> = {
  de_ancient: [-2953, 2164, 5.0],
  de_anubis: [-2796, 3328, 5.22],
  de_dust2: [-2476, 3239, 4.4],
  de_inferno: [-2087, 3870, 4.9],
  de_mirage: [-3230, 1713, 5.0],
  de_nuke: [-3453, 2887, 7.0, -480],
  de_overpass: [-4831, 1781, 5.2],
  de_train: [-2477, 2392, 4.7, -50],
  de_vertigo: [-3168, 1762, 4.0, 11720],
  de_cbble: [-3615, 2712, 4.724792],
  de_cache: [-2000, 3250, 5.5],
};

export function simulationLayer(value: string | null) {
  return value && Object.hasOwn(routes, value) ? value as keyof typeof routes : 'de_mirage';
}

export function simulationMaps(series: MatchMap[], layer: keyof typeof routes) {
  const name = layer.replace(/_lower$/, '');
  const [map_pos_x, map_pos_y, map_scale, map_threshold] = maps[name];
  const live = series.find(m => m.status === 'live')!;
  const other = series.find(m => m.map_name === name);
  if (other && other !== live) {
    other.map_name = live.map_name;
    other.map_display_name = live.map_display_name;
    other.map_radar_url = live.map_radar_url;
  }
  Object.assign(live, {map_name:name, map_display_name:radarLabel(name),
    map_pos_x, map_pos_y, map_scale, map_threshold,
    map_radar_url:'/images/radars/'+name+'.svg',
    map_radar_lower_url:map_threshold == null ? undefined : '/images/radars/'+name+'_lower.svg'});
  return series;
}

// Each track is a clear segment sampled from the corresponding 1024px floor mask.
export function positionPlayers(game: CS2GameState, layer: keyof typeof routes, tick: number) {
  const name = layer.replace(/_lower$/, '');
  game.map!.name = name;
  const [left, top, scale, threshold = 0] = maps[name];
  const z = threshold + (layer.endsWith('_lower') ? -64 : 64);
  Object.values(game.allplayers!).forEach((player, index) => {
    const [x,y,endX,endY] = routes[layer][index];
    const phase = ((Math.max(0,tick-6) + index) % 18) / 9;
    const t = 1 - Math.abs(phase - 1);
    const sign = phase < 1 ? 1 : -1;
    player.position = [left + scale*(x+(endX-x)*t), top - scale*(y+(endY-y)*t), z].join(', ');
    player.forward = [(endX-x)*sign, (y-endY)*sign, 0].join(', ');
  });
}

export function simulationGame(layer: keyof typeof routes, tick: number) {
  const {fixture,scene,elapsed,remaining}=simulationFrame(tick);
  const game=sampleGame(fixture);
  const map=game.map!;
  const intro=['teams','loading'].includes(scene);
  const won=fixture==='clutchWin'||fixture==='results';
  map.team_ct.score=intro?0:won?13:12;
  map.team_t.score=intro?0:9;
  map.round=map.team_ct.score+map.team_t.score;
  if(intro) map.round_wins={};
  else {
    Object.assign(map.round_wins!,{13:'ct_win_elimination',14:'t_win_bomb',15:'t_win_elimination',
      16:'ct_win_elimination',17:'ct_win_elimination',18:'t_win_elimination',
      19:'ct_win_elimination',20:'ct_win_elimination',21:'ct_win_elimination'});
    if(won) map.round_wins![22]='ct_win_defuse';
  }
  if(game.result) game.result.wins2=0;
  const movement=fixture==='normal'?elapsed:fixture==='clutch'?(scene==='bomb'?21:16)+elapsed:
    fixture==='duel'?24+elapsed:won?33:0;
  positionPlayers(game,layer,6+movement);
  game.phase_countdowns!.phase_ends_in=String(remaining+(fixture==='normal'?18:fixture==='clutch'?(scene==='bomb'?10:13):0));
  const all=game.allplayers!;
  // The round is ten seconds old when the watched player changes.
  if(fixture==='normal'&&elapsed<13)game.events={...game.events,early:elapsed<5?{}:Object.fromEntries(Object.entries(all).map(([id,p])=>[id,p.position!.split(',').map(Number)]))};
  if(fixture==='normal' && elapsed>=5){
    game.player=all['demo-1'];
    if(elapsed>=8) game.player.state.health=34;
  }
  // A flashbang that wears off.
  if(fixture==='normal') all['demo-6'].state.flashed=({9:255,10:190,11:90} as Record<number,number>)[elapsed]??0;
  if(fixture==='clutch'){
    // Keep the three surviving attackers from the opening firefight.
    all['demo-5'].state.health=all['demo-7'].state.health=0;
    all['demo-8'].state.health=18;
    all['demo-9'].state.health=100;
  }
  if(fixture==='duel'){
    all['demo-7'].state.health=0;
    all['demo-9'].state.health=46;
    all['demo-2'].state.round_kills=4;
  }
  if(scene==='bomb'){
    const plant=sampleGame('clutch');
    positionPlayers(plant,layer,27);
    game.round!.bomb='planted';
    game.bomb={state:'planted',position:plant.allplayers!['demo-9'].position!,countdown:String(34-movement)};
  }
  if(won) game.round!.bomb='defused';
  if(fixture==='clutchWin'){
    const winner=all['demo-2'];
    winner.state.health=duelWinnerHealth;
    winner.state.round_kills=5;
  }
  if(fixture==='clutch') all['demo-2'].state.round_kills=2;
  // One hit in the clutch, then the kills that lead to the duel.
  const hit=fixture==='clutch'&&(scene==='bomb'||elapsed>=3);
  if(hit) all['demo-6'].state.health=64;
  all['demo-2'].state.round_totaldmg=fixture==='duel'?309:hit?227:fixture==='clutch'?200:0;
  return game;
}

/** An invented round for the preview of the replay. Everyone walks the ways of the simulation. */
export function sampleReplay(layer:keyof typeof routes):Replay{
  const length=52,game=sampleGame('normal'),all=Object.values(game.allplayers!);
  // Who falls when, and to whom. Players 0 to 4 are CT.
  const kills=([[16,9,1],[19,3,6],[24,2,5],[33,8,0],[38,2,7],[45,2,8],[49,2,9]] as const).map(([at,by,to])=>({at,killer:all[by].steamid,victim:all[to].steamid,team:by<5?1:2}));
  const players:Replay['players']=all.map(p=>({steam:p.steamid,name:p.name,side:p.team,path:[],died:kills.find(k=>k.victim===p.steamid)?.at}));
  for(let t=0;t<=length;t+=.5){
    positionPlayers(game,layer,6+t*.6);
    all.forEach((p,i)=>{
      const [x,y]=p.forward!.split(',').map(Number),one=players[i];
      if(t<=(one.died??Infinity))one.path.push([t,...p.position!.split(',').map(Number),Math.atan2(y,x)*180/Math.PI]);
    });
  }
  const at=(i:number,t:number)=>(players[i].path.filter(p=>p[0]<=t).at(-1)??players[i].path[0]).slice(1,4);
  const smoke=(i:number,to:number,from:number)=>({type:'smoke',open:from+2.5,end:from+20,path:[[from,...at(i,from)],[from+2,...at(to,from)]]});
  return {map:game.map!.name,n:7,ct:1,winner:1,score:[5,2],length,players,kills,
    grenades:[smoke(4,2,9),smoke(6,1,13),{type:'flashbang',end:15.5,path:[[14,...at(9,14)],[15.5,...at(1,14)]]},{type:'inferno',end:29,path:[[22]],flames:[[0,0],[60,20],[-40,50],[20,-60],[-60,-20]].map(([x,y])=>{const s=at(3,20);return [s[0]+x,s[1]+y,s[2]];})}],
    bomb:[{t:0,state:'carried',by:all[8].steamid,spot:at(8,0)},{t:45,state:'dropped',spot:at(8,45)}]};
}

/** Invented game data for the preview of a real match: its teams, players and map, with made-up scores and numbers. */
export function demoGame(scene:string,match:Match,players:Player[],maps:MatchMap[]):{game:CS2GameState;maps:MatchMap[]}{
  const game=sampleGame(scene==='game'?'normal':scene);
  const order=playable(maps);
  const map=order.find(m=>m.status!=='completed')??order.at(-1);
  // Places on the map are only known for the official ones. Others stay without a radar.
  const known=!map||Object.hasOwn(routes,map.map_name);
  if(map&&known)positionPlayers(game,map.map_name as keyof typeof routes,20);
  // The sample kills lie on Mirage. On another map the players' ways through it give the places.
  if(scene==='killMap'&&map&&map.map_name!=='de_mirage')game.kills=known?Array.from({length:12},(_,n)=>{
    positionPlayers(game,map.map_name as keyof typeof routes,8+n*3);
    return Object.values(game.allplayers!).filter((_,i)=>(i+n)%2).map((p,i)=>[n+1,p.team==='CT'?2:1,i?0:1,...p.position!.split(',').map(Number)]);
  }).flat():undefined;
  if(map)game.map!.name=map.map_name;
  if(scene==='replay'&&known)game.film=sampleReplay((map?.map_name??'de_mirage') as keyof typeof routes);
  if(game.result){
    const need=Math.floor(bestOf(match.format)/2)+1;
    game.result={...game.result,wins1:need,wins2:need-1};
  }
  const swap=new Map<string,string>();
  for(const [t,team] of [match.team1_id,match.team2_id].entries())
    for(const [i,p] of players.filter(p=>p.team_id===team&&!p.is_coach).slice(0,5).entries()){
      swap.set(sampleNames[t*5+i],p.nickname);
      if(p.steam_id)swap.set('demo-'+(t*5+i),p.steam_id);
    }
  // Players are linked by ID and by name all over the game data, so both are replaced in one go.
  const text=JSON.stringify(game).replace(/"([\w-]+)"/g,(whole,key)=>swap.has(key)?JSON.stringify(swap.get(key)):whole);
  // The invented rounds say themselves who started on which side.
  if(scene==='history')maps=maps.map(m=>m===map?{...m,team1_started_as:undefined}:m);
  return {game:JSON.parse(text),maps:!map?sampleMaps().filter(m=>m.status==='live'):known?maps:maps.map(m=>m===map?{...m,map_radar_url:undefined}:m)};
}
