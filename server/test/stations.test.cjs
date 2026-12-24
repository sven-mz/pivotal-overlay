const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
Object.assign(process.env, {OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
let base;
before(async () => {
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
  db.exec("INSERT INTO teams (name,short_name) VALUES ('A','A'),('B','B')");
  for (const id of ['m1','m2','m3']) {
    db.prepare("INSERT INTO matches(id,team1_id,team2_id,format) VALUES (?,1,2,'BO1')").run(id);
    db.prepare(`INSERT INTO match_maps (match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
      VALUES (?,(SELECT id FROM cs2_maps WHERE name='de_mirage'),1,1,'pick','CT')`).run(id);
  }
});
after(() => { for (const ws of wss.clients) ws.terminate(); wss.close(); server.close(); db.close(); });

const write = (path,body={},method='POST') => fetch(base+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer test'},body:JSON.stringify(body)});
const read = async path => (await fetch(base+path)).json();
const status = id => db.prepare('SELECT status FROM matches WHERE id=?').pluck().get(id);
const feed = (token,ct,t,phase='live') => write('/gsi',{auth:{token},map:{name:'de_mirage',phase,round:ct+t,team_ct:{score:ct},team_t:{score:t}},round:{phase:'live'}});
async function station(name) {
  const {id} = await (await write('/stations',{name})).json();
  const cfg = await (await write(`/stations/${id}/config`,{server:'http://localhost:3000'})).text();
  return {id,token:/"token" "(\w+)"/.exec(cfg)[1],put:body=>write('/stations/'+id,body,'PATCH'),get:()=>read('/stations/'+id)};
}

test('stations run side by side and keep their token when the match changes',async()=>{
  const one=await station('Station 1'),two=await station('Station 2');
  assert.notEqual(one.token,two.token);
  // Nothing is on the station yet.
  assert.equal((await feed(one.token,0,0)).status,204);
  assert.equal((await one.put({match_id:'m1'})).status,200);
  assert.equal((await two.put({match_id:'m2'})).status,200);
  await feed(one.token,3,1);await feed(two.token,0,2);
  assert.equal((await read('/gsi/state/m1')).map.team_ct.score,3);
  assert.equal((await read('/gsi/state/m2')).map.team_t.score,2);
  // One match cannot be fed by two places.
  const twice=await two.put({match_id:'m1'});
  assert.equal(twice.status,409);
  assert.match((await twice.json()).error,/Station 1/);

  await feed(one.token,13,5,'gameover');
  assert.equal(status('m1'),'completed');
  assert.equal((await one.put({match_id:'m3'})).status,200);
  assert.equal((await one.get()).waiting,true);
  // CS2 is still on the finished server. Its result must not count for the next match.
  for(const phase of ['gameover','live'])assert.equal((await feed(one.token,13,5,phase)).status,204);
  assert.equal(status('m3'),'upcoming');
  assert.deepEqual(await read('/gsi/state/m3'),{});
  assert.equal((await feed(one.token,0,0,'warmup')).status,200);
  assert.equal((await one.get()).waiting,false);
  await feed(one.token,1,0);
  assert.equal(status('m3'),'live');
  assert.equal(status('m2'),'live');
  assert.equal((await two.put({match_id:'m1'})).status,409);
});
test('a running game can be taken over by hand, and deleting a match frees its station',async()=>{
  const three=await station('Station 3');
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('wrong',1,2,'BO1'),('right',1,2,'BO1')");
  db.exec("INSERT INTO match_maps(match_id,veto_number,status) VALUES ('right',1,'upcoming')");
  await three.put({match_id:'wrong'});
  await three.put({match_id:'right'});
  await feed(three.token,4,2);
  assert.equal(status('right'),'upcoming');
  await three.put({waiting:false});
  await feed(three.token,4,2);
  assert.equal(status('right'),'live');
  // Renaming changes nothing else.
  assert.equal((await (await three.put({name:'Main stage'})).json()).match_id,'right');
  assert.equal((await write('/matches/right',{},'DELETE')).status,204);
  assert.equal((await three.get()).match_id,null);
  assert.equal((await feed(three.token,5,2)).status,204);
  // The old game goes on and must not count for the next match either.
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('after',1,2,'BO1')");
  db.exec("INSERT INTO match_maps(match_id,veto_number,status) VALUES ('after',1,'upcoming')");
  await three.put({match_id:'after'});
  assert.equal((await feed(three.token,13,2,'gameover')).status,204);
  assert.equal(status('after'),'upcoming');
});
test('player card limits come from the match, then its station, then the standard',async()=>{
  const {WebSocket}=require('ws');
  const {restore}=require('../dist/production');
  const standard={kills:6,rounds:3,any:3,same:6,seconds:6};
  for(const id of ['c1','c2'])db.prepare("INSERT INTO matches(id,team1_id,team2_id,format) VALUES (?,1,2,'BO1')").run(id);
  const five=await station('Station 5');
  assert.equal((await five.get()).card,null);
  await five.put({match_id:'c1'});
  const got=[];
  const ws=new WebSocket('ws://127.0.0.1:'+wss.address().port+'/?matchId=c1');
  ws.on('message',raw=>{const {director}=JSON.parse(raw);if(director)got.push([director.card.kills,director.cardStation,!!director.ownCard]);});
  const next=async n=>{for(let i=0;i<100&&got.length<n;i++)await new Promise(r=>setTimeout(r,10));return got[n-1];};
  await once(ws,'open');
  for(const card of [{kills:0},{other:1},5,0,'x'])assert.equal((await five.put({card})).status,400);
  assert.deepEqual((await (await five.put({card:{kills:4}})).json()).card,{...standard,kills:4});
  assert.deepEqual(await next(1),[4,'Station 5',false]);
  // A single number changed for the match starts from what counted before.
  assert.deepEqual((await (await write('/director/c1',{card:{seconds:9}},'PATCH')).json()).card,{...standard,kills:4,seconds:9});
  assert.deepEqual(await next(2),[4,undefined,true]);
  await write('/director/c1',{card:null},'PATCH');
  assert.deepEqual(await next(3),[4,'Station 5',false]);
  // The limits stay on the station and go to the next match.
  await five.put({match_id:'c2'});
  assert.deepEqual(await next(4),[6,undefined,false]);
  assert.equal((await (await write('/director/c2',{cameras:false},'PATCH')).json()).card.kills,4);
  assert.equal((await (await five.put({card:null})).json()).card,null);
  assert.equal((await (await write('/director/c2',{cameras:true},'PATCH')).json()).card.kills,6);
  ws.close();
  // Programs saved before stations had limits.
  assert.equal(restore(JSON.stringify({card:standard})).ownCard,null);
  assert.equal(restore(JSON.stringify({card:{...standard,kills:5}})).ownCard.kills,5);
  assert.equal(restore(JSON.stringify({ownCard:standard})).ownCard.kills,6);
});
test('automation rules of a station count for every match on it, scene by scene',async()=>{
  for(const id of ['r1','r2'])db.prepare("INSERT INTO matches(id,team1_id,team2_id,format) VALUES (?,1,2,'BO1')").run(id);
  const six=await station('Station 6');
  const rule=(duration,enabled=true)=>({enabled,duration,priority:50,cooldown:0,transition:'cut'});
  const program=async(id,patch={cameras:true})=>(await write('/director/'+id,patch,'PATCH')).json();
  assert.equal((await six.get()).rules,null);
  for(const rules of [{bad:rule(1)},{ace:{}},{ace:rule(-1)},5,0])assert.equal((await six.put({rules})).status,400);
  await six.put({match_id:'r1',rules:{ace:rule(9),series:rule(5,false)}});
  let now=await program('r1');
  assert.deepEqual([now.rules.ace.duration,now.rules.series.enabled,now.ownRules,now.station],[9,false,[],'Station 6']);
  // The match changes one scene. The other one still comes from the station, also after the station changes it.
  now=await program('r1',{rules:{ace:rule(2)}});
  assert.deepEqual([now.rules.ace.duration,now.ownRules],[2,['ace']]);
  await six.put({rules:{series:rule(7)}});
  now=await program('r1');
  assert.deepEqual([now.rules.ace.duration,now.rules.series.duration],[2,7]);
  // Rules of the station are never saved as those of the match.
  assert.deepEqual(Object.keys(JSON.parse(db.prepare("SELECT program FROM production WHERE match_id='r1'").pluck().get()).rules),['ace']);
  now=await program('r1',{rules:{ace:null}});
  assert.deepEqual([now.rules.ace.duration,now.ownRules],[9,[]]);
  await six.put({match_id:'r2'});
  assert.equal((await program('r2')).rules.ace.duration,9);
  assert.deepEqual((await program('r1')).rules,{});
  await six.put({rules:{ace:null}});
  assert.deepEqual(Object.keys((await program('r2')).rules),['series']);
  assert.equal((await (await six.put({rules:{series:null}})).json()).rules,null);
  assert.deepEqual((await program('r2')).rules,{});
});
test('stations need a key to change, a name, and never show their token',async()=>{
  assert.equal((await fetch(base+'/stations',{method:'POST'})).status,401);
  for(const name of ['',' ','x'.repeat(41),5])assert.equal((await write('/stations',{name})).status,400);
  const list=await read('/stations');
  assert.ok(list.length);
  assert.ok(list.every(s=>!('token' in s)));
  const gone=await station('Gone');
  assert.equal((await write('/stations/'+gone.id,{},'DELETE')).status,204);
  assert.equal((await feed(gone.token,0,0)).status,401);
  assert.equal((await fetch(base+'/stations/'+gone.id)).status,404);
});
test('a page that shows an old state cannot undo what somebody else did',async()=>{
  for(const id of ['w1','w2','w3'])db.prepare("INSERT INTO matches(id,team1_id,team2_id,format) VALUES (?,1,2,'BO1')").run(id);
  const s=await station('Shared');
  const code=async body=>(await s.put(body)).status;
  assert.equal(await code({match_id:'w1',was:{match_id:null}}),200);
  assert.equal(await code({match_id:'w2',was:{match_id:null}}),409);
  assert.equal(await code({waiting:false,was:{match_id:'w2'}}),409);
  assert.equal(await code({name:'Mine',was:{name:'Old'}}),409);
  assert.equal(await code({name:'Mine',was:{name:'Shared'}}),200);
  assert.equal(await code({name:'x',was:null}),400);
  // A match that went live meanwhile leaves only when the operator knows.
  db.prepare("UPDATE matches SET status='live' WHERE id='w1'").run();
  const refused=await s.put({match_id:'w2',was:{match_id:'w1'}});
  assert.deepEqual([refused.status,(await refused.json()).live],[409,true]);
  const remove=async query=>(await write('/stations/'+s.id+query,{},'DELETE')).status;
  assert.equal(await remove('?match=w1'),409);
  assert.equal(await remove('?match='),409);
  assert.equal((await s.get()).match_id,'w1');
  assert.equal(await code({match_id:'w3',was:{match_id:'w1'},live:true}),200);

  const rule={enabled:true,duration:8,cooldown:0,priority:50,transition:'cut'},standard={kills:6,rounds:3,any:3,same:6,seconds:6};
  for(const place of ['/stations/'+s.id,'/director/w3']){
    const put=async body=>{const r=await write(place,body,'PATCH');return [r.status,await r.json().catch(()=>null)];};
    await put({rules:{scoreboard:rule}});
    assert.equal((await put({rules:{scoreboard:{remove:true,was:{...rule,duration:3}}}}))[0],409);
    const [,gone]=await put({rules:{scoreboard:{remove:true,was:rule}}});
    assert.ok(!(gone.ownRules??Object.keys(gone.rules??{})).includes('scoreboard'));
    assert.equal((await put({card:{kills:9,was:{kills:6}}}))[0],200);
    assert.equal((await put({card:{kills:10,was:{kills:6}}}))[0],409);
    // Another limit does not get in the way.
    assert.deepEqual((await put({card:{rounds:5,was:{rounds:3}}}))[1].card,{...standard,kills:9,rounds:5});
    assert.equal((await put({card:{remove:true,was:standard}}))[0],409);
    assert.equal((await put({card:{remove:true,was:{...standard,kills:9,rounds:5}}}))[0],200);
  }
  assert.equal((await s.get()).card,null);
  assert.equal(await remove('?match=w3'),204);
});
test('new stations get names of their own',async()=>{
  const made=await Promise.all([1,2,3].map(async()=>(await (await write('/stations')).json()).name));
  assert.equal(new Set(made).size,3);
  assert.ok(made.every(n=>/^Station \d+$/.test(n)));
});
