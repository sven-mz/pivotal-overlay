const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const WebSocket = require('ws');
Object.assign(process.env, {RECORDINGS_DIR:require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'pivotal-rec-')),OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
let base;
before(async () => {
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
  db.exec("INSERT INTO teams (name,short_name) VALUES ('A','A'),('B','B')");
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('moments',1,2,'BO1')");
  db.exec(`INSERT INTO match_maps (match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
    VALUES ('moments',(SELECT id FROM cs2_maps WHERE name='de_mirage'),1,1,'pick','CT')`);
});
after(() => {
  for (const ws of wss.clients) ws.terminate();
  wss.close();
  server.close();
  db.close();
});
const write = (path,body) => fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer test'},body:JSON.stringify(body)});
const wait = () => new Promise(resolve=>setTimeout(resolve,15));

test('moments keep their start, and eco wins and opening kills are recorded',async()=>{
  const auth=await (await write('/gsi/token/moments',{})).json();
  const allplayers=Object.fromEntries(Array.from({length:10},(_,i)=>[String(i),{team:i<5?'CT':'T',name:'P'+i,observer_slot:i,
    state:{health:100,round_kills:0,equip_value:i<5?1000:5000},match_stats:{kills:0,deaths:0,assists:0}}]));
  const feed=async(phase,ct,round,clock)=>{
    const map={name:'de_mirage',phase,round:ct,team_ct:{score:ct},team_t:{score:0}};
    const res=await write('/gsi',{auth,map,round,allplayers,phase_countdowns:clock&&{phase:clock}});
    assert.equal(res.status,200);
    await wait();
    return (await fetch(base+'/gsi/state/moments')).json();
  };
  const warmup=await feed('warmup',0);
  assert.deepEqual(warmup.series,{played:0,veto:1});
  assert.equal((await feed('warmup',0,{phase:'freezetime'})).since,warmup.since);
  const buy=await feed('live',0,{phase:'freezetime'});
  assert.ok(buy.since>warmup.since);
  const pause=await feed('live',0,{phase:'freezetime'},'timeout_ct');
  assert.ok(pause.since>buy.since);
  assert.equal((await feed('live',0,{phase:'freezetime'},'timeout_ct')).since,pause.since);
  await feed('live',0,{phase:'live'});
  allplayers[0].state.round_kills=1;
  allplayers[0].state.round_totaldmg=140;
  allplayers[0].match_stats.kills=allplayers[5].match_stats.deaths=1;
  allplayers[5].state.health=0;
  const kill=await feed('live',0,{phase:'live'});
  assert.equal(kill.events.opening.name,'P0');
  assert.equal(kill.events.eco,false);
  const over=await feed('live',1,{phase:'over',win_team:'CT'});
  assert.equal(over.events.eco,true);
  // Finished rounds feed the numbers on the HUD.
  assert.deepEqual(kill.stats,{});
  assert.deepEqual(over.stats['0'],{adr:140,kast:100,duels:[1,1]});
  assert.deepEqual(over.stats['5'],{adr:null,kast:0,duels:[0,1]});
  const form=await (await fetch(base+'/form/moments')).json();
  assert.deepEqual(form['0'],{maps:1,adr:140,kast:100,kd:1});
  assert.equal(over.events.opening.name,'P0');
  assert.deepEqual(db.prepare("SELECT n FROM rounds WHERE match_id='moments'").pluck().all(),[1]);
  // The break starts while the last round is still over: its cards must not start again.
  assert.equal((await feed('intermission',1,{phase:'over',win_team:'CT'})).since,over.since);
  assert.ok((await feed('intermission',1,{phase:'freezetime'})).since>over.since);
  const socket=new WebSocket('ws://127.0.0.1:'+wss.address().port+'/?matchId=moments');
  const replay=JSON.parse((await once(socket,'message'))[0]);
  assert.ok(replay.sent>=replay.received);
  socket.close();
});
test('a round played again from a backup starts without its first kills',async()=>{
  const {record,forget}=require('../dist/production');
  const players=()=>Object.fromEntries(Array.from({length:10},(_,i)=>[String(i),{team:i<5?'CT':'T',name:'P'+i,state:{health:100,round_kills:0},match_stats:{}}]));
  const play=(phase,allplayers=players())=>record('again',{map:{name:'de_mirage',phase:'live',round:4,team_ct:{score:2},team_t:{score:2}},round:{phase},allplayers,team1Side:'CT'});
  const shot=players();shot[0].state.round_kills=1;shot[5].state.health=0;
  const other=players();other[6].state.round_kills=1;other[1].state.health=0;
  play('freezetime');play('live');
  assert.equal(play('live',shot).opening.name,'P0');
  assert.equal(play('freezetime').opening,undefined);
  play('live');
  assert.equal(play('live',other).opening.name,'P6');
  forget('again');
});
test('in auto a scene taken by hand ends when play goes on',async()=>{
  const fresh=async(id,mode)=>{
    db.prepare("INSERT INTO matches(id,team1_id,team2_id,format) VALUES (?,1,2,'BO1')").run(id);
    db.prepare(`INSERT INTO match_maps (match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
      VALUES (?,(SELECT id FROM cs2_maps WHERE name='de_mirage'),1,1,'pick','CT')`).run(id);
    const auth=await (await write('/gsi/token/'+id,{})).json();
    const feed=async(ct,phase,clock)=>{
      const map={name:'de_mirage',phase:'live',round:ct,team_ct:{score:ct},team_t:{score:0}};
      assert.equal((await write('/gsi',{auth,map,round:{phase,win_team:phase==='over'?'CT':undefined},phase_countdowns:clock&&{phase:clock}})).status,200);
      await wait();
    };
    const patch=body=>fetch(base+'/director/'+id,{method:'PATCH',headers:{'Content-Type':'application/json',Authorization:'Bearer test'},body:JSON.stringify(body)});
    const scene=()=>JSON.parse(db.prepare('SELECT program FROM production WHERE match_id=?').pluck().get(id)).scene;
    await patch({mode});
    return {feed,patch,scene};
  };
  const auto=await fresh('auto','auto');
  // The first packet after a start of the server is no new moment.
  await auto.patch({scene:'break'});
  await auto.feed(0,'live');
  assert.equal(auto.scene(),'break');
  await auto.feed(1,'over');
  assert.equal(auto.scene(),'break');
  await auto.feed(1,'freezetime','paused');
  assert.equal(auto.scene(),'break');
  await auto.feed(1,'freezetime');
  assert.equal(auto.scene(),null);
  // A hold time is kept, and the other modes wait for the operator.
  await auto.patch({scene:'sponsor',seconds:60});
  await auto.feed(1,'live');
  assert.equal(auto.scene(),'sponsor');
  const manual=await fresh('manual','manual');
  await manual.feed(0,'freezetime');
  await manual.patch({scene:'break'});
  await manual.feed(0,'live');
  assert.equal(manual.scene(),'break');
});
test('breaks say whether a sponsor is set up for the sponsor scene',async()=>{
  db.exec("INSERT INTO tournaments(id,name,ruleset_id) VALUES (900,'Cup',1); UPDATE matches SET tournament_id=900 WHERE id='auto'");
  const auth=await (await write('/gsi/token/auto',{})).json();
  const at=async clock=>{
    await write('/gsi',{auth,map:{name:'de_mirage',phase:'live',round:1,team_ct:{score:1},team_t:{score:0}},round:{phase:'freezetime'},phase_countdowns:{phase:clock}});
    return (await (await fetch(base+'/gsi/state/auto')).json()).sponsored;
  };
  assert.equal(await at('paused'),false);
  const add=screens=>db.prepare('INSERT INTO assignments VALUES (?,900)').run(db.prepare("INSERT INTO sponsors(name,logo,group_name,seconds,placement,screens) VALUES ('S','/images/uploads/a.png','Main',5,'left',?)").run(screens).lastInsertRowid);
  add('["game"]');
  assert.equal(await at('paused'),false);
  add('["game","sponsor"]');
  assert.equal(await at('paused'),true);
  assert.equal(await at('freezetime'),undefined);
});
test('three and four kills are announced once, when they happen',async()=>{
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('multi',1,2,'BO1')");
  db.exec(`INSERT INTO match_maps (match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
    VALUES ('multi',(SELECT id FROM cs2_maps WHERE name='de_mirage'),1,1,'pick','CT')`);
  const auth=await (await write('/gsi/token/multi',{})).json();
  const at=async(kills,round=0,phase='live')=>{
    const allplayers={a:{team:'CT',name:'A',state:{health:100,round_kills:kills}},b:{team:'T',name:'B',state:{health:100,round_kills:0}}};
    await write('/gsi',{auth,map:{name:'de_mirage',phase:'live',round,team_ct:{score:round},team_t:{score:0}},round:{phase},allplayers});
    await wait();
    return (await (await fetch(base+'/gsi/state/multi')).json()).events.multi;
  };
  // The server starts in the middle of a round: kills from before are no news.
  assert.equal(await at(3),undefined);
  const four=await at(4);
  assert.deepEqual([four.CT.name,four.CT.count,four.T],['A',4,undefined]);
  assert.deepEqual(await at(4),four);
  assert.equal((await at(5)).CT.count,4);
  assert.equal(await at(0,1,'freezetime'),undefined);
  assert.equal(await at(2,1),undefined);
  assert.equal((await at(3,1)).CT.count,3);
});

test('the bomb and AWPs changing hands, players who left and a differing series score',async()=>{
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('items',1,2,'BO3')");
  db.exec(`INSERT INTO match_maps (match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
    VALUES ('items',(SELECT id FROM cs2_maps WHERE name='de_mirage'),1,1,'pick','CT')`);
  const auth=await (await write('/gsi/token/items',{})).json();
  const allplayers=Object.fromEntries(Array.from({length:10},(_,i)=>[String(i),{team:i<5?'CT':'T',name:'P'+i,observer_slot:i,
    state:{health:100,round_kills:0,money:6000},weapons:{}}]));
  const feed=async(more={},series=0)=>{
    const map={name:'de_mirage',phase:'live',round:0,team_ct:{score:0,matches_won_this_series:series},team_t:{score:0,matches_won_this_series:0}};
    assert.equal((await write('/gsi',{auth,map,round:{phase:'live'},allplayers,...more})).status,200);
    await wait();
    return (await fetch(base+'/gsi/state/items')).json();
  };
  const health=async()=>(await fetch(base+'/diagnostics/items')).json();
  await feed({bomb:{state:'carried',player:'5'}});
  assert.equal((await feed({bomb:{state:'dropped'}})).events.items.T.kind,'bombDropped');
  const picked=await feed({bomb:{state:'carried',player:'6'}});
  assert.deepEqual([picked.events.items.T.kind,picked.events.items.T.name],['bombPicked','P6']);
  // A bought AWP is no news, one from the ground is.
  allplayers[1].weapons={weapon_0:{name:'weapon_awp'}};allplayers[1].state.money=1250;
  assert.equal((await feed()).events.items?.CT,undefined);
  allplayers[2].weapons={weapon_0:{name:'weapon_awp'}};
  assert.equal((await feed()).events.items.CT.name,'P2');
  assert.equal((await health()).absent.length,0);
  const gone=allplayers[7];
  delete allplayers[7];
  await feed();
  assert.deepEqual((await health()).absent.map(p=>[p.name,p.team]),[['P7','T']]);
  allplayers[7]=gone;
  await feed({},1);
  const back=await health();
  assert.equal(back.absent.length,0);
  // At half time the two counts differ for less than a second. Only a lasting difference is a warning.
  assert.equal(back.warning,undefined);
  const real=Date.now;
  Date.now=()=>real()+3000;
  try{
    await feed({},1);
    assert.match((await health()).warning,/CS2 counts the series 1-0, this match has 0-0/);
  }finally{Date.now=real;}
  await feed();
  assert.equal((await health()).warning,undefined);
});

test('a recording keeps every change of the game data and can be read back',async()=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const dir=process.env.RECORDINGS_DIR;
  const {readRecording}=require('../dist/recorder');
  const secret={'Content-Type':'application/json',Authorization:'Bearer test'};
  const toggle=on=>fetch(base+'/director/items/recording',{method:'PUT',headers:secret,body:JSON.stringify({on})}).then(r=>r.json());
  const auth=await (await write('/gsi/token/items',{})).json();
  const started=await toggle(true);
  assert.equal(started.recording,true);
  const map={name:'de_mirage',phase:'live',round:0,team_ct:{score:0},team_t:{score:0}};
  const send=(score,timestamp)=>write('/gsi',{auth,provider:{timestamp},map:{...map,team_ct:{score}},round:{phase:'live'}});
  // A running recording is not whole yet, so nobody gets it.
  assert.equal((await write('/recordings/'+started.file+'/download',{})).status,409);
  await send(0,1);await send(0,2);await send(1,3);
  const stopped=await toggle(false);
  assert.deepEqual([stopped.recording,stopped.last,stopped.packets],[false,started.file,2]);
  const packets=[];
  for await (const p of readRecording(path.join(dir,started.file)))packets.push(p);
  // The repeated state is left out, and the token never reaches the file.
  assert.deepEqual(packets.map(p=>p.body.map.team_ct.score),[0,1]);
  assert.equal(packets[0].body.auth,undefined);
  assert.ok(packets[1].t>=packets[0].t);
  const list=await (await fetch(base+'/recordings')).json();
  assert.equal(list[0].file,started.file);
});

test('replay plays a recording into a match',async()=>{
  const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('replayed',1,2,'BO1')");
  db.exec(`INSERT INTO match_maps (match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
    VALUES ('replayed',(SELECT id FROM cs2_maps WHERE name='de_mirage'),1,1,'pick','CT')`);
  const packet=(t,score)=>JSON.stringify({t,body:{map:{name:'de_mirage',phase:'live',round:score,team_ct:{score},team_t:{score:0}},round:{phase:'live'}}});
  fs.writeFileSync(path.join(process.env.RECORDINGS_DIR,'replay.jsonl.gz'),zlib.gzipSync(packet(0,0)+'\n'+packet(20,1)+'\n'));
  // Not synchronous: the server it talks to runs in this process.
  const {stdout,stderr}=await require('node:util').promisify(require('node:child_process').execFile)(process.execPath,
    [path.join(__dirname,'../dist/replay.js'),'--match','replayed','--file','replay.jsonl.gz','--server',base.replace(/\/api$/,'')]);
  assert.equal(stderr,'');
  assert.match(stdout,/Done, 2 packets/);
  assert.equal((await (await fetch(base+'/gsi/state/replayed')).json()).map.team_ct.score,1);
});

test('a recording that cannot be written stops without taking the server down',async()=>{
  const fs=require('node:fs'),path=require('node:path');
  const {startRecording,stopRecording,recordPacket,status}=require('../dist/recorder');
  // A folder in place of the file makes every write fail, on every system.
  const now=Date.UTC(2020,0,1);
  const block=id=>fs.mkdirSync(path.join(process.env.RECORDINGS_DIR,id+'-2020-01-01T00-00-00.jsonl.gz'));
  block('full');
  assert.equal(startRecording('full',now).recording,true);
  recordPacket('full',{map:{}},now);
  for(let i=0;i<100&&status('full').recording;i++)await wait();
  assert.equal(status('full').recording,false);
  assert.match(status('full').error,/^The recording stopped: /);
  recordPacket('full',{map:{}},now);
  assert.equal((await stopRecording('full')).recording,false);
  // Stopped before the error arrives, the caller hears about it instead of waiting forever.
  block('late');
  startRecording('late',now);
  await assert.rejects(stopRecording('late'));
  // The next recording works and clears the message.
  startRecording('full');
  assert.equal((await stopRecording('full')).recording,false);
  assert.equal(status('full').error,undefined);
});
test('a double kill in one update keeps the round usable, and two killers of one side do not',async()=>{
  const play=async(id,kills)=>{
    db.prepare("INSERT INTO matches(id,team1_id,team2_id,format) VALUES (?,1,2,'BO1')").run(id);
    db.prepare(`INSERT INTO match_maps (match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
      VALUES (?,(SELECT id FROM cs2_maps WHERE name='de_mirage'),1,1,'pick','CT')`).run(id);
    const auth=await (await write('/gsi/token/'+id,{})).json();
    const players=Object.fromEntries(Array.from({length:10},(_,i)=>[String(i),{team:i<5?'CT':'T',name:'P'+i,observer_slot:i,position:(i*100+.6)+', -20.40, 64.00',
      state:{health:100,round_kills:0,equip_value:4000},match_stats:{kills:0,deaths:0,assists:0}}]));
    const feed=async(ct,round)=>{
      assert.equal((await write('/gsi',{auth,map:{name:'de_mirage',phase:'live',round:ct,team_ct:{score:ct},team_t:{score:0}},round,allplayers:players})).status,200);
      await wait();
    };
    const kill=(k,n,...dead)=>{players[k].state.round_kills+=n;players[k].match_stats.kills+=n;for(const d of dead){players[d].state.health=0;players[d].match_stats.deaths=1;}};
    await feed(0,{phase:'freezetime'});
    await feed(0,{phase:'live'});
    kill(0,1,5);
    await feed(0,{phase:'live'});
    for(const k of kills)kill(...k);
    await feed(0,{phase:'live'});
    await feed(1,{phase:'over',win_team:'CT'});
    const round=JSON.parse(db.prepare('SELECT data FROM rounds WHERE match_id=?').pluck().get(id));
    const live=await (await fetch(base+'/gsi/state/'+id)).json();
    assert.ok(round.kills.every(k=>k.at>=round.began&&k.at<=round.over));
    return {observed:round.observed,opening:round.players.find(p=>p.opening)?.name,kills:round.kills.map(k=>[k.killer,k.victim,k.team,k.first]),sent:live.kills};
  };
  assert.deepEqual(await play('double',[[1,2,6,7]]),{observed:true,opening:'P0',
    kills:[['0','5',1,true],['1','6',1,false],['1','7',1,false]],sent:[[1,1,1,501,-20,64],[1,1,0,601,-20,64],[1,1,0,701,-20,64]]});
  // The team that got the kills is certain even when the killer is not.
  const unclear=await play('unclear',[[1,1,6],[2,1,7]]);
  assert.equal(unclear.observed,false);
  assert.deepEqual(unclear.kills.slice(1),[[undefined,'6',1,false],[undefined,'7',1,false]]);
  // Without a killer on the other side it was the bomb or a fall.
  assert.equal((await play('fallen',[[1,0,6]])).kills.length,1);
  assert.equal((await play('nobody',[[1,1]])).observed,false);
});
test('after a knife round the match starts again at 0:0',async()=>{
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('knife',1,2,'BO1')");
  db.exec(`INSERT INTO match_maps (match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
    VALUES ('knife',(SELECT id FROM cs2_maps WHERE name='de_mirage'),1,1,'pick','CT')`);
  const auth=await (await write('/gsi/token/knife',{})).json();
  const roster=()=>Object.fromEntries(Array.from({length:10},(_,i)=>[String(i),{team:i<5?'CT':'T',name:'P'+i,observer_slot:i,
    state:{health:100,round_kills:0,equip_value:4000},match_stats:{kills:0,deaths:0,assists:0}}]));
  let players=roster();
  const feed=async(ct,t,round,index=ct+t)=>{
    const res=await write('/gsi',{auth,map:{name:'de_mirage',phase:'live',round:index,team_ct:{score:ct},team_t:{score:t}},round,allplayers:players});
    await wait();
    return res.status;
  };
  const stored=()=>db.prepare("SELECT status,team1_score a,team2_score b FROM match_maps WHERE match_id='knife'").get();
  const kill=(k,d)=>{players[k].state.round_kills=1;players[k].match_stats.kills=1;players[d].state.health=0;players[d].match_stats.deaths=1;};
  await feed(0,0,{phase:'live'});
  kill(9,0);
  await feed(0,0,{phase:'live'});
  await feed(0,1,{phase:'over',win_team:'T'});
  assert.deepEqual(stored(),{status:'live',a:0,b:1});
  players=roster();
  // One packet alone can be late data. The second one shows the restart.
  assert.equal(await feed(0,0,{phase:'freezetime'}),204);
  assert.deepEqual(stored(),{status:'live',a:0,b:1});
  assert.equal(await feed(0,0,{phase:'freezetime'}),200);
  assert.deepEqual(stored(),{status:'live',a:0,b:0});
  assert.equal(db.prepare("SELECT COUNT(*) FROM rounds WHERE match_id='knife'").pluck().get(),0);
  await feed(0,0,{phase:'live'});
  kill(1,6);
  await feed(0,0,{phase:'live'});
  await feed(1,0,{phase:'over',win_team:'CT'});
  const round=JSON.parse(db.prepare("SELECT data FROM rounds WHERE match_id='knife'").pluck().get());
  assert.deepEqual([round.observed,round.players.find(p=>p.opening)?.name],[true,'P1']);
  // Later on a lower score is still old data.
  await feed(1,1,{phase:'over',win_team:'T'});
  assert.equal(await feed(0,0,{phase:'live'}),204);
  assert.deepEqual(stored(),{status:'live',a:1,b:1});
});
