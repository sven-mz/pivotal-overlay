import 'dotenv/config';
import {matchExists} from './database/matches';
import db, {initializeDatabase} from './database/schema';
import {switched} from './matchEngine';
import {mapStats} from './playerStats';
import {installProduction} from './production';

/** Example data: two invented teams and a finished BO3 between them. Run it with `npm run demo`. */
export const demoMatch='demo-northwind-redshift';
const teams=[
  {name:'Northwind',short:'NW',logo:'/images/demo/northwind.webp',players:['Kesto','Brynn','Volta','Juno','Pike'],
    picture:(i:number)=>`/images/demo/northwind-${i+1}.webp`},
  {name:'Redshift',short:'RS',logo:'/images/demo/redshift.svg',players:['Halden','Miro','Quill','Sable','Onyx'],picture:()=>null},
];
// Scores and sides are those of Northwind, which is team 1.
const veto=[
  {map:'de_ancient',type:'ban',team:1},
  {map:'de_dust2',type:'ban',team:2},
  {map:'de_nuke',type:'pick',team:1,side:'T',score:[13,9]},
  {map:'de_mirage',type:'pick',team:2,side:'CT',score:[8,13]},
  {map:'de_anubis',type:'ban',team:1},
  {map:'de_cache',type:'ban',team:2},
  {map:'de_inferno',type:'decider',team:null,side:'CT',score:[13,11]},
];
/** How likely each player gets the kill, so the statistics show stars and supports. */
const skill=[1.1,0.9,1.5,1,0.7,1.2,0.8,1,1.4,0.75];

/** The same numbers on every run. */
export function dice(seed:number){
  return ()=>{
    seed=(seed+0x6d2b79f5)|0;
    let t=Math.imul(seed^(seed>>>15),1|seed);
    t=(t+Math.imul(t^(t>>>7),61|t))^t;
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}

/** Plays a map to its final score and returns its rounds, in the form the server records them. */
function play(map:string,startedAs:string,score:number[],random:()=>number){
  const pick=<T>(list:T[],weight:(v:T)=>number=()=>1)=>{
    let left=random()*list.reduce((sum,v)=>sum+weight(v),0);
    return list.find(v=>(left-=weight(v))<0)??list[list.length-1];
  };
  const roster=teams.flatMap((t,i)=>t.players.map((name,j)=>({steam:steam(i,j),name,team:i+1,skill:skill[i*5+j],kills:0,assists:0,deaths:0,mvps:0})));
  // The winner of the map also wins its last round.
  const last=score[0]>score[1]?1:2,order=[1,2].flatMap(t=>Array<number>(score[t-1]-(t===last?1:0)).fill(t));
  for(let i=order.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  order.push(last);
  const now=[0,0];
  return order.map((winner,i)=>{
    const n=i+1,side1=(startedAs==='T')!==switched(i,24,3)?'T':'CT',sideOf=(t:number)=>(t===1)===(side1==='CT')?'CT':'T';
    const pistol=i%12===0,eco=i%12===1?3-order[i-1]:0;
    const round=roster.map(p=>({p,alive:true,frags:0,hs:0,damage:0,traded:false,opening:false,opened:false,clutch:0}));
    type Entry=typeof round[number];
    const alive=(t:number)=>round.filter(e=>e.alive&&e.p.team===t);
    // Everyone on the losing side falls, the last of them at the end.
    const falls=[...Array<number>(4).fill(3-winner),...Array<number>(Math.floor(random()*5)).fill(winner)];
    for(let k=falls.length-1;k>0;k--){const j=Math.floor(random()*(k+1));[falls[k],falls[j]]=[falls[j],falls[k]];}
    falls.push(3-winner);
    let before:{killer:Entry;victim:Entry}|undefined;
    for(const [k,team] of falls.entries()){
      const victim=pick(alive(team)),killer=pick(alive(3-team),e=>e.p.skill);
      const helper=random()<0.3?pick(round.filter(e=>e.p.team===killer.p.team&&e!==killer)):undefined;
      victim.alive=false;victim.p.deaths++;
      killer.frags++;killer.p.kills++;killer.damage+=helper?62:100;
      if(helper){helper.damage+=38;helper.p.assists++;}
      if(random()<0.45)killer.hs++;
      if(!k){killer.opening=true;victim.opened=true;}
      if(before?.killer===victim)before.victim.traded=true;
      before={killer,victim};
      for(const t of [1,2]){
        const own=alive(t),others=alive(3-t);
        if(own.length===1&&others.length&&!own[0].clutch)own[0].clutch=others.length;
      }
    }
    round.filter(e=>e.p.team===winner).sort((a,b)=>b.frags-a.frags||b.damage-a.damage)[0].p.mvps++;
    now[winner-1]++;
    const planted=random()<0.6,ending=planted&&random()<0.5?(sideOf(winner)==='T'?'exploded':'defused'):planted?'planted':undefined;
    return {n,map,winner,ct:side1==='CT'?1:2,score:[...now],complete:true,observed:true,planted,ending,
      players:round.map(({p,...e})=>({steam:p.steam,name:p.name,team:p.team,side:sideOf(p.team),
        kills:p.kills,assists:p.assists,deaths:p.deaths,mvps:p.mvps,score:p.kills*2+p.assists,
        utility:Math.floor(random()*25),equipment:pistol?800+50*Math.floor(random()*5):eco===p.team?1200+50*Math.floor(random()*12):3900+50*Math.floor(random()*30),
        cash:pistol?50*Math.floor(random()*4):50*Math.floor(random()*90),...e}))};
  });
}
const steam=(team:number,i:number)=>'demo-'+teams[team].name.toLowerCase()+'-'+(i+1);

/** The last game data of the series, which the result scene shows. */
function finalState(rounds:ReturnType<typeof play>,received:number){
  const end=rounds[rounds.length-1],team1Side=end.ct===1?'CT':'T',[a,b]=end.score;
  const team=(score:number)=>({score,consecutive_round_losses:0,timeouts_remaining:1,matches_won_this_series:0});
  return {
    provider:{name:'Counter-Strike: Global Offensive',appid:730},
    map:{mode:'competitive',name:end.map,phase:'gameover',round:end.n,team_ct:team(team1Side==='CT'?a:b),team_t:team(team1Side==='CT'?b:a),
      round_wins:Object.fromEntries(rounds.map(r=>[r.n,(r.winner===r.ct?'ct_win_':'t_win_')+(r.ending==='defused'?'defuse':r.ending==='exploded'?'bomb':'elimination')]))},
    round:{phase:'over',win_team:end.winner===end.ct?'CT':'T'},
    allplayers:Object.fromEntries(end.players.map((p,i)=>[p.steam,{name:p.name,observer_slot:(i+1)%10,team:p.side,activity:'playing',
      match_stats:{kills:p.kills,assists:p.assists,deaths:p.deaths,mvps:p.mvps,score:p.score},weapons:{},
      state:{health:p.alive?100:0,armor:0,helmet:false,flashed:0,smoked:0,burning:0,money:p.cash,round_kills:p.frags,round_killhs:p.hs,round_totaldmg:p.damage,equip_value:p.equipment}}])),
    ...mapStats(demoMatch,end.map,'demo'),events:{},team1Side,result:{status:'completed',wins1:2,wins2:1},received,since:received,
  };
}

/** Adds the example data. Returns false and changes nothing when the match is there already.
    Teams with the same name are used, and only an empty logo is filled in. */
export const addDemo=db.transaction((now=Date.now())=>{
  if(matchExists(demoMatch))return false;
  const maps=new Map((db.prepare('SELECT name,id FROM cs2_maps').all() as {name:string;id:number}[]).map(m=>[m.name,m.id]));
  const missing=veto.filter(v=>!maps.has(v.map)).map(v=>v.map);
  if(missing.length)throw Error('These maps are missing: '+missing.join(', ')+'. Add them under Tournaments, Maps.');
  const ids=teams.map((t,i)=>{
    const found=db.prepare('SELECT id FROM teams WHERE name=? COLLATE NOCASE AND id>0').pluck().get(t.name);
    const id=found??db.prepare('INSERT INTO teams(name,short_name) VALUES (?,?)').run(t.name,t.short).lastInsertRowid;
    db.prepare("UPDATE teams SET logo_url=? WHERE id=? AND coalesce(logo_url,'')=''").run(t.logo,id);
    t.players.forEach((name,j)=>db.prepare(`INSERT OR IGNORE INTO players(steam_id,nickname,first_name,last_name,picture_url,team_id)
      VALUES (?,?,'','',?,?)`).run(steam(i,j),name,t.picture(j),id));
    return id;
  });
  // Played yesterday, so the fixed OBS link does not take it for the match that just ended.
  const start=now-24*3600000,received=start+2.5*3600000;
  db.prepare("INSERT INTO matches(id,team1_id,team2_id,format,status,match_date) VALUES (?,?,?,'BO3','completed',?)")
    .run(demoMatch,...ids,new Date(start).toISOString().slice(0,19).replace('T',' '));
  const random=dice(2026);
  let order=0,rounds:ReturnType<typeof play>=[];
  veto.forEach((v,i)=>{
    const [a,b]=v.score??[0,0];
    db.prepare(`INSERT INTO match_maps(match_id,map_id,map_number,veto_number,veto_type,veto_team,team1_started_as,status,team1_score,team2_score,winner_team)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(demoMatch,maps.get(v.map),v.score?++order:null,i+1,v.type,v.team,v.side??null,v.score?'completed':'upcoming',a,b,v.score?(a>b?1:2):null);
    if(!v.score)return;
    rounds=play(v.map,v.side!,v.score,random);
    for(const r of rounds)db.prepare('INSERT INTO rounds VALUES (?,?,?,?)').run(demoMatch,v.map,r.n,JSON.stringify(r));
  });
  db.prepare('INSERT INTO results VALUES (?,?)').run(demoMatch,JSON.stringify(finalState(rounds,received)));
  return true;
});

if(require.main===module){
  initializeDatabase();
  installProduction();
  console.log(addDemo()?'Added Northwind, Redshift and their BO3. Restart the server if it is running, so it shows the final result.'
    :'The example match is there already. Nothing was changed.');
}
