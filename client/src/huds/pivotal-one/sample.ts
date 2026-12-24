import type {CS2GameState,Form,RoundEnding,Starts} from '@/types/gamestate';
import type {Kill} from '@/hooks/useKillFeed';
import {killWeapon} from '@/hooks/killWeapon';
import type {MatchMap} from '@/types/catalog';
import {MOCK_GAME_STATE,MOCK_MAP_DATA} from '@/utils/mockGameState';

export const duelWinnerHealth=72;
// Invented teams and players, so samples and screenshots show no real person or brand.
export const sampleTeams={team1_name:'Northwind',team2_name:'Emberfall',
  team1_logo_url:'/images/demo/northwind.webp',team2_logo_url:'/images/demo/emberfall.webp'};
export const sampleNames=['Kesto','Brynn','Volta','Juno','Pike','Rook','Tarn','Osric','Cinder','Vex'];
export const sampleProfiles=sampleNames.map((nickname,i)=>({id:i+1,nickname,team_id:i<5?1:2,steam_id:'demo-'+i,first_name:'',last_name:'',picture_url:'/images/demo/'+(i<5?'northwind-':'emberfall-')+(i%5+1)+'.webp'}));
const damage=[96,74,88,79,52,91,83,70,77,48];
/** Earlier rounds in which everyone started where they stand now, three out of four times. */
export const sampleStarts=(game?:CS2GameState|null):Starts=>Object.fromEntries(Object.entries(game?.allplayers??{}).flatMap(([id,p])=>{
  const spot=p.position?.split(',').map(Number);
  return spot?[[id,{[p.team]:Array.from({length:12},(_,i)=>i%4?spot:[0,0,0])}]]:[];
}));
export const sampleForm:Form=Object.fromEntries(damage.map((adr,i)=>['demo-'+i,{maps:4,adr:adr-3,kast:68+i%5*3,kd:Math.round(adr*1.35)/100}]));
/** How a sample round ended: the winners, what happened to the bomb and who is still alive. Players 0 to 4 are CT. */
const endings:Record<string,{win:'CT'|'T';bomb?:'defused'|'exploded';health:number[]}>={
  round:{win:'CT',bomb:'defused',health:[100,82,72,0,64,0,0,0,0,0]},
  roundCtElimination:{win:'CT',health:[100,0,72,0,64,0,0,0,0,0]},
  roundTime:{win:'CT',health:[100,0,72,0,0,0,64,0,0,100]},
  roundExploded:{win:'T',bomb:'exploded',health:[0,0,72,0,0,100,0,55,0,0]},
  roundTElimination:{win:'T',health:[0,0,0,0,0,100,0,55,88,0]},
};
/** Kills on Mirage for the kill map, as the server sends them. */
const spots:number[][]=[[2,2,1,-1694,687,-48],[2,1,0,-2070,730,-44],[2,2,0,-1856,776,-48],[2,2,0,-1748,694,-48],[3,1,1,-38,-1496,-168],[3,1,0,127,-1460,-176],[3,2,0,-865,-141,-168],[3,1,0,-984,-215,-32],[3,1,0,-782,-1966,-180],[3,1,0,-543,-1663,-172],[4,2,1,-1794,544,-166],[4,1,0,-2156,831,-124],[4,2,0,-1854,710,-48],[4,2,0,-2257,699,-40],[5,2,1,-1086,-667,-135],[5,2,0,-690,-1098,-183],[5,1,0,-788,289,-165],[5,2,0,81,-2057,-40],[5,1,0,-529,-1804,-180],[6,1,1,503,-228,-160],[6,2,0,476,-305,-160],[6,1,0,-1209,-689,-168],[6,2,0,498,-197,-160],[7,2,1,-1167,493,-80],[7,1,0,-353,-2238,-170],[7,2,0,-779,76,-166],[7,2,0,-537,-1455,-65],[7,1,0,-1271,-1355,-166],[7,1,0,-137,-1498,-54],[7,1,0,-671,-1460,-168],[8,2,1,72,-2108,-40],[8,1,0,104,-2022,-40],[8,2,0,70,-2097,-40],[8,1,0,-990,-2573,-168],[8,1,0,-1295,-1165,-168],[8,2,0,-823,-2288,-175],[8,1,0,-1326,-2421,-204],[8,1,0,-2080,318,-160],[9,1,1,-636,-365,-162],[9,1,0,-2010,843,-24],[9,2,0,-1747,719,-48],[9,1,0,-2133,16,-166],[9,2,0,-2010,419,-160],[10,2,1,-1030,-269,-368],[10,1,0,-849,-777,-242],[10,2,0,-966,563,-80],[10,1,0,-1198,792,-80],[10,2,0,-1960,739,-48],[11,2,1,181,-848,-167],[11,2,0,-982,437,-368],[11,2,0,471,-827,-160],[12,1,1,345,-1599,-184],[12,1,0,-7,-1460,-169],[12,2,0,310,-1528,-176],[12,2,0,300,-1604,-176]];
export function sampleGame(mode?:string):CS2GameState{
  const game=structuredClone(MOCK_GAME_STATE), roster=Object.values(game.allplayers!);
  const duel=mode==='duel',clutch=mode==='clutch',bomb=mode==='bomb',fight=mode==='normal'||bomb,economy=mode==='economy'||mode==='economyForce',ended=['ace','clutchWin','roundMvp'].includes(mode||'')||Object.hasOwn(endings,mode||''),ending=endings[mode||''];
  if(['teams','veto','loading','starting'].includes(mode||'')){
    game.map!.phase='warmup';game.map!.round=0;game.map!.team_ct.score=game.map!.team_t.score=0;
  }
  game.allplayers={};
  for(const [i,p] of roster.entries()){
    p.steamid=sampleProfiles[i].steam_id;
    p.name=sampleNames[i];
    p.observer_slot=(i+1)%10;
    p.state.health=ending?ending.health[i]:ended&&(i>4||mode==='clutchWin'&&i!==2)?0:duel?(i===2?duelWinnerHealth:i===7?46:0):mode==='1v5'?(i<5||i===7?100:0):clutch&&i!==2&&(i<5||i>7)?0:bomb?[0,82,37,64,0,0,0,0,18,0][i]:fight?[100,82,100,64,0,0,91,0,18,100][i]:[100,82,100,64,100,100,91,100,48,100][i];
    if(fight)p.state.round_kills=(bomb?[0,1,2,1,0,0,0,0,1,1]:[0,0,2,0,0,0,0,0,0,1])[i];
    p.state.equip_value=[4850,4400,5600,3600,4350,4200,4050,4600,4450,6200][i];
    const w=p.weapons!.weapon_0;
    w.name='weapon_'+['m4a1','m4a1_silencer','m4a1_silencer','famas','m4a1','ak47','ak47','ak47','ak47','awp'][i];
    w.type=i===9?'SniperRifle':'Rifle';
    if(i===2){w.ammo_clip=17;w.ammo_clip_max=20;w.ammo_reserve=3;p.state.defusekit=true;}
    for(const [n,name] of [i<5?'flashbang':'smokegrenade','hegrenade','molotov'].slice(0,economy?1+i%3:i%3).entries()){
      p.weapons!['weapon_'+(4+n)]={...p.weapons!.weapon_3,name:'weapon_'+name};
    }
    if(mode==='normal'&&i===8)p.weapons!.weapon_7={...p.weapons!.weapon_3,name:'weapon_c4',type:'C4'};
    game.allplayers[p.steamid]=p;
  }
  game.player=roster[mode==='1v5'?7:2];
  game.stats=Object.fromEntries(damage.map((adr,i)=>['demo-'+i,{adr,kast:66+i%4*5,duels:[i%3,i%3+(i%2)]}]));
  game.map!.round_wins=Object.fromEntries([1,1,0,0,1,1,1,0,0,1,0,1].map((t,i)=>[i+1,t?'t_win_elimination':'ct_win_elimination']));
  game.phase_countdowns!.phase_ends_in=duel?'18':'84';
  game.events={ace:sampleNames[2],clutch:{id:roster[2].steamid,name:sampleNames[2],count:3}};
  if(economy){game.map!.round=15;game.map!.team_ct.score=8;game.map!.team_t.score=7;game.map!.team_ct.consecutive_round_losses=2;game.map!.team_t.consecutive_round_losses=0;
    Object.assign(game.map!.round_wins!,{13:'ct_win_elimination',14:'t_win_bomb',15:'t_win_elimination'});game.round!.phase='freezetime';game.phase_countdowns={phase:'freezetime',phase_ends_in:'14'};}
  // Emberfall lost the last two rounds and spends almost all it has, short of a full buy.
  if(mode==='economyForce'){
    game.map!.team_t.consecutive_round_losses=2;game.map!.team_ct.consecutive_round_losses=0;
    Object.assign(game.map!.round_wins!,{14:'ct_win_defuse',15:'ct_win_elimination'});
    game.map!.team_ct.score=9;game.map!.team_t.score=6;
    for(const [n,[weapon,type,equip,money]] of ([['galilar','Rifle',2900,150],['mac10','Submachine Gun',2350,300],['galilar','Rifle',2750,50],['ump45','Submachine Gun',2500,400],['ssg08','SniperRifle',3050,200]] as const).entries()){
      const p=roster[5+n];
      Object.assign(p.weapons!.weapon_0,{name:'weapon_'+weapon,type});
      p.state.equip_value=equip;p.state.money=money;
    }
  }
  if(bomb){
    game.round!.bomb='planted';game.phase_countdowns={phase:'defuse',phase_ends_in:'12.4'};
    game.bomb={state:'defusing',position:roster[3].position!,player:roster[3].steamid,countdown:'3.1'};
    roster[3].state.defusekit=true;game.player=roster[3];
    for(const [i,left] of [[1,0],[2,12],[3,0],[8,18]])roster[i].state.health_c4_preview=left;
  }
  if(ended){
    game.round={phase:'over',win_team:ending?.win??'CT',bomb:ending?.bomb};
    game.phase_countdowns={phase:'over',phase_ends_in:'5'};
    roster[2].state.round_kills=mode==='ace'?5:3;
    roster[2].state.round_totaldmg=mode==='ace'?487:294;
  }
  if(mode==='killMap')game.kills=spots;
  if(mode==='half'||mode==='killMap'||mode==='replay'){game.map!.phase='intermission';game.phase_countdowns={phase:'intermission',phase_ends_in:'15'};}
  if(mode==='timeout'||mode==='scoreboard'){
    game.map!.phase='timeout_ct';game.map!.team_ct.timeouts_remaining=2;
    game.phase_countdowns={phase:'timeout_ct',phase_ends_in:'30'};
  }
  if(mode==='disconnect'){
    const gone=roster[7];delete game.allplayers[gone.steamid];
    game.absent=[{steamid:gone.steamid,name:gone.name,team:'T',since:0}];
  }
  if(mode==='technical'||mode==='disconnect'){game.round!.phase='freezetime';game.phase_countdowns={phase:'paused',phase_ends_in:'0'};}
  if(mode==='overtime'){game.round!.phase='freezetime';game.phase_countdowns={phase:'freezetime',phase_ends_in:'15'};game.map!.round=24;game.map!.team_ct.score=12;game.map!.team_t.score=12;}
  if(mode==='champion'||mode==='end')game.result={status:'completed',wins1:2,wins2:0};
  if(['history','results','mvp'].includes(mode||'')){
    Object.assign(game.map!,{phase:'gameover',round:22});game.map!.team_ct.score=13;game.map!.team_t.score=9;
    game.result={status:'completed',wins1:2,wins2:0};
    // Team 1 starts on T. Upper case means that it won the round.
    game.map!.round_wins=Object.fromEntries('E B e d E E B t e E e B E D e E T b e b E D'.split(' ').map((v,i)=>[i+1,
      ((v<'a')===(i<12)?'t':'ct')+'_win_'+{e:'elimination',b:'bomb',d:'defuse',t:'time'}[v.toLowerCase()] as RoundEnding]));
    game.clutches={7:{id:roster[0].steamid,count:2},19:{id:roster[5].steamid,count:3}};
  }
  return game;
}
/** Best of three with the second map live. `step` stops the veto after that many maps. */
export function sampleMaps(step=7):MatchMap[]{
  return ['Ancient ban','Dust2 ban','Nuke pick','Mirage pick','Anubis ban','Overpass ban','Inferno decider'].map((entry,i)=>{
    const [name,veto_type]=entry.split(' '),known=i<step,file='de_'+name.toLowerCase();
    return {id:i+1,map_id:i+1,veto_number:i+1,veto_type,veto_team:veto_type==='decider'?0:i%2+1,map_name:known?file:'',map_display_name:known?name:'',
      status:i===2?'completed':i===3?'live':'upcoming',team1_score:i===2?13:0,team2_score:i===2?9:0,winner_team:i===2?1:0,
      team1_started_as:i===2?'CT':i===3?'T':undefined,map_radar_url:'/images/radars/'+file+'.svg',
      map_pos_x:MOCK_MAP_DATA.pos_x,map_pos_y:MOCK_MAP_DATA.pos_y,map_scale:MOCK_MAP_DATA.scale};
  });
}
/** One sample kill per dead player, with the weapon the killer holds, as live data would guess it. */
export function sampleKills(game:CS2GameState):Kill[]{
  const roster=Object.values(game.allplayers||{});
  if(game.round?.phase==='freezetime')return [];
  const killers=roster.flatMap(p=>Array.from({length:p.state.round_kills},()=>p));
  return roster.filter(p=>p.state.health<=0&&killers.some(k=>k.team!==p.team)).slice(-5).map((victim,i)=>{
    const n=killers.findIndex(p=>p.team!==victim.team),killer=killers[n];
    if(n>=0)killers.splice(n,1);
    return killer&&{id:'demo-kill-'+victim.steamid,killerName:killer.name,killerTeam:killer.team,victimName:victim.name,victimTeam:victim.team,weapon:killWeapon(undefined,killer,{headshot:i===1,burning:false},0),headshot:i===1,blind:i===2,smoke:i===3,timestamp:0};
  }).filter(Boolean);
}
