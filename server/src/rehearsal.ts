import db from './database/schema';
import {dice} from './demo';
import {switched} from './matchEngine';

/** An invented map from warmup to the final score, to rehearse a show in the Director without a match or a recording. */
export const rehearsal='rehearsal';

type Body=Record<string,unknown>;
type Side='CT'|'T';
type Vector=[number,number,number,number];
/** Team 1 has players 0 to 4, team 2 the others. */
const teams=[{id:-1,name:'Northwind',short:'NW',players:['Kesto','Brynn','Volta','Juno','Pike']},
  {id:-2,name:'Emberfall',short:'EF',players:['Rook','Tarn','Osric','Cinder','Vex']}];
const names=teams.flatMap(t=>t.players), steam=(i:number)=>'rehearsal-'+i;
const mapName='de_mirage', startedAs:Side='T';
const veto=[['de_ancient','ban',1],['de_dust2','ban',2],['de_nuke','pick',1],[mapName,'pick',2],['de_anubis','ban',1],['de_overpass','ban',2],['de_inferno','decider',null]] as const;

/** Its teams and players have negative ids, so no list of the admin shows them. */
export function removeRehearsal(){
  db.prepare('DELETE FROM players WHERE id<0').run();
  db.prepare('DELETE FROM teams WHERE id<0').run();
}
/** Second map of a best of three. Team 1 won the first one. */
export function addRehearsal(match:string){
  for(const [t,team] of teams.entries()){
    const image='/images/demo/'+team.name.toLowerCase();
    db.prepare('INSERT INTO teams(id,name,short_name,logo_url) VALUES (?,?,?,?)').run(team.id,team.name,team.short,image+'.webp');
    team.players.forEach((name,i)=>db.prepare("INSERT INTO players(id,steam_id,nickname,first_name,last_name,picture_url,team_id) VALUES (?,?,?,'','',?,?)")
      .run(-1-t*5-i,steam(t*5+i),name,`${image}-${i+1}.webp`,team.id));
  }
  db.prepare("INSERT INTO matches(id,team1_id,team2_id,format,match_date) VALUES (?,?,?,'BO3',NULL)").run(match,teams[0].id,teams[1].id);
  let order=0;
  veto.forEach(([map,type,team],i)=>{
    const played=map==='de_nuke';
    db.prepare('INSERT OR IGNORE INTO cs2_maps(name,display_name,in_active_pool) VALUES (?,?,0)').run(map,map.replace(/^de_/,''));
    db.prepare(`INSERT INTO match_maps(match_id,map_id,map_number,veto_number,veto_type,veto_team,team1_started_as,status,team1_score,team2_score,winner_team)
      VALUES (?,(SELECT id FROM cs2_maps WHERE name=?),?,?,?,?,?,?,?,?,?)`).run(match,map,type==='ban'?null:++order,i+1,type,team,
      type==='ban'?null:map===mapName?startedAs:'CT',played?'completed':'upcoming',played?13:0,played?9:0,played?1:null);
  });
}

/** Rounds in order: the team that wins, how, and what makes the round special. */
type Ending='elimination'|'defuse'|'bomb';
type Round={winner:1|2;ending:Ending;story?:'ace'|'clutch';before?:'timeout_ct'|'timeout_t'|'technical'};
const rounds:Round[]=([
  '1e','1b','2e','2d','1e ace','2e timeout_ct','1b','1e clutch','2d','2e technical','1b','2e',
  '1e','1d','2b','1e','2e timeout_t','1d clutch','2b','1e','1d','1e'] as const).map(text=>{
  const [code,extra]=text.split(' ');
  return {winner:Number(code[0]) as 1|2,ending:({e:'elimination',d:'defuse',b:'bomb'} as const)[code[1] as 'e'|'d'|'b'],
    ...(extra==='ace'||extra==='clutch'?{story:extra}:extra?{before:extra as Round['before']}:{})};
});

// Clear paths on the radar of Mirage, in its 1024 px picture, five for each side.
const paths:Vector[]=[[256,704,372,820],[576,512,692,396],[320,504,408,592],[368,288,484,288],[176,424,216,464],
  [808,216,924,332],[920,400,920,516],[848,696,848,812],[592,176,708,176],[640,656,740,656]];
const origin={x:-3230,y:1713,scale:5};
function place(i:number,seconds:number){
  const [x,y,endX,endY]=paths[i],phase=((seconds+i)%18)/9,t=1-Math.abs(phase-1),sign=phase<1?1:-1;
  return {position:[origin.x+origin.scale*(x+(endX-x)*t),origin.y-origin.scale*(y+(endY-y)*t),64].map(n=>n.toFixed(2)).join(', '),
    forward:[(endX-x)*sign,(y-endY)*sign,0].join(', ')};
}

const freeze=15,over=7,plantAt=14;
const lengths:Record<Ending,number>={elimination:36,defuse:44,bomb:plantAt+40};
/** How likely each player gets the kill, so the numbers show stars and supports. */
const skill=[1.1,0.9,1.5,1,0.7,1.2,0.8,1,1.4,0.75];

/** Who kills whom, and when in seconds. No two kills share a packet. */
function fight({winner,ending,story}:Round,random:()=>number){
  const loser=3-winner,alive=new Set(names.keys()),teamOf=(i:number)=>i<5?1:2;
  const pick=(list:number[],weight:(i:number)=>number=()=>1)=>{
    let left=random()*list.reduce((sum,i)=>sum+weight(i),0);
    return list.find(i=>(left-=weight(i))<0)??list[list.length-1];
  };
  let falls:number[];
  if(story==='ace')falls=[loser,loser,winner,loser,loser,loser];
  // The last player of the winners is alone against three.
  else if(story==='clutch')falls=[winner,loser,winner,winner,loser,winner,loser,loser,loser];
  else{
    // When the bomb goes off, two defenders are saving their weapons.
    falls=[...Array<number>(ending==='bomb'?3:4).fill(loser),...Array<number>(Math.floor(random()*4)).fill(winner)];
    for(let k=falls.length-1;k>0;k--){const j=Math.floor(random()*(k+1));[falls[k],falls[j]]=[falls[j],falls[k]];}
    if(ending!=='bomb')falls.push(loser);
  }
  const from=7,to=ending==='elimination'?lengths.elimination:36,step=(to-from)/falls.length,star=winner===1?2:8;
  return falls.map((team,k)=>{
    const enemies=[...alive].filter(i=>teamOf(i)!==team);
    const killer=story==='ace'&&team===loser?star:pick(enemies,i=>skill[i]);
    const victim=pick([...alive].filter(i=>teamOf(i)===team&&!(story==='ace'&&i===star)));
    alive.delete(victim);
    return {at:Math.round((from+step*(k+1))*2)/2,killer,victim,headshot:random()<0.45};
  });
}

const gun=(name:string,type:string,clip:number,state='holstered')=>({name:'weapon_'+name,paintkit:'default',type,state,ammo_clip:clip,ammo_clip_max:clip,ammo_reserve:3});
const item=(name:string,type:string)=>({name:'weapon_'+name,paintkit:'default',type,state:'holstered'});
/** What a player carries: only a pistol in the first round of a half and after losing it. */
function kit(i:number,side:Side,poor:boolean){
  const pistol=side==='CT'?'usp_silencer':'glock',awp=i%5===2;
  const list=poor?[gun(pistol,'Pistol',side==='CT'?12:20,'active'),item('knife','Knife')]
    :[awp?gun('awp','SniperRifle',5,'active'):gun(side==='CT'?(i%2?'m4a1':'m4a1_silencer'):'ak47','Rifle',30,'active'),gun(pistol,'Pistol',side==='CT'?12:20),item('knife','Knife'),
      ...['smokegrenade','flashbang','hegrenade'].slice(0,1+i%3).map(n=>item(n,'Grenade'))];
  return Object.fromEntries(list.map((w,n)=>['weapon_'+n,w]));
}

/** The packets of CS2, two each second. The same on every run, so playback can start anywhere. */
export function* rehearsalPackets(from=0):Generator<{t:number;body:Body}>{
  const random=dice(2026),total=names.map(()=>({kills:0,assists:0,deaths:0,mvps:0,score:0}));
  const score=[0,0],lost=[0,0],timeouts=[3,3],wins:Record<string,string>={};
  let time=0;
  type Moment={map:string;index:number;round?:string;clock:string;left:number;side1:Side;poor?:number[];fell?:Set<number>;frags?:number[];heads?:number[];
    watched?:number;bomb?:{state:string;by:number;left?:number};planted?:string;win?:Side};
  const packet=(m:Moment):Body=>{
    const sideOf=(team:number):Side=>(team===0)===(m.side1==='CT')?'CT':'T',teamOn=(side:Side)=>side===m.side1?0:1;
    const seconds=time/1000,place5=(i:number)=>place((sideOf(i<5?0:1)==='CT'?0:5)+i%5,m.round==='live'?seconds:0);
    const standing=(side:Side)=>{const t=teamOn(side);return {score:score[t],consecutive_round_losses:lost[t],timeouts_remaining:timeouts[t],matches_won_this_series:t?0:1};};
    const players=Object.fromEntries(names.map((name,i)=>{
      const side=sideOf(i<5?0:1),poor=!!m.poor?.includes(i<5?0:1),dead=!!m.fell?.has(i),frags=m.frags?.[i]??0;
      return [steam(i),{steamid:steam(i),name,observer_slot:(i+1)%10,team:side,activity:'playing',match_stats:{...total[i]},weapons:dead?{}:kit(i,side,poor),...place5(i),
        state:{health:dead?0:frags?100-17*frags:100,armor:poor?0:100,helmet:!poor,flashed:0,smoked:0,burning:0,money:poor?150+50*i:1200+350*((i*3+m.index)%8),
          round_kills:frags,round_killhs:m.heads?.[i]??0,round_totaldmg:frags*100,equip_value:poor?800:i%5===2?6200:4300+100*(i%4),...(side==='CT'&&!poor&&i%2===0?{defusekit:true}:{})}}];
    }));
    return {provider:{name:'Counter-Strike: Global Offensive',appid:730,version:14000,steamid:'0',timestamp:Math.floor(seconds)},
      map:{mode:'competitive',name:mapName,phase:m.map,round:m.index,team_ct:standing('CT'),team_t:standing('T'),num_matches_to_win_series:2,current_spectators:0,souvenirs_total:0,round_wins:{...wins}},
      ...(m.round&&{round:{phase:m.round,...(m.planted&&{bomb:m.planted}),...(m.win&&{win_team:m.win})}}),
      player:{...players[steam(m.watched??2)],spectarget:steam(m.watched??2)},allplayers:players,
      ...(m.bomb&&{bomb:{state:m.bomb.state,player:steam(m.bomb.by),position:place5(m.bomb.by).position,...(m.bomb.left!==undefined&&{countdown:m.bomb.left.toFixed(1)})}}),
      phase_countdowns:{phase:m.clock,phase_ends_in:m.left.toFixed(1)}};
  };
  function* hold(seconds:number,moment:(at:number)=>Moment){
    for(let at=0;at<seconds;at+=0.5,time+=500)if(time>=from)yield {t:time,body:packet(moment(at))};
  }
  const first=startedAs,other=(side:Side):Side=>side==='CT'?'T':'CT';
  yield* hold(20,at=>({map:'warmup',index:0,round:'live',clock:'warmup',left:20-at,side1:first}));
  for(const [index,r] of rounds.entries()){
    const side1=switched(index,24,3)?other(first):first,sideOf=(team:number)=>team===1?side1:other(side1);
    // A pistol round, and the round after it for the team that lost it.
    const poor=index%12===0?[0,1]:index%12===1?[2-rounds[index-1].winner]:[];
    const base={index,side1,poor},buy={...base,map:'live',round:'freezetime'};
    if(r.before==='technical')yield* hold(15,()=>({...buy,clock:'paused',left:0}));
    else if(r.before){
      const phase=r.before;
      timeouts[phase==='timeout_ct'?(side1==='CT'?0:1):(side1==='T'?0:1)]--;
      yield* hold(30,at=>({...buy,map:phase,clock:phase,left:30-at}));
    }
    const kills=fight(r,random),length=lengths[r.ending],plants=r.ending!=='elimination';
    const attackers=[...names.keys()].filter(i=>sideOf(i<5?1:2)==='T'),falls=kills.map(k=>k.victim);
    // Whoever lives longest carries the bomb, so it can be planted.
    const by=attackers.find(i=>!falls.includes(i))??attackers.reduce((a,b)=>falls.indexOf(b)>falls.indexOf(a)?b:a);
    yield* hold(freeze,at=>({...buy,clock:'freezetime',left:freeze-at,bomb:{state:'carried',by}}));
    const fell=new Set<number>(),frags=names.map(()=>0),heads=names.map(()=>0);
    let done=0;
    const defuser=[...names.keys()].find(i=>sideOf(i<5?1:2)==='CT'&&!falls.includes(i))??0;
    yield* hold(length,at=>{
      for(;done<kills.length&&kills[done].at<=at;done++){
        const {killer,victim,headshot}=kills[done];
        fell.add(victim);frags[killer]++;total[killer].kills++;total[killer].score+=2;total[victim].deaths++;
        if(headshot)heads[killer]++;
      }
      const planted=plants&&at>=plantAt,defusing=r.ending==='defuse'&&at>=length-5;
      return {...base,map:'live',round:'live',clock:defusing?'defuse':planted?'bomb':'live',left:defusing?length-at:planted?plantAt+40-at:115-at,fell,frags,heads,
        watched:kills[Math.min(done,kills.length-1)].killer,planted:planted?'planted':undefined,
        bomb:defusing?{state:'defusing',by:defuser,left:plantAt+40-at}:planted?{state:'planted',by,left:plantAt+40-at}:plants&&at>=plantAt-3?{state:'planting',by}:fell.has(by)?undefined:{state:'carried',by}};
    });
    // Kills that fall on the very end of the round.
    for(;done<kills.length;done++){
      const {killer,victim,headshot}=kills[done];
      fell.add(victim);frags[killer]++;total[killer].kills++;total[killer].score+=2;total[victim].deaths++;
      if(headshot)heads[killer]++;
    }
    const win=sideOf(r.winner),best=[...names.keys()].filter(i=>(i<5?1:2)===r.winner).sort((a,b)=>frags[b]-frags[a])[0];
    score[r.winner-1]++;lost[r.winner-1]=0;lost[2-r.winner]++;total[best].mvps++;
    wins[index+1]=(win==='CT'?'ct':'t')+'_win_'+r.ending;
    const end={...base,index:index+1,round:'over',fell,frags,heads,watched:best,win,planted:r.ending==='defuse'?'defused':r.ending==='bomb'?'exploded':undefined};
    const last=index===rounds.length-1;
    yield* hold(over,at=>({...end,map:'live',clock:'over',left:over-at}));
    if(index===11)yield* hold(20,at=>({...end,map:'intermission',clock:'intermission',left:20-at}));
    if(last)yield* hold(40,at=>({...end,map:'gameover',clock:'gameover',left:40-at}));
  }
}
