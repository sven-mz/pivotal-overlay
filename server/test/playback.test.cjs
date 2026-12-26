const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const WebSocket = require('ws');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pivotal-play-'));
Object.assign(process.env, {RECORDINGS_DIR:dir,OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
const {pickCurrent} = require('../dist/current');
const {rehearsalPackets} = require('../dist/rehearsal');
const id='demo-playback', stamp='-2026-12-20T20-24-31.jsonl.gz';
let base;
before(async () => {
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
  db.exec(`INSERT INTO teams (id,name,short_name) VALUES (101,'Mouse','M'),(102,'Other','O');
    INSERT INTO tournaments(id,name,ruleset_id) VALUES (900,'Cup',1);
    INSERT INTO matches(id,team1_id,team2_id,format,tournament_id,status) VALUES ('real',101,102,'BO3',900,'live');
    INSERT INTO players(steam_id,first_name,last_name,nickname,team_id) VALUES ('0','','','P0',102),('5','','','P5',101)`);
  const map=db.prepare(`INSERT INTO match_maps(match_id,map_id,map_number,veto_number,veto_type,team1_started_as,status,team1_score,team2_score,winner_team)
    VALUES ('real',(SELECT id FROM cs2_maps WHERE name=?),?,?,'pick',?,?,?,?,?)`);
  map.run('de_nuke',1,1,'CT','completed',13,2,1);
  map.run('de_mirage',2,2,'T','live',9,9,null);
  db.prepare("INSERT INTO rounds VALUES ('real','de_nuke',1,?)").run(JSON.stringify({n:1,map:'de_nuke',players:[]}));
});
after(() => {
  for (const ws of wss.clients) ws.terminate();
  wss.close(); server.close(); db.close();
});
const call=async(method,body,key='test')=>{
  const res=await fetch(base+'/playback',{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:body&&JSON.stringify(body)});
  return {status:res.status,data:await res.json().catch(()=>null)};
};
const wait=ms=>new Promise(next=>setTimeout(next,ms));
const until=async(check,what)=>{for(let i=0;i<200;i++){const v=await check();if(v)return v;await wait(20);}assert.fail('Timed out: '+what);};
const ready=()=>until(async()=>{const {data}=await call('GET');return data.state!=='loading'&&data;},'loading');
const game=async()=>(await fetch(base+'/gsi/state/'+id)).json();

/** CT wins every round. The opening kill of round 1 is traded after 3 seconds. */
function packets(map,rounds){
  const list=[],players=()=>Object.fromEntries(Array.from({length:10},(_,i)=>[String(i),{team:i<5?'CT':'T',name:'P'+i,observer_slot:i,
    state:{health:100,round_kills:0},match_stats:{kills:0,deaths:0,assists:0}}]));
  const add=(t,phase,ct,index,round,allplayers)=>list.push({t,body:{map:{name:map,phase,round:index,team_ct:{score:ct},team_t:{score:0}},round:{phase:round,win_team:round==='over'?'CT':undefined},allplayers,speaking:['3']}});
  add(0,'warmup',0,0,undefined,players());
  for(let n=0;n<rounds;n++){
    const t=10000+n*20000,p=players();
    add(t,'live',n,n,'freezetime',p);
    add(t+5000,'live',n,n,'live',p);
    const q=structuredClone(p);q[5].state.round_kills=1;q[0].state.health=0;
    add(t+6000,'live',n,n,'live',q);
    const r=structuredClone(q);r[1].state.round_kills=1;r[5].state.health=0;
    add(t+9000,'live',n,n,'live',r);
    add(t+15000,'live',n+1,n+1,'over',r);
  }
  return list;
}
const save=(file,list,end='')=>fs.writeFileSync(path.join(dir,file),zlib.gzipSync(list.map(p=>JSON.stringify(p)).join('\n')+'\n'+end));

test('a recording plays in a copy of its match and leaves the real one alone',async()=>{
  // The last line was cut off by a crash.
  save('real'+stamp,packets('de_mirage',3),'{"t":99999,"bo');
  assert.equal((await call('POST',{file:'real'+stamp},'wrong')).status,401);
  assert.equal((await call('POST',{file:'../real'+stamp})).status,404);
  assert.equal((await (await fetch(base+'/recordings')).json())[0].name,'Mouse vs Other');
  const before=JSON.stringify(db.prepare("SELECT * FROM match_maps WHERE match_id='real'").all());
  assert.equal((await call('POST',{file:'real'+stamp})).status,202);
  const state=await ready();
  assert.equal(state.state,'ready');
  assert.deepEqual(state.rounds.map(r=>[r.warmup,r.round,r.score]),[[true,0,[0,0]],[false,0,[0,0]],[false,1,[0,1]],[false,2,[0,2]]]);
  assert.equal((await until(async()=>{const g=await game();return g.map&&g;},'warmup')).map.phase,'warmup');
  // The map before keeps its result, the recorded one starts again.
  assert.deepEqual(db.prepare('SELECT status,team1_score,team2_score FROM match_maps WHERE match_id=? ORDER BY map_number').raw().all(id),[['completed',13,2],['upcoming',0,0]]);

  // Paused, so the first packet of round 3 stays.
  await call('PATCH',{paused:true});
  const socket=new WebSocket('ws://127.0.0.1:'+wss.address().port+'/?matchId='+id),messages=[];
  socket.on('message',m=>messages.push(JSON.parse(m)));
  await once(socket,'open');
  assert.equal((await call('PATCH',{round:3})).status,200);
  const third=await until(async()=>{const g=await game();return g.map?.round===2&&g;},'round 3');
  assert.deepEqual([third.map.team_ct.score,third.team1Side],[2,'T']);
  // Who talks is not from CS2, but reaches the HUD with the rest.
  assert.deepEqual(third.speaking,['3']);
  assert.ok(messages.some(m=>m.reset));
  const rounds=()=>db.prepare("SELECT data FROM rounds WHERE match_id=? AND map='de_mirage' ORDER BY n").pluck().all(id).map(r=>JSON.parse(r));
  assert.equal(rounds().length,2);
  // The trade counts by the time of the recording, however fast it is read.
  assert.equal(rounds()[0].players.find(p=>p.steam==='0').traded,true);
  const {position}=(await call('GET')).data;
  // CS2 repeats itself in a pause, so the data stays fresh.
  await until(async()=>(await game()).received>third.received,'heartbeat');
  assert.equal((await call('GET')).data.position,position);

  // Back again: later rounds are gone.
  await call('PATCH',{round:1});
  await until(async()=>(await game()).map?.round===0,'round 1');
  assert.equal(rounds().length,0);

  const list=await (await fetch(base+'/matches')).json();
  assert.ok(!list.some(m=>m.id===id));
  assert.equal((await (await fetch(base+'/matches/'+id)).json()).team1_name,'Mouse');
  assert.notEqual(pickCurrent(null,Date.now(),match=>({seen:match===id?Date.now():undefined,held:false})),id);
  assert.equal(JSON.stringify(db.prepare("SELECT * FROM match_maps WHERE match_id='real'").all()),before);

  for(const bad of [{speed:3},{round:9},{round:'1'},{paused:1}])assert.equal((await call('PATCH',bad)).status,400);
  const closed=once(socket,'close');
  assert.equal((await call('DELETE')).status,204);
  assert.equal((await closed)[0],1008);
  assert.equal((await call('GET')).data.state,'idle');
  assert.equal(db.prepare('SELECT COUNT(*) FROM matches WHERE id=?').pluck().get(id),0);
  assert.equal(db.prepare("SELECT COUNT(*) FROM rounds WHERE match_id='real'").pluck().get(),1);
});
test('playback runs to the end by itself and can start over',async()=>{
  save('real'+stamp,packets('de_mirage',1).map(p=>({...p,t:p.t/100})));
  await call('POST',{file:'real'+stamp});
  await ready();
  await call('PATCH',{speed:4});
  const end=await until(async()=>{const {data}=await call('GET');return data.ended&&data;},'the end');
  assert.equal(end.position,end.duration);
  assert.equal((await game()).map.team_ct.score,1);
  assert.equal((await call('PATCH',{paused:false})).data.ended,false);
  await until(async()=>(await game()).map?.team_ct.score===0,'the start');
  await call('DELETE');
});
test('without its match or its veto a recording takes the teams of a chosen match',async()=>{
  save('gone'+stamp,packets('de_ancient',2));
  assert.equal((await call('POST',{file:'gone'+stamp})).status,409);
  await call('POST',{file:'gone'+stamp,match:'real'});
  const state=await ready();
  // P0 is on CT and plays for team 2.
  assert.deepEqual(state.rounds.map(r=>[r.map,r.score]),[['de_ancient',[0,0]],['de_ancient',[0,1]]]);
  await call('DELETE');
});
test('a broken or empty recording is reported and does not stop the server',async()=>{
  fs.writeFileSync(path.join(dir,'real'+stamp),'not a gzip file');
  await call('POST',{file:'real'+stamp});
  const broken=await ready();
  assert.equal(broken.state,'failed');
  assert.match(broken.error,/cannot be played/);
  save('real'+stamp,[]);
  await call('POST',{file:'real'+stamp});
  assert.match((await ready()).error,/no game/);
  assert.equal((await call('PATCH',{paused:false})).status,409);
});
test('a rehearsal runs a whole invented map and leaves nothing behind',async()=>{
  const names=async(path)=>(await (await fetch(base+path)).json()).map(v=>v.nickname??v.name);
  const teams=await names('/teams'),players=await names('/players');
  assert.equal((await call('POST',{file:'rehearsal'},'wrong')).status,401);
  assert.equal((await call('POST',{file:'rehearsal'})).status,202);
  const state=await ready();
  assert.deepEqual([state.state,state.invented,state.rounds.length],['ready',true,23]);
  assert.deepEqual(state.rounds.at(-1).score,[12,9]);
  assert.equal((await (await fetch(base+'/matches/'+id)).json()).team1_name,'Northwind');
  // Its teams and players show only in its own match.
  assert.deepEqual(await names('/teams'),teams);
  assert.deepEqual(await names('/players'),players);
  assert.equal((await names('/players?match='+id)).length,players.length+10);
  await call('PATCH',{paused:true});
  await call('PATCH',{round:22});
  const last=await until(async()=>{const g=await game();return g.map?.round===21&&g;},'the last round');
  assert.deepEqual([last.team1Side,last.map.team_ct.score,last.map.team_t.score],['CT',12,9]);
  // A jump puts the earlier rounds back together with their replays.
  assert.equal(db.prepare('SELECT COUNT(*) FROM tracks WHERE match_id=?').pluck().get(id),21);

  // A recording takes its place. Windows are told to connect again.
  const socket=new WebSocket('ws://127.0.0.1:'+wss.address().port+'/?matchId='+id);
  await once(socket,'open');
  const closed=once(socket,'close');
  save('real'+stamp,packets('de_mirage',1));
  await call('POST',{file:'real'+stamp,replace:state.key});
  assert.equal((await closed)[0],1012);
  assert.equal((await ready()).invented,false);
  await call('DELETE');
  for(const table of ['teams','players'])assert.equal(db.prepare(`SELECT COUNT(*) FROM ${table} WHERE id<0`).pluck().get(),0);
});
test('the invented map tells the story it promises',()=>{
  const list=[...rehearsalPackets()],over=list.filter(p=>p.body.round?.phase==='over'&&p.body.map.phase==='live');
  const alive=(p,side)=>Object.values(p.body.allplayers).filter(v=>v.team===side&&v.state.health>0).length;
  const most=p=>Math.max(...Object.values(p.body.allplayers).map(v=>v.state.round_kills));
  const round=n=>over.filter(p=>p.body.map.round===n).at(-1);
  assert.equal(most(round(5)),5);
  assert.equal(alive(round(8),round(8).body.round.win_team),1);
  assert.equal(most(round(8))>=3,true);
  for(let n=1;n<=22;n++){
    const p=round(n),win=p.body.round.win_team,lost=win==='CT'?'T':'CT';
    assert.ok(alive(p,win)>0,'round '+n);
    if(p.body.round.bomb!=='exploded')assert.equal(alive(p,lost),0,'round '+n);
  }
  for(const phase of ['warmup','timeout_ct','timeout_t','intermission','gameover'])assert.ok(list.some(p=>p.body.map.phase===phase),phase);
  // At most one player falls between two packets, or the server cannot tell who killed whom.
  for(let i=1;i<list.length;i++){
    const [a,b]=[list[i-1],list[i]].map(p=>Object.values(p.body.allplayers).filter(v=>v.state.health===0).length);
    assert.ok(b-a<=1,'at '+list[i].t);
  }
  // Starting late gives the same packets.
  assert.deepEqual([...rehearsalPackets(600000)][0],list.find(p=>p.t>=600000));
});
test('a rehearsal ends only for somebody who means exactly that one',async()=>{
  save('real'+stamp,packets('de_mirage',2));
  const first=(await call('POST',{file:'real'+stamp})).data;
  assert.equal((await call('POST',{file:'rehearsal'})).status,409);
  await ready();
  const socket=role=>new WebSocket('ws://127.0.0.1:'+wss.address().port+'/?matchId='+id+'&role='+role);
  const sockets=['director','director','monitor'].map(socket);
  await Promise.all(sockets.map(s=>once(s,'open')));
  assert.equal((await call('GET')).data.windows,2);
  for(const replace of [undefined,'old']){
    const {status,data}=await call('POST',{file:'rehearsal',replace});
    assert.deepEqual([status,data.running],[409,true]);
  }
  assert.equal((await call('GET')).data.key,first.key);
  const next=await call('POST',{file:'real'+stamp,replace:first.key});
  assert.equal(next.status,202);
  assert.notEqual(next.data.key,first.key);
  await ready();
  assert.equal((await call('PATCH',{paused:true,key:first.key})).status,409);
  const stop=key=>fetch(base+'/playback?key='+key,{method:'DELETE',headers:{Authorization:'Bearer test'}});
  assert.equal((await stop(first.key)).status,409);
  assert.equal((await call('GET')).data.paused,false);
  assert.equal((await stop(next.data.key)).status,204);
  assert.equal((await stop(next.data.key)).status,204);
});

test('a recording is only given out with the key, once, as the file it is',async()=>{
  const file='real-2025-02-02T03-04-05.jsonl.gz',good=zlib.gzipSync('{"t":0,"body":{}}\n');
  fs.writeFileSync(path.join(dir,file),good);
  const ask=(name,key='test')=>fetch(base+'/recordings/'+encodeURIComponent(name)+'/download',{method:'POST',headers:{Authorization:'Bearer '+key}});
  assert.equal((await ask(file,'wrong')).status,401);
  assert.equal((await ask('../'+file)).status,404);
  const {url}=await (await ask(file)).json(),link=new URL(url,base);
  assert.equal((await fetch(link,{method:'HEAD'})).status,200);
  const got=await fetch(link);
  // The same name, so adding it again finds its match.
  assert.equal(got.headers.get('content-disposition'),`attachment; filename=${file}`);
  assert.equal(got.headers.get('content-encoding'),null);
  assert.deepEqual(Buffer.from(await got.arrayBuffer()),good);
  assert.equal((await fetch(link)).status,404);
  // It may be deleted between the question and the download.
  const late=new URL((await (await ask(file)).json()).url,base);
  fs.rmSync(path.join(dir,file));
  assert.equal((await fetch(late)).status,404);
  let dropped=false;
  const {offerDownload}=require('../dist/downloads'),old=new URL(offerDownload(()=>{},()=>{dropped=true;},5).url,base);
  await new Promise(r=>setTimeout(r,30));
  assert.deepEqual([dropped,(await fetch(old)).status],[true,404]);
});
test('recordings can be added and deleted, but not while they play',async()=>{
  const send=(method,file,body,key='test')=>fetch(base+'/recordings/'+encodeURIComponent(file),{method,headers:{'Content-Type':'application/gzip',Authorization:'Bearer '+key},body}).then(r=>r.status);
  const names=async()=>(await (await fetch(base+'/recordings')).json()).map(r=>r.file);
  const file='real-2025-01-02T03-04-05.jsonl.gz',good=zlib.gzipSync(packets('de_mirage',2).map(p=>JSON.stringify(p)).join('\n')+'\n');
  assert.equal(await send('PUT',file,good,'wrong'),401);
  assert.equal(await send('PUT',file,good),201);
  const added=(await (await fetch(base+'/recordings')).json()).find(r=>r.file===file);
  assert.deepEqual([added.name,added.modified],['Mouse vs Other',Date.parse('2025-01-02T03:04:05Z')]);
  assert.equal(await send('PUT',file.replace('.jsonl',' (1).jsonl'),good),409);
  assert.equal(await send('PUT',file.replace('.gz',' (1).gz'),good),409);
  assert.equal(await send('PUT','notes.txt',good),400);
  assert.equal(await send('PUT','../up.jsonl.gz',good),400);
  assert.equal(await send('PUT','plain.jsonl.gz','hello'),400);
  assert.equal(await send('PUT','other.jsonl.gz',zlib.gzipSync('{"a":1}\n')),400);
  assert.equal(fs.readdirSync(dir).some(f=>f.endsWith('.part')),false);
  await call('DELETE');
  assert.equal((await call('POST',{file})).status,202);
  assert.equal((await ready()).state,'ready');
  assert.equal(await send('DELETE',file),409);
  await call('DELETE');
  assert.equal(await send('DELETE',file,undefined,'wrong'),401);
  assert.equal(await send('DELETE',file),204);
  assert.equal((await names()).includes(file),false);
  assert.equal(await send('DELETE','../../package.json'),204);
  assert.ok(fs.existsSync(path.join(__dirname,'../package.json')));
});
