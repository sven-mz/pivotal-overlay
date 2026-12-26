import test from 'node:test';
import assert from 'node:assert/strict';
import {onScreen,sponsorsOn} from '../src/director/sponsors.ts';

const some=(n,main=0)=>Array.from({length:n},(_,i)=>({id:i+1,seconds:5,group_name:i+1===main?'Main':'Partner',screens:'["game","teams"]'}));
const ids=list=>list.map(s=>s.id);
test('sponsors stay on screen while there is room and then take turns in even groups',()=>{
  for(const n of [1,2,6])for(const now of [0,7000,99000])assert.deepEqual(ids(onScreen(some(n),6,now)),ids(some(n)));
  assert.deepEqual([0,4999,5000,10000].map(t=>ids(onScreen(some(8),6,t))),[[1,2,3,4],[1,2,3,4],[5,6,7,8],[1,2,3,4]]);
  // Nobody is left out, whatever the number.
  for(let n=3;n<20;n++)assert.deepEqual([...new Set(Array.from({length:n},(_,i)=>ids(onScreen(some(n),2,i*5000))).flat())].length,n);
});
test('the main sponsor comes first and stays while partners take turns',()=>{
  const list=sponsorsOn(some(4,3),'game');
  assert.deepEqual(ids(list),[3,1,2,4]);
  assert.deepEqual([0,5000,10000,15000].map(t=>ids(onScreen(list,2,t))),[[3,1],[3,2],[3,4],[3,1]]);
});
test('cards above the HUD keep its sponsors, and one chosen by hand stands alone',()=>{
  for(const scene of ['game','round','ace','clutchWin','roundMvp','scoreboard','playerCard','teams'])assert.equal(sponsorsOn(some(2),scene).length,2);
  for(const scene of ['veto','end'])assert.equal(sponsorsOn(some(2),scene).length,0);
  assert.deepEqual(ids(sponsorsOn(some(5),'game',4)),[4]);
  assert.deepEqual(ids(sponsorsOn(some(5),'veto',4)),[4]);
  assert.equal(sponsorsOn(some(5),'game',9).length,5);
});
import {awaitsGame,defaults,detectClutch,onAir} from '../src/director/program.ts';

function game(ct,t) {
  const allplayers={};
  for(let i=0;i<5;i++) {
    allplayers['c'+i]={team:'CT',state:{health:i<ct?80:0}};
    allplayers['t'+i]={team:'T',state:{health:i<t?40:0}};
  }
  return {map:{phase:'live',round:7,name:'de_nuke'},round:{phase:'live'},allplayers};
}

test('focus follows both sides from 1v5 through duel, then releases',()=>{
  for (const n of [5,4,3,2,1]) {
    const focus=detectClutch({...game(1,n),player:{steamid:'c0'}});
    assert.equal(focus.label,'1v'+n);
    assert.equal(focus.duel,n===1);
    assert.equal(focus.solo?.steamid,n===1?undefined:'c0');
    assert.equal(onAir(defaults,focus),true);
  }
  const reverse=detectClutch({...game(4,1),team1Side:'T'});
  assert.equal(reverse.left[0].steamid,'t0');
  assert.equal(reverse.solo.steamid,'t0');
  for(const sample of [game(1,0),game(0,1),game(2,2),game(5,5)]) assert.equal(detectClutch(sample),null);
});
test('auto clutch follows the observer while manual focus and duels ignore perspective',()=>{
  for(const [ct,t,solo,enemy] of [[1,3,'c0','t0'],[5,1,'t0','c0']]){
    const sample=game(ct,t);
    const observe=steamid=>detectClutch({...sample,player:{steamid}});
    assert.equal(onAir(defaults,detectClutch(sample)),false);
    assert.equal(onAir(defaults,observe(solo)),true);
    assert.equal(onAir({...defaults,clutch:false},observe(solo)),false);
    assert.equal(onAir(defaults,observe(enemy)),false);
    const take={...defaults,override:{round:'de_nuke/7',focus:true}};
    assert.equal(onAir(take,observe(enemy)),true);
    assert.equal(onAir({...take,override:null},observe(enemy)),false);
    assert.equal(onAir(defaults,observe(solo)),true);
  }
  for(const steamid of [undefined,'c0','t0']){
    assert.equal(onAir(defaults,detectClutch({...game(1,1),player:{steamid}})),true);
  }
});
test('ignore missing data, warmup, freeze time, game over and round end',()=>{
  for(const phase of ['warmup','gameover','intermission']) {
    const sample=game(1,2);sample.map.phase=phase;
    assert.equal(detectClutch(sample),null);
  }
  for(const phase of ['over','freezetime']) assert.equal(detectClutch({...game(1,1),round:{phase}}),null);
  const broken=game(1,1);delete broken.allplayers.t1.state;
  assert.equal(detectClutch(broken),null);
});
test('manual takes are scoped to a round and clear always wins',()=>{
  const focus=detectClutch(game(1,2));
  assert.equal(onAir({...defaults,clutch:false},focus),false);
  assert.equal(onAir({...defaults,duel:false},detectClutch(game(1,1))),false);
  for(const mode of ['manual','assist']){
    const program={...defaults,mode};
    assert.equal(onAir(program,focus),false);
    program.override={round:focus.round,focus:true};
    assert.equal(onAir(program,focus),true);
    assert.equal(onAir({...program,clear:true},focus),false);
    assert.equal(onAir(program,{...focus,round:'de_nuke/8'}),false);
  }
});

import {cardPlayer,cueAt,ruleFor,runningOrder,topPlayer} from '../src/director/automation.ts';
import {callout,notice} from '../src/huds/pivotal-one/callouts.ts';
const order=(sample,match={},p=defaults)=>runningOrder(sample,match,p).map(s=>s.options.join('|'));
/** Every scene in turn with the second it starts. */
function rundown(sample,match={},p=defaults,until=400){
  const steps=runningOrder(sample,match,p),list=[];
  for(let t=0;t<until;t++){
    const scene=cueAt(steps,p,t).scene||'game';
    if(list.at(-1)?.[0]!==scene)list.push([scene,t]);
  }
  return list;
}
test('incomplete rosters do not produce a clutch',()=>{
 const sample=game(1,4);
 delete sample.allplayers.c4;
 assert.equal(detectClutch(sample),null);
});
test('broadcast events obey the game phase',()=>{
 const sample=game(1,1);
 sample.map.round=16;
 sample.round.phase='freezetime';
 assert.deepEqual(rundown(sample),[['economy',0]]);
 sample.round={phase:'over',win_team:'CT'};
 sample.events={ace:'Hero',clutch:{count:3}};
 assert.deepEqual(rundown(sample),[['round',0],['ace',3],['game',7]]);
 // They are part of the HUD: a rule from before does not count, the layer does.
 const old={...defaults,rules:{ace:{enabled:false,duration:9,priority:1,cooldown:0,transition:'cut'}}};
 assert.deepEqual(rundown(sample,{},old),[['round',0],['ace',3],['game',7]]);
 assert.equal(ruleFor(old,'ace').enabled,true);
 assert.deepEqual(rundown(sample,{},{...defaults,hidden:['moments']}),[['game',0]]);
 sample.map.phase='gameover';
 assert.deepEqual(order(sample,{format:'BO1'}),['results','mvp','results']);
 // The result comes at once, it says itself who won.
 assert.deepEqual(rundown(sample,{format:'BO1'})[0],['results',0]);
});
test('the show after a map leads to the break, the series or the winner',()=>{
  const final=status=>({map:{phase:'gameover',round:20,name:'de_nuke'},result:{status,wins1:2,wins2:0}});
  const bo3={format:'BO3'};
  assert.deepEqual(rundown(final('live'),bo3,defaults,110),[['results',0],['mvp',15],['break',25],['results',45],['mvp',60],['break',70],['results',90],['mvp',105]]);
  assert.deepEqual(rundown({...final('live'),sponsored:true},bo3,defaults,60).slice(2),[['break',25],['sponsor',45],['results',55]]);
  assert.deepEqual(rundown(final('completed'),bo3),[['results',0],['mvp',15],['break',25]]);
  assert.equal(rundown(final('completed'),{...bo3,decides_event:1}).at(-1)[0],'champion');
  assert.equal(rundown(final('completed'),{...bo3,decides_event:0}).at(-1)[0],'break');
  // Without the later scenes the last one stays, instead of a HUD for a finished map.
  const off={enabled:false,duration:0,priority:1,cooldown:0,transition:'cut'};
  assert.deepEqual(rundown(final('live'),bo3,{...defaults,rules:{break:off,mvp:off}}),[['results',0]]);
});
test('the show before a map follows the warmup and the planned start',()=>{
  assert.deepEqual(order(null,{status:'upcoming'}),['starting']);
  for(const status of ['live','completed'])assert.deepEqual(order(null,{status}),[]);
  const since=Date.UTC(2026,11,20,18,0),warmup=series=>({since,series,map:{phase:'warmup',round:0,name:'de_nuke'}});
  assert.deepEqual(rundown(warmup({played:0,veto:1})),[['teams',0],['veto',12],['loading',62]]);
  assert.deepEqual(rundown(warmup({played:0,veto:0})),[['teams',0],['loading',12]]);
  assert.deepEqual(rundown(warmup({played:1,veto:1})),[['loading',0]]);
  // Ten minutes early: the intro ends at the start.
  assert.deepEqual(rundown(warmup({played:0,veto:1}),{match_date:'2026-12-20 18:10:00'},defaults,700),
    [['starting',0],['teams',538],['veto',550],['loading',600]]);
  assert.equal(rundown(warmup({played:0,veto:1}),{match_date:'2026-12-21 18:00:00'})[0][0],'teams');
});
test('breaks keep the game visible once play can resume',()=>{
  const at=(phase,ct,t,round,clock)=>({map:{phase,name:'de_nuke',round:ct+t,team_ct:{score:ct},team_t:{score:t}},
    round:{phase:round,...(round==='over'&&{win_team:'CT'})},phase_countdowns:{phase:clock}});
  // A short break ends before the scoreboard has had its time, so it shows nothing else.
  assert.deepEqual(rundown(at('intermission',7,5,'over'),{},defaults,18),[['round',0],['scoreboard',3]]);
  assert.deepEqual(rundown(at('intermission',12,12),{},defaults,15),[['scoreboard',0]]);
  assert.deepEqual(rundown(at('intermission',12,12),{},defaults,90),[['scoreboard',0],['break',15]]);
  // A short technical pause leaves the game alone. In a long one scenes take turns.
  for(const clock of ['paused','technical']){
    assert.deepEqual(rundown(at('live',3,2,'freezetime',clock),{},defaults,60),[['game',0]]);
    assert.equal(rundown(at('live',3,2,'freezetime',clock),{},defaults,61).at(-1)[0],'break');
    const sample={...at('live',3,2,'freezetime',clock),sponsored:true,allplayers:{a:{team:'CT',match_stats:{kills:3,deaths:1}}}};
    assert.deepEqual(rundown(sample,{},defaults,110),[['game',0],['scoreboard',60],['break',75],['sponsor',95],['scoreboard',105]]);
  }
  assert.deepEqual(rundown(at('intermission',14,13),{},defaults,15),[['scoreboard',0]]);
  assert.deepEqual(rundown(at('live',7,5,'freezetime')),[['economy',0]]);
  assert.deepEqual(rundown(at('live',3,2,'freezetime','timeout_ct')),[['economy',0]]);
  assert.deepEqual(rundown(at('live',12,12,'freezetime')),[['economy',0]]);
  const off={...defaults,rules:{scoreboard:{enabled:false,duration:15,priority:95,cooldown:0,transition:'fade'}}};
  assert.deepEqual(rundown(at('intermission',14,13),{},off),[['break',0]]);
  assert.deepEqual(rundown(at('live',3,2,'live','defuse')),[['game',0]]);
});
test('the scoreboard covers the one of CS2 in a break',async()=>{
  const {covers}=await import('../src/director/program.ts');
  const at=phase=>({map:{phase}});
  assert.deepEqual(['intermission','live','timeout_ct'].map(p=>covers('scoreboard',at(p))),[true,false,false]);
  assert.deepEqual([covers('game',at('intermission')),covers('history',at('live'))],[false,true]);
  // No card of a player holds it up after the last round of a half.
  const end={map:{phase:'intermission',name:'de_nuke',round:12},round:{phase:'over',win_team:'CT'},events:{ace:'a'},allplayers:{a:{team:'CT',state:{round_kills:5}}}};
  assert.deepEqual(rundown(end,{},defaults,5),[['round',0],['scoreboard',3]]);
});
test('half time starts with the scoreboard and then keeps the picture covered',()=>{
  const stats=(kills,deaths)=>({team:'CT',state:{health:100},match_stats:{kills,deaths}});
  const pause={map:{phase:'intermission',name:'de_nuke',round:12,round_wins:{1:'ct_win_time'},team_ct:{score:7},team_t:{score:5}},round:{phase:'freezetime'},phase_countdowns:{phase:'intermission'},
    allplayers:{a:stats(9,4),b:stats(9,2),c:stats(3,0)},sponsored:true};
  assert.equal(topPlayer(pause),'b');
  const bo3={format:'BO3'};
  assert.deepEqual(rundown(pause,bo3,defaults,70),[['scoreboard',0],['history',15],['break',25],['sponsor',45],['break',55]]);
  // A single map has a break too, so the sponsors of the pause are seen.
  assert.deepEqual(rundown(pause,{format:'BO1'},defaults,66),[['scoreboard',0],['history',15],['break',25],['sponsor',45],['break',55]]);
  assert.deepEqual(rundown(pause,bo3,{...defaults,hidden:['sponsor']},90).at(-1),['break',25]);
  // The last scene of a turn announces the first one.
  assert.deepEqual(cueAt(runningOrder(pause,bo3,defaults),defaults,54),{scene:'sponsor',next:'break',left:1});
  // A duration of 0 holds the scene.
  const held={...defaults,rules:{scoreboard:{enabled:true,duration:0,priority:95,cooldown:0,transition:'fade'}}};
  assert.deepEqual(rundown(pause,bo3,held),[['scoreboard',0]]);
});
test('a player on a run gets a short card before the economy',()=>{
  const buy={map:{phase:'live',name:'de_nuke',round:7},round:{phase:'freezetime'},events:{hot:{id:'b',kills:7,rounds:3}},
    allplayers:{a:{team:'CT',match_stats:{kills:20,deaths:1}},b:{team:'T',match_stats:{kills:9,deaths:4}}}};
  assert.deepEqual(rundown(buy),[['playerCard',0],['economy',6]]);
  assert.deepEqual(rundown(buy,{},{...defaults,card:{...defaults.card,seconds:9}}),[['playerCard',0],['economy',9]]);
  assert.equal(cardPlayer(buy),'b');
  assert.equal(cardPlayer({...buy,events:{}}),'a');
  assert.deepEqual(rundown({...buy,events:{}}),[['playerCard',0],['economy',10]]);
  const off={...defaults,rules:{playerCard:{enabled:false,duration:10,priority:1,cooldown:0,transition:'fade'}}};
  assert.deepEqual(rundown(buy,{},off),[['economy',0]]);
});
test('only a strong round gets an MVP card',()=>{
  const over=(kills,eco)=>rundown({map:{phase:'live',name:'de_nuke',round:5},round:{phase:'over',win_team:'CT'},events:{eco},
    allplayers:{a:{team:'CT',state:{round_kills:kills}},b:{team:'T',state:{round_kills:4}}}}).map(([s])=>s);
  for(const [kills,eco] of [[3,false],[2,true]])assert.deepEqual(over(kills,eco),['round','roundMvp','game']);
  for(const [kills,eco] of [[2,false],[1,true]])assert.deepEqual(over(kills,eco),['round','game']);
});
test('the HUD says why the match has stopped',()=>{
  const at=(ct,t,phase,round,clock)=>notice({map:{phase,name:'de_nuke',team_ct:{score:ct},team_t:{score:t}},round:{phase:round},phase_countdowns:{phase:clock}},24,3);
  assert.deepEqual(at(12,12,'intermission'),{name:'Overtime',detail:'first to 16'});
  assert.deepEqual(at(15,15,'live','freezetime'),{name:'Overtime 2',detail:'first to 19'});
  assert.equal(at(5,3,'live','freezetime','paused').name,'Technical pause');
  for(const game of [at(7,5,'intermission'),at(14,13,'intermission')])assert.deepEqual(game,{name:'Halftime'});
  for(const game of [at(12,12,'live','live'),at(5,3,'live','freezetime','timeout_ct'),at(12,12,'live','freezetime','timeout_ct')])assert.equal(game,undefined);
});
test('callouts name the one thing that matters for a team',()=>{
  const rules={reg:24,half:3,format:'BO3',wins:[1,0]};
  const at=(ct,t,phase='freezetime',more={})=>({map:{phase:'live',name:'de_nuke',round:ct+t,
    team_ct:{score:ct,timeouts_remaining:2},team_t:{score:t}},round:{phase},...more});
  assert.equal(callout(at(12,9),'CT',0,rules,0),'Match point');
  assert.equal(callout(at(12,9),'CT',1,rules,0),'Map point');
  assert.equal(callout(at(12,12),'CT',0,rules,0),undefined);
  assert.equal(callout(at(15,14),'CT',0,rules,0),'Match point');
  assert.equal(callout(at(18,16),'CT',0,rules,0),'Match point');
  assert.equal(callout(at(21,20),'CT',1,rules,0),'Map point');
  assert.equal(callout(at(17,16),'CT',0,rules,0),undefined);
  // Rounds 11 and 12 were won on the other side, before half time.
  const run=at(6,7);
  run.map.round_wins={10:'ct_win_time',11:'t_win_bomb',12:'t_win_bomb',13:'ct_win_time'};
  assert.equal(callout(run,'CT',0,rules,0),'3 rounds in a row');
  assert.equal(callout(run,'T',1,rules,0),undefined);
  const pause=at(12,9,'freezetime',{phase_countdowns:{phase:'timeout_ct'}});
  assert.equal(callout(pause,'CT',0,rules,0),'Timeout, 2 left');
  const won=at(5,3,'over',{events:{eco:true}});
  won.round.win_team='CT';
  assert.equal(callout(won,'CT',0,rules,0),'Eco win');
  assert.equal(callout(won,'T',1,rules,0),undefined);
  const open=at(5,3,'live',{events:{opening:{id:'a',name:'ropz',at:1000}},allplayers:{a:{team:'CT'}}});
  assert.equal(callout(open,'CT',0,rules,6000),'Opening kill, ropz');
  assert.equal(callout(open,'CT',0,rules,7000),undefined);
  // The bomb or an AWP changing hands is news too. The newer of it and the opening kill wins.
  const items={CT:{kind:'awp',name:'ropz',at:3000},T:{kind:'bombDropped',name:'b',at:500}};
  const loose=at(5,3,'live',{events:{...open.events,items},allplayers:{a:{team:'CT'}}});
  assert.equal(callout(loose,'CT',0,rules,6000),'AWP picked up, ropz');
  assert.equal(callout(loose,'T',1,rules,6000),'Bomb dropped');
  assert.equal(callout(loose,'T',1,rules,6600),undefined);
  items.CT.at=500;
  assert.equal(callout(loose,'CT',0,rules,6000),'Opening kill, ropz');
  items.T={kind:'bombPicked',name:'b',at:5000};
  assert.equal(callout(loose,'T',1,rules,6000),'Bomb picked up, b');
  // Three and four kills beat the opening kill and the map point, for six seconds.
  const multi={CT:{id:'a',name:'ropz',count:3,at:2000},T:{id:'b',name:'m0NESY',count:4,at:3000}};
  const spree=at(12,9,'live',{events:{...open.events,multi},allplayers:{a:{team:'CT'}}});
  assert.equal(callout(spree,'CT',0,rules,6000),'3K, ropz');
  assert.equal(callout(spree,'T',1,rules,6000),'4K, m0NESY');
  assert.equal(callout(spree,'CT',0,rules,8000),'Match point');
  spree.round={phase:'over',win_team:'CT'};
  assert.equal(callout(spree,'CT',0,rules,6000),undefined);
  assert.equal(callout(spree,'T',1,rules,6000),'4K, m0NESY');
  assert.equal(callout(spree,'T',1,rules,9000),undefined);
});

import {matchPortraits} from '../src/director/roster.ts';
test('portrait fallback requires unique team and nick, never routes a camera',()=>{
  const p={steam_id:null,team_id:10,nickname:'Alex',camera_url:'private'};
  const v={name:'alex',team:'CT'};
  const map=(ps,live)=>matchPortraits(ps,live,'CT',10,20)[0];
  assert.equal(map([p],{a:v}).steam_id,'a');
  assert.equal(map([p],{a:v}).camera_url,undefined);
  assert.equal(map([p],{a:v,b:v}),p);
  assert.equal(map([p],{a:{...v,team:'T'}}),p);
  assert.equal(map([p,{...p,steam_id:'a'}],{a:v}),p);
  assert.equal(p.steam_id,null);
});

import {simulationDuration, simulationFrame} from '../src/huds/pivotal-one/timeline.ts';

test('match simulation runs through the broadcast and loops', () => {
  const frames = Array.from({length:simulationDuration}, (_,tick)=>simulationFrame(tick));
  assert.deepEqual(frames.filter(frame=>frame.elapsed===0).map(frame=>frame.scene),
    ['teams','loading','scoreboard','economy','game','game','bomb','bomb',
      'round','clutchWin','roundMvp','results','mvp','champion']);
  assert.ok(frames.every(frame=>frame.remaining>0));
  assert.deepEqual(simulationFrame(simulationDuration),frames[0]);
});

test('round banner, clutch win and round MVP share one countdown', () => {
  const frames = Array.from({length:simulationDuration}, (_,tick)=>simulationFrame(tick));
  const ending = frames.filter(frame=>frame.fixture==='clutchWin');
  assert.deepEqual(ending.map(frame=>frame.remaining),[11,10,9,8,7,6,5,4,3,2,1]);
});

test('the HUD names players who left, in a pause until they are back',async()=>{
  const {disconnected}=await import('../src/huds/pivotal-one/callouts.ts');
  const sample=(ct,t,absent,clock='live')=>({map:{phase:'live',name:'de_nuke'},phase_countdowns:{phase:clock},absent,
    allplayers:Object.fromEntries([...Array(ct).fill('CT'),...Array(t).fill('T')].map((team,i)=>[i,{team}]))});
  const a={name:'Ana',team:'CT',since:1000},b={name:'Ben',team:'T',since:2000},c={name:'Cy',team:'T',since:3000};
  assert.equal(disconnected(sample(4,5,[a]),5999),undefined);
  assert.deepEqual(disconnected(sample(4,5,[a]),6000),{name:'Ana disconnected',detail:'4 vs 5'});
  assert.equal(disconnected(sample(4,5,[a]),61000),undefined);
  assert.equal(disconnected(sample(4,5,[a],'paused'),999000).name,'Ana disconnected');
  assert.deepEqual(disconnected({...sample(4,4,[a,b]),team1Side:'T'},9000),{name:'Ben and Ana disconnected',detail:'4 vs 4'});
  assert.equal(disconnected(sample(4,3,[a,b,c]),9000).name,'3 players disconnected');
  // Somebody else took the place.
  assert.equal(disconnected(sample(5,5,[a]),9000),undefined);
  assert.equal(disconnected(sample(5,5,undefined),9000),undefined);
});
test('a stopped stream and dropped frames are noticed, a wanted stop can be put aside',async()=>{
  const {notices,unwatched,watch}=await import('../src/director/obsWatch.ts');
  const say=(s,r=unwatched)=>notices(s,r).map(n=>n.key??n.text.split(' ')[1]);
  let w=watch(unwatched,{active:false},0);
  assert.deepEqual(say(w),[]);
  const run=(s,at,skipped,extra)=>watch(s,{active:true,total:at*60/1000,skipped,...extra},at);
  for(let t=0;t<=30000;t+=3000)w=run(w,t,0);
  assert.deepEqual(say(w),[]);
  // 5 of 100 frames over the last 30 seconds.
  w=run(w,33000,30);assert.deepEqual(say(w),[]);
  w=run(w,36000,120);assert.deepEqual(say(w),['drops']);
  assert.deepEqual(say(run(w,39000,120,{reconnecting:true})),['lost']);
  for(let t=39000;t<=69000;t+=3000)w=run(w,t,120);
  assert.deepEqual(say(w),[]);
  w=watch(w,{active:false},72000);assert.deepEqual(say(w),['stream1']);
  w=watch(w,{active:false},75000);assert.deepEqual(say(w),['stream1']);
  w=watch(w,{active:true,total:60,skipped:0},78000);assert.deepEqual(say(w),[]);
  w=watch(w,{active:false},81000);assert.deepEqual(say(w),['stream2']);
  assert.deepEqual(say(unwatched,w),['record2']);
});
test('a match is late for an hour after its planned start',async()=>{
  const {isLate}=await import('../src/director/automation.ts');
  const at=Date.UTC(2026,11,24,18),match={match_date:'2026-12-24 18:00:00'};
  assert.deepEqual([-1,0,3599999,3600000].map(ms=>isLate(match,at+ms)),[false,true,true,false]);
  assert.equal(isLate({},at),false);
});
test('a live match without game data gets Technical issues until the data is steady',async()=>{
  const {troubleNow}=await import('../src/director/automation.ts');
  const live={id:'a',status:'live'},from=1e6,at=(ms,phase='live')=>({received:from+ms,map:{phase}});
  assert.equal(troubleNow(undefined,at(0),live,from+15000),undefined);
  const on=troubleNow(undefined,at(0),live,from+15001);
  assert.deepEqual(on,{id:'a',since:from+15000});
  // Silence is normal before the first data, between maps and outside a live match.
  for(const [game,match] of [[null,live],[at(0,'warmup'),live],[at(0,'gameover'),live],[at(0),{id:'a',status:'upcoming'}],[at(0),{id:'a',status:'completed'}],[at(0),null]])
    assert.equal(troubleNow(undefined,game,match,from+99000),undefined);
  // A restarted server knows no data, which does not end it. Another match does.
  assert.equal(troubleNow(on,null,live,from+30000),on);
  assert.equal(troubleNow(on,null,{...live,id:'b'},from+30000),undefined);
  const back=troubleNow(on,at(40000),live,from+40000);
  assert.equal(back.back,from+40000);
  assert.equal(troubleNow(back,at(42900),live,from+42900),back);
  assert.equal(troubleNow(back,at(43000),live,from+43000),undefined);
  // Data that stops again starts the wait again. The other modes do not wait.
  assert.deepEqual(troubleNow(back,at(40000),live,from+46001),on);
  assert.equal(troubleNow(on,at(40000),live,from+40000,0),undefined);
  // A server that restarted during a map says since when it waits. Data that comes counts more.
  assert.equal(troubleNow(undefined,null,live,from+15000,3000,from),undefined);
  assert.deepEqual(troubleNow(undefined,null,live,from+15001,3000,from),on);
  assert.equal(troubleNow(on,null,live,from+15001,3000,from+15000),on);
  assert.equal(troubleNow(undefined,at(20000),live,from+21000,3000,from),undefined);
  assert.equal(troubleNow(undefined,null,{...live,status:'completed'},from+99000,3000,from),undefined);
});
test('the scene list shows every scene on offer once',async()=>{
  const {moments,offered,sceneGroups,sceneNamed}=await import('../src/director/program.ts');
  assert.ok(offered.every(([k])=>!moments.includes(k)));
  // Links from before lead somewhere.
  for(const [old,now] of Object.entries({half:'scoreboard',series:'break',match:'teams',vetoStrip:'veto',technical:'game',ace:'ace',veto:'veto'}))assert.equal(sceneNamed(old),now);
  for(const name of ['nonsense','toString',undefined])assert.equal(sceneNamed(name),undefined);
  assert.deepEqual(sceneGroups.flatMap(g=>g.scenes).sort(),offered.map(([k])=>k).sort());
});
test('match dates are relative and the next match comes first',async()=>{
  const {formatMatchDate,upcomingOf}=await import('../src/lib/dates.ts');
  const now=new Date(2026,11,20,9,0);
  const at=(day,hour)=>new Date(2026,11,day,hour).toISOString().slice(0,19).replace('T',' ');
  assert.equal(formatMatchDate(at(20,21),now),'Today, 21:00');
  assert.equal(formatMatchDate(at(21,15),now),'Tomorrow, 15:00');
  const list=[{id:1,status:'upcoming',match_date:at(22,10)},{id:2,status:'live',match_date:at(20,8)},{id:3,status:'upcoming',match_date:null},{id:4,status:'upcoming',match_date:at(21,10)}];
  assert.deepEqual(upcomingOf(list).map(m=>m.id),[4,1,3]);
});

test('matches without a tournament use 24 rounds and 3 per overtime side',()=>{
  const at=(round,rules)=>order({map:{phase:'live',round,name:'de_nuke'},round:{phase:'freezetime'},allplayers:{}},rules);
  // The server sends null for both rules when a match has no tournament.
  for(const rules of [{},{max_regulation_rounds:null,overtime_rounds_per_side:null}]){
    for(const round of [0,12,24])assert.deepEqual(at(round,rules),['economy']);
  }
});

test('the dashboard lists every gap once, soonest match first',async()=>{
  const {todos}=await import('../src/lib/readiness.ts');
  const players=n=>Array.from({length:5},(_,i)=>({team_id:n,steam_id:'s'+n+i}));
  const teams=[{id:1,logo_url:'/a'},{id:2,logo_url:null},{id:3,logo_url:'/c'}];
  const match=(id,a,b)=>({id,team1_id:a,team2_id:b,team1_name:'T'+a,team2_name:'T'+b,match_date:'2027-01-16 17:00:00'});
  const full={set:7,all:7};
  assert.deepEqual(todos([match('x',1,3)],teams,[...players(1),...players(3)],{x:full}),[]);
  const gaps=todos([match('x',1,2),match('y',2,3)],teams,[...players(1),...players(3)],{x:full,y:{set:2,all:7}});
  assert.deepEqual(gaps.map(g=>g.key),['players2','logo2','vetoy']);
});

test('the dashboard names connection problems, before the start only a pause',async()=>{
  const {dataTodos}=await import('../src/lib/readiness.ts');
  const keys=(state,status='live')=>dataTodos({id:'x',status,team1_name:'A',team2_name:'B'},state&&{age:500,held:false,outputs:1,playing:true,...state}).map(t=>t.key);
  assert.deepEqual(keys(undefined),[]);
  assert.deepEqual(keys({}),[]);
  assert.deepEqual(keys({age:null,outputs:0,playing:false}),['datax','obsx']);
  assert.deepEqual(keys({age:9000}),['datax']);
  assert.deepEqual(keys({held:true}),['datax']);
  assert.deepEqual(keys({age:null,outputs:0,playing:false},'upcoming'),[]);
  assert.deepEqual(keys({held:true,outputs:0},'upcoming'),['datax']);
  // Between two maps the server may be silent.
  assert.deepEqual(keys({age:90000,playing:false}),[]);
});

test('the kill feed keeps a round until the next one starts',async()=>{
  const {feedRound}=await import('../src/hooks/useKillFeed.ts');
  const at=(round,phase,name='de_nuke',map='live')=>({map:{name,round,phase:map},round:{phase}});
  const live=feedRound('',at(4,'live'));
  assert.equal(feedRound(live,at(4,'over')),live);
  assert.equal(feedRound(live,at(5,'over')),live);
  const next=feedRound(live,at(5,'freezetime'));
  assert.notEqual(next,live);
  assert.equal(feedRound(next,at(5,'live')),next);
  // Opened while a round is over: the next round still starts with an empty feed.
  const late=feedRound('',at(5,'over'));
  assert.notEqual(feedRound(late,at(5,'freezetime')),late);
  assert.notEqual(feedRound(live,at(0,'over','de_mirage')),live);
});
test('timed scenes follow the local clock',async()=>{
  const {localProgram}=await import('../src/director/program.ts');
  const taken={...defaults,scene:'sponsor',seconds:20,takenAt:1000};
  // This computer is 30 seconds ahead and gets the message 5 seconds after the take.
  assert.equal(localProgram(taken,6000,36000).takenAt,31000);
  assert.equal(localProgram(defaults,6000,36000).takenAt,0);
  assert.deepEqual(localProgram({...defaults,shown:{feed:9000}},6000,36000).shown,{feed:39000});
  assert.equal(localProgram(taken,undefined,36000).takenAt,1000);
});

test('parts of the HUD wait for game data, full-screen scenes do not',()=>{
  const none={player:''},game={map:{name:'de_mirage'}};
  for(const scene of ['scoreboard','economy','playerCard']){
    assert.equal(awaitsGame(scene,none,null),true,scene);
    assert.equal(awaitsGame(scene,none,game),false,scene);
  }
  assert.equal(awaitsGame('playerCard',{player:'7'},null),false);
  for(const scene of ['game','starting','teams','break','results'])assert.equal(awaitsGame(scene,none,null),false,scene);
});

test('round history is offered, waits for a map and starts by itself only in a break',async()=>{
  const {gameScenes,offered}=await import('../src/director/program.ts');
  const {autoScenes}=await import('../src/director/automation.ts');
  assert.ok(offered.some(([k])=>k==='history')&&gameScenes.includes('history')&&autoScenes.includes('history'));
  const at=(phase,clock)=>order({map:{phase,name:'de_nuke',round:12,round_wins:{1:'ct_win_time'}},round:{phase:'freezetime'},phase_countdowns:{phase:clock},
    allplayers:{a:{team:'CT',match_stats:{kills:5,deaths:1}}}});
  assert.ok(at('intermission').includes('history'));
  for(const other of [at('live'),at('live','timeout_ct'),at('warmup'),at('gameover')])assert.ok(!other.includes('history'));
});
test('the kill map follows the round history once there are kills',()=>{
  const pause=kills=>({map:{phase:'intermission',name:'de_nuke',round:12,round_wins:{1:'ct_win_time'}},round:{phase:'freezetime'},kills,allplayers:{}});
  assert.deepEqual(rundown(pause([[1,1,1,0,0,0]]),{format:'BO3'},defaults,90),[['scoreboard',0],['history',15],['killMap',25],['break',37]]);
  assert.deepEqual(rundown(pause([]),{format:'BO3'},defaults,90),[['scoreboard',0],['history',15],['break',25]]);
  assert.deepEqual(rundown({...pause([[1,1,1,0,0,0]]),replay:7},{format:'BO3'},defaults,90),[['scoreboard',0],['history',15],['killMap',25],['replay',37],['break',67]]);
});
test('all times in the game data follow the clock of this computer',async()=>{
  const {localGame}=await import('../src/director/program.ts');
  const news=()=>({at:4000}),data=()=>({received:5000,since:3000,events:{opening:news(),multi:{CT:news(),T:news()},items:{CT:news(),T:news()}}});
  const moved={at:34000};
  assert.deepEqual(localGame(data(),6000,36000),{received:35000,since:33000,events:{opening:moved,multi:{CT:moved,T:moved},items:{CT:moved,T:moved}}});
  // Without a send time the data counts as just received.
  assert.equal(localGame(data(),undefined,36000).received,36000);
  assert.deepEqual(localGame({received:5000},6000,36000),{received:35000});
});
test('the demo player names rounds and finds the one being played',async()=>{
  const {clock,roundAt,roundName}=await import('../src/director/playback.ts');
  const rounds=[{t:500,map:'de_nuke',round:0,warmup:true,score:[0,0]},{t:60000,map:'de_nuke',round:0,warmup:false,score:[0,0]},{t:90000,map:'de_nuke',round:1,warmup:false,score:[0,1]}];
  assert.deepEqual([0,60000,89999,1e6].map(t=>roundAt(rounds,t)),[0,1,1,2]);
  assert.deepEqual(rounds.map(roundName),['Warmup','Round 1, 0 : 0','Round 2, 0 : 1']);
  assert.deepEqual([clock(61000),clock(3661000)],['1:01','1:01:01']);
});
test('a queue takes the place of the standard order for its moment only',async()=>{
  const {planOf,startOf,withScene}=await import('../src/director/automation.ts');
  const at=(phase,round,more={})=>({map:{phase,name:'de_nuke',round:7},round:{phase:round},...more});
  const queued=(stage,items,from=0)=>({...defaults,queue:{[stage]:{items,from}}});
  const items=[{scene:'sponsor',seconds:8},{scene:'history',seconds:5},{scene:'economy',seconds:0}];
  const buy=queued('buy',items);
  assert.deepEqual(rundown(at('live','freezetime'),{},buy),[['sponsor',0],['history',8],['economy',13]]);
  assert.deepEqual(rundown(at('live','live'),{},buy),[['game',0]]);
  assert.deepEqual(rundown(at('intermission','freezetime'),{},buy,12),[['scoreboard',0]]);
  // Without a scene that stays, the HUD returns in the buy time, breaks take turns and the last scene stays after a map.
  const two=items.slice(0,2);
  assert.deepEqual(rundown(at('live','freezetime'),{},queued('buy',two),30),[['sponsor',0],['history',8],['game',13]]);
  assert.deepEqual(rundown(at('intermission','freezetime'),{},queued('intermission',two),20),[['sponsor',0],['history',8],['sponsor',13]]);
  assert.deepEqual(rundown(at('gameover','over'),{},queued('gameover',two),60),[['sponsor',0],['history',8]]);
  assert.deepEqual(rundown(at('live','freezetime'),{},queued('buy',[])),[['game',0]]);
  // The cards of the HUD come first, unless the queue was changed after them.
  const won={map:{phase:'gameover',name:'de_nuke',round:7},round:{phase:'over',win_team:'CT'}};
  assert.deepEqual(rundown(won,{},queued('gameover',two),60),[['sponsor',0],['history',8]]);
  assert.deepEqual(rundown(won,{},queued('gameover',two,5000),60),[['sponsor',0],['history',8]]);
  assert.equal(startOf(won,queued('gameover',two,5000),1000),5000);
  assert.equal(startOf(won,buy,1000),1000);
  // A card for a player on a run is left out when nobody is.
  const run=queued('buy',[{scene:'playerCard',seconds:6,run:true},{scene:'economy',seconds:0}]);
  assert.deepEqual(rundown(at('live','freezetime'),{},run),[['economy',0]]);
  assert.deepEqual(rundown(at('live','freezetime',{events:{hot:{id:'a'}}}),{},run),[['playerCard',0],['economy',6]]);

  const plan=(game,p=defaults,elapsed=0,veto=true)=>planOf(game,{format:'BO3',status:'live'},p,elapsed,veto);
  assert.deepEqual(plan(at('live','live')),{stage:'buy',running:false,own:false,rows:[{scene:'playerCard',seconds:6,run:true},{scene:'economy',seconds:0}]});
  assert.deepEqual(plan(null).rows.map(r=>r.scene),['teams','veto','loading']);
  assert.deepEqual(plan(null,defaults,0,false).rows.map(r=>r.scene),['teams','loading']);
  assert.equal(plan(at('live','live'),buy).rows,items);
  // While it runs, the first row is the one on air, and a change goes on from there.
  const running=plan(at('live','freezetime'),buy,10);
  assert.deepEqual(running,{stage:'buy',running:true,own:true,rows:items.slice(1),into:2,left:3,age:2000});
  assert.deepEqual(plan(at('intermission','freezetime'),defaults,20).rows.map(r=>r.scene),['break']);
  // The next buy time shows what opens it, and before that the card for a player on a run.
  const best={allplayers:{a:{team:'CT',state:{health:100},match_stats:{kills:9,deaths:1}}}};
  const live=round=>({map:{phase:'live',name:'de_nuke',round},round:{phase:'live'},...best});
  assert.deepEqual(plan(live(4)).rows,[{scene:'playerCard',seconds:10},{scene:'economy',seconds:0}]);
  assert.deepEqual(plan(live(5)).rows,[{scene:'playerCard',seconds:6,run:true},{scene:'scoreboard',seconds:10},{scene:'economy',seconds:0}]);
  assert.deepEqual(plan(won,defaults,1),{stage:'gameover',running:true,own:false,into:1,left:14,age:1000,rows:[{scene:'results',seconds:15},{scene:'mvp',seconds:10},{scene:'break',seconds:20}]});
  const extra={scene:'sponsor',seconds:10};
  assert.deepEqual(withScene({rows:items},extra).map(r=>r.scene),['sponsor','history','sponsor','economy']);
  assert.deepEqual(withScene({rows:[{scene:'economy',seconds:0}],into:3.2},extra),[{scene:'economy',seconds:4},extra,{scene:'economy',seconds:0}]);
  assert.deepEqual(withScene({rows:[]},extra),[extra]);
});
test('a queue follows the local clock',async()=>{
  const {localProgram}=await import('../src/director/program.ts');
  const q=from=>({...defaults,queue:{buy:{items:[],from}}});
  assert.equal(localProgram(q(1000),6000,36000).queue.buy.from,31000);
  assert.equal(localProgram(q(0),6000,36000).queue.buy.from,0);
});
test('buy times and timeouts take turns between the scoreboard, a player and the economy',()=>{
  const stats=(team,kills)=>({team,state:{health:100},match_stats:{kills,deaths:1}});
  const at=(round,more={})=>({map:{phase:'live',name:'de_nuke',round,round_wins:{[round]:'t_win_elimination'}},round:{phase:'freezetime'},
    allplayers:{a:stats('CT',20),b:stats('T',9),c:stats('T',12)},...more});
  assert.deepEqual(rundown(at(1)),[['playerCard',0],['economy',10]]);
  assert.deepEqual(rundown(at(4)),[['scoreboard',0],['economy',10]]);
  // Pistol rounds and the start of an overtime show the buys right away.
  for(const round of [0,12,24,27])assert.deepEqual(rundown(at(round)),[['economy',0]],String(round));
  assert.deepEqual(rundown(at(12),{max_regulation_rounds:30}),[['scoreboard',0],['economy',10]]);
  // A timeout shows what the buy time does not. In the first round of a half that is both.
  assert.deepEqual(rundown(at(4,{phase_countdowns:{phase:'timeout_t'}})),[['playerCard',0],['economy',10]]);
  assert.deepEqual(rundown(at(3,{phase_countdowns:{phase:'timeout_t'}})),[['scoreboard',0],['economy',15]]);
  assert.deepEqual(rundown(at(12,{phase_countdowns:{phase:'timeout_t'}})),[['scoreboard',0],['playerCard',15],['economy',25]]);
  // A player on a run goes first, and a rule that is off drops the scene.
  assert.deepEqual(rundown(at(3,{events:{hot:{id:'b',kills:7,rounds:3}}})),[['playerCard',0],['economy',6]]);
  const off={...defaults,rules:{scoreboard:{enabled:false,duration:15,priority:95,cooldown:0,transition:'fade'}}};
  assert.deepEqual(rundown(at(4),{},off),[['economy',0]]);
  // The card belongs to the team that won the last round.
  assert.equal(cardPlayer(at(5)),'c');
  assert.equal(cardPlayer(at(5,{round:{phase:'live'}})),'a');
});

test('a scene from the queue keeps what was chosen for it, and nothing from before',async()=>{
  const {planOf,withScene}=await import('../src/director/automation.ts');
  const {forCue}=await import('../src/director/program.ts');
  const item={scene:'replay',seconds:20,title:'Look at this',round:'de_nuke/7',sponsor:3};
  const p={...defaults,scene:'history',takenAt:1,seconds:5,title:'Old',player:'9',round:'de_nuke/1',sponsor:8,queue:{intermission:{items:[item,{scene:'break',seconds:0}],from:0}}};
  const pause={map:{phase:'intermission',name:'de_nuke',round:12},round:{phase:'freezetime'}};
  const cue=cueAt(runningOrder(pause,{},p),p,3);
  assert.deepEqual(cue,{scene:'replay',item,next:'break',left:17});
  const on=forCue(p,cue.item);
  assert.deepEqual([on.scene,on.title,on.round,on.sponsor,on.player,on.planned,on.seconds],['replay','Look at this','de_nuke/7',3,'',20,0]);
  // Changing a queue that already runs keeps them too.
  const plan=planOf(pause,{},p,3,false);
  assert.deepEqual(plan.rows[0],item);
  assert.equal(withScene(plan,{scene:'history',seconds:5})[0].round,'de_nuke/7');
  // An automatic scene has nothing of the one taken by hand before.
  const own=forCue(p);
  assert.deepEqual([own.scene,own.title,own.player,own.round,own.sponsor],[null,'','','',0]);
  // The card picks its player itself, unless one was chosen or the watched one is wanted.
  assert.equal(forCue(p,{scene:'playerCard',seconds:6}).scene,null);
  assert.equal(forCue(p,{scene:'playerCard',seconds:6,player:'4'}).player,'4');
  const seen=forCue(p,{scene:'playerCard',seconds:6,player:'observed'});
  assert.deepEqual([seen.scene,seen.player],['playerCard','']);
});

test('the next break can be planned while a round is live',async()=>{
  const {canPlan,planOf}=await import('../src/director/automation.ts');
  const live={map:{phase:'live',name:'de_nuke',round:4,round_wins:{1:'ct_win_time'}},round:{phase:'live'}};
  const plan=(game,p=defaults)=>planOf(game,{format:'BO3',status:'live'},p,3,true,[],'intermission');
  const standard=plan(live);
  assert.deepEqual([standard.stage,standard.running,standard.own,standard.age],['intermission',false,false,undefined]);
  assert.deepEqual(standard.rows.map(r=>r.scene),['scoreboard','history','killMap','replay','break']);
  assert.ok(plan({...live,sponsored:true}).rows.some(r=>r.scene==='sponsor'));
  // It is the same in the buy time, and a plan of its own comes back as it was made.
  assert.equal(plan({...live,round:{phase:'freezetime'}}).running,false);
  const items=[{scene:'replay',seconds:20,round:'de_nuke/2'},{scene:'break',seconds:0}],own={...defaults,queue:{intermission:{items,from:0}}};
  assert.deepEqual(plan(live,own).rows,items);
  // The break itself runs, whatever was looked at before.
  const pause={...live,map:{...live.map,phase:'intermission'},round:{phase:'freezetime'}};
  assert.equal(plan(pause,own).running,true);
  assert.deepEqual([null,live,pause,{map:{phase:'gameover'}}].map(g=>canPlan(g,'intermission')),[false,true,false,false]);
  // What turns out to be empty is left out.
  const empty={...defaults,queue:{intermission:{items:[{scene:'killMap',seconds:9},{scene:'replay',seconds:9},...items],from:0}}};
  assert.deepEqual(runningOrder(pause,{},empty).map(s=>s.options[0]),['replay','break']);
});
test('a timeout and the end of the map can be planned while a round is live',async()=>{
  const {canPlan,planOf}=await import('../src/director/automation.ts');
  const live={map:{phase:'live',name:'de_nuke',round:4},round:{phase:'live'},allplayers:{a:{team:'CT',match_stats:{kills:5,deaths:1}}}};
  const plan=(stage,format='BO3',p=defaults,match={})=>planOf(live,{format,status:'live',...match},p,3,true,[],stage);
  assert.deepEqual(plan('timeout').rows.map(r=>r.scene),['scoreboard','economy']);
  assert.deepEqual(plan('gameover').rows.map(r=>r.scene),['results','mvp','break']);
  assert.deepEqual(plan('gameover','BO1',defaults,{decides_event:true}).rows.map(r=>r.scene),['results','mvp','champion']);
  const items=[{scene:'sponsor',seconds:9}];
  assert.equal(plan('timeout','BO3',{...defaults,queue:{timeout:{items,from:0}}}).rows,items);
  assert.equal(canPlan({...live,phase_countdowns:{phase:'timeout_ct'}},'timeout'),false);
  assert.equal(canPlan({...live,map:{...live.map,phase:'gameover'}},'timeout'),false);
  // Without a sponsor the scene would be empty.
  const pause={...live,map:{...live.map,phase:'intermission'},sponsored:false},own={...defaults,queue:{intermission:{items:[...items,{scene:'break',seconds:0}],from:0}}};
  assert.deepEqual(runningOrder(pause,{},own).map(s=>s.options[0]),['break']);
});
test('an automatic scene stays the same when it is held',async()=>{
  const {sceneNow}=await import('../src/director/automation.ts');
  const game={map:{phase:'live',name:'de_nuke',round:4},replay:3,round:{phase:'freezetime'},player:{steamid:'b'},events:{hot:{id:'a',kills:6,rounds:3}},allplayers:{}};
  assert.deepEqual(sceneNow('playerCard',game,undefined,[{id:7,steam_id:'a'}]),{scene:'playerCard',title:'6 kills in 3 rounds',player:'7',round:'',sponsor:0});
  assert.equal(sceneNow('playerCard',game).player,'a');
  assert.equal(sceneNow('playerCard',game,{scene:'playerCard',seconds:5,player:'observed'}).player,'');
  assert.equal(sceneNow('replay',game).round,'de_nuke/3');
  assert.deepEqual(sceneNow('replay',game,{scene:'replay',seconds:5,round:'de_nuke/1',title:'Look',sponsor:2}),{scene:'replay',title:'Look',player:'',round:'de_nuke/1',sponsor:2});
});
test('a new shortcut takes a free key',async()=>{
  const {bindingsFrom}=await import('../src/director/keys.ts');
  assert.equal(bindingsFrom(null).next,'F4');
  const saved=bindingsFrom('{"cut":"F4","fade":"F3","clear":"F8","return":"F9"}');
  assert.deepEqual([saved.cut,saved.next],['F4','F1']);
});
test('OBS and CS2 count as ready through the fixed link and through a station',async()=>{
  const {connections}=await import('../src/lib/readiness.ts');
  const state=more=>{const {obs,data}=connections({age:null,held:false,outputs:0,...more});return [obs.ok,data.ok];};
  assert.deepEqual(state({}),[false,false]);
  assert.deepEqual(state({outputs:1,age:900}),[true,true]);
  assert.deepEqual(state({fixed:1,station:{name:'PC 1',age:900}}),[true,true]);
  assert.deepEqual(state({station:{name:'PC 1',age:null}}),[false,false]);
  assert.equal(connections({age:900,held:false,outputs:1,warning:'Ignored de_nuke'}).data.note,'Ignored de_nuke');
  assert.equal(connections(undefined),undefined);
});
test('global shortcuts leave the keys alone that other programs need',async()=>{
  const {shortcutOf,globalFrom}=await import('../src/director/keys.ts');
  const press=(key,code,mods='')=>shortcutOf({key,code,ctrlKey:mods.includes('c'),altKey:mods.includes('a'),shiftKey:mods.includes('s'),metaKey:mods.includes('m')});
  assert.equal(press('F8','F8'),'F8');
  assert.equal(press('F8','F8','ca'),'Ctrl+Alt+F8');
  assert.equal(press('1','Numpad1'),'num1');
  assert.equal(press('+','NumpadAdd','c'),'Ctrl+numadd');
  assert.equal(press('z','KeyY','cs'),'Ctrl+Shift+Z');
  assert.equal(press('!','Digit1','cs'),'Ctrl+Shift+1');
  for(const p of [['c','KeyC','c'],['@','KeyQ','ca'],['w','KeyW'],['F4','F4','a'],['Enter','NumpadEnter'],['F8','F8','m'],['Home','Home']])assert.equal(press(...p),undefined,p.join());
  assert.deepEqual([globalFrom(null).on,globalFrom('{"cut":""}').cut,globalFrom('{"cut":""}').clear],['','','Ctrl+Alt+F8']);
});
