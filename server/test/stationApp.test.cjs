const {test,after,before,mock} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const http = require('node:http');
Object.assign(process.env, {OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
let base;
before(async () => {
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
  db.exec("INSERT INTO teams (name,short_name) VALUES ('A','A'),('B','B')");
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('m1',1,2,'BO1')");
});
after(() => { wss.close(); server.close(); db.close(); });
const send = (key,path,body={},method='POST') => fetch(base+path,{method,headers:{'Content-Type':'application/json',...(key&&{Authorization:'Bearer '+key})},body:JSON.stringify(body)});
const admin = (...args) => send('test',...args), app = (...args) => send('',...args);
const station = async id => (await fetch(base+'/stations/'+id)).json();
/** The station of the match, as the Director sees it. */
const onStation = async () => (await (await fetch(base+'/diagnostics/m1')).json()).station;
const poll = (secret,more={}) => app('/station-app/poll',{secret,version:'1.0.0',cs2:true,obs:false,...more});

test('a code pairs one app, which only gets what belongs to its station',async()=>{
  const {id} = await (await admin('/stations')).json();
  assert.equal((await station(id)).app,null);
  assert.equal((await app(`/stations/${id}/pair`)).status,401);
  const {code} = await (await admin(`/stations/${id}/pair`)).json();
  assert.equal((await app('/station-app/pair',{code:'WRONG1'})).status,403);
  const paired = await (await app('/station-app/pair',{code:code.slice(0,3).toLowerCase()+' '+code.slice(3)})).json();
  assert.equal(paired.id,id);
  // A code works once.
  assert.equal((await app('/station-app/pair',{code})).status,403);
  assert.equal((await poll('nonsense')).status,401);

  await admin('/stations/'+id,{match_id:'m1'},'PATCH');
  assert.equal((await onStation()).app,true);
  const got = await (await poll(paired.secret,{restart:true})).json();
  assert.equal(got.match,'Team 1 vs Team 2');
  assert.match(got.token,/^\w{64}$/);
  assert.equal(got.live,false);
  const seen = await station(id);
  assert.deepEqual(seen.app,{online:true,version:'1.0.0',cs2:true,obs:false,restart:true});
  assert.ok(!JSON.stringify(seen).includes(paired.secret));

  // Its secret opens nothing else.
  assert.equal((await send(paired.secret,'/stations')).status,401);

  // Keys for this match go to the CS2 of the station.
  const keys = admin('/director/m1/slots',{port:2020,slots:{}},'PUT');
  let job; while (!(job=(await (await poll(paired.secret)).json()).job)) await new Promise(r=>setTimeout(r,20));
  assert.equal(job.port,2020); assert.deepEqual(job.names,{});
  await poll(paired.secret,{done:{id:job.id}});
  assert.equal((await keys).status,204);
  const failing = admin('/director/m1/slots',{port:2020,slots:{}},'PUT');
  while (!(job=(await (await poll(paired.secret)).json()).job)) await new Promise(r=>setTimeout(r,20));
  await poll(paired.secret,{done:{id:job.id,error:'closed'}});
  assert.equal((await failing).status,502);

  // Keys stay with the station that got them, also when another match comes to it.
  const {observerKeys:keysOf} = require('../dist/observerKeys');
  const next = async () => { let job; while (!(job=(await (await poll(paired.secret)).json()).job)) await new Promise(r=>setTimeout(r,20)); return job; };
  keysOf.save('m1',{x:1},id,2021);
  await admin('/stations/'+id,{match_id:null},'PATCH');
  const freed = await next();
  assert.deepEqual([freed.port,freed.names],[2021,{}]); assert.notEqual(freed.id,job.id);
  await poll(paired.secret,{done:{id:freed.id,error:'closed'}});
  assert.deepEqual(keysOf.slots('m1'),{x:1});
  const byHand = admin('/director/m1/slots',{port:2021,slots:{}},'PUT');
  await poll(paired.secret,{done:{id:(await next()).id}});
  assert.equal((await byHand).status,204);
  assert.deepEqual(keysOf.slots('m1'),{});

  assert.equal((await admin(`/stations/${id}/pair`,{},'DELETE')).status,204);
  assert.equal((await poll(paired.secret)).status,401);
  assert.equal((await station(id)).app,null);
  // Without an app, the keys go to the CS2 of the server PC.
  await admin('/stations/'+id,{match_id:'m1'},'PATCH');
  assert.equal((await onStation()).app,false);
});
test('keys never stay behind on a station',async()=>{
  const {observerKeys:keysOf} = require('../dist/observerKeys');
  const pair = async () => {
    const {id} = await (await admin('/stations')).json(), {code} = await (await admin(`/stations/${id}/pair`)).json();
    const {secret} = await (await app('/station-app/pair',{code})).json();
    await poll(secret);
    const next = async () => { for (let i=0;i<100;i++) { const {job} = await (await poll(secret)).json(); if (job) return job; await new Promise(r=>setTimeout(r,20)); } throw Error('No job came.'); };
    return {id,next,put:match_id=>admin('/stations/'+id,{match_id},'PATCH'),done:async error=>{const job=await next();await poll(secret,{done:{id:job.id,error}});return job;}};
  };
  const slots = (match,slots) => admin(`/director/${match}/slots`,{port:2020,slots},'PUT');
  const left = async match => (await (await fetch(base+'/diagnostics/'+match)).json()).keysLeft;
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('k1',1,2,'BO1'),('k2',1,2,'BO1'),('k3',1,2,'BO1')");
  const a = await pair(), b = await pair();

  // A release that failed can be tried again, and still goes to the same station.
  await a.put('k1'); keysOf.save('k1',{x:1},a.id,2020);
  const failed = slots('k1',{}); await a.done('closed');
  assert.equal((await failed).status,502);
  assert.deepEqual(keysOf.slots('k1'),{}); assert.equal(await left('k1'),true);
  await a.put(null); await a.done('closed');
  const again = slots('k1',{}); await a.done();
  assert.equal((await again).status,204);
  assert.equal(await left('k1'),undefined);

  // The old station answers after the match got keys on the next one.
  await a.put('k1'); keysOf.save('k1',{x:1},a.id,2020);
  await a.put(null); await b.put('k1'); await a.next();
  keysOf.save('k1',{y:2},b.id,2020);
  await a.done(); await new Promise(r=>setTimeout(r,20));
  assert.deepEqual(keysOf.slots('k1'),{y:2});

  // A deleted match gives its keys back.
  assert.equal((await admin('/matches/k1',{},'DELETE')).status,204);
  assert.deepEqual((await b.done()).names,{});

  // The match leaves the station while its keys are on their way.
  const players = {'1':{name:'P1',team:'CT'}};
  db.exec("INSERT OR IGNORE INTO cs2_maps(name,display_name) VALUES ('de_mirage','Mirage')");
  db.exec("INSERT INTO match_maps(match_id,map_id,map_number,veto_number,veto_type,team1_started_as) SELECT 'k2',id,1,1,'pick','CT' FROM cs2_maps WHERE name='de_mirage'");
  const {token} = await (await admin('/gsi/token/k2')).json();
  await app('/gsi',{auth:{token},provider:{timestamp:1},map:{name:'de_mirage',phase:'live',round:1,team_ct:{score:0},team_t:{score:0}},allplayers:players});
  await a.put('k2');
  const late = slots('k2',{'1':1}), job = await a.next();
  assert.deepEqual(job.names,{1:'P1'});
  await a.put('k3'); await a.done();
  assert.equal((await late).status,409);
  assert.deepEqual((await a.done()).names,{});
  await new Promise(r=>setTimeout(r,20));
  assert.deepEqual(keysOf.slots('k2'),{}); assert.equal(await left('k2'),undefined);
  db.exec("DELETE FROM matches WHERE id IN ('k2','k3')");
});
/** Sends a code from another address of this PC. */
const from = (localAddress,code) => new Promise((done,fail)=>http.request(base+'/station-app/pair',{method:'POST',localAddress,headers:{'Content-Type':'application/json'}},
  res=>{res.resume();done(res.statusCode);}).on('error',fail).end(JSON.stringify({code})));
test('trying out codes only locks the address they came from, and not for good',async()=>{
  const {id} = await (await admin('/stations')).json(), code = async () => (await (await admin(`/stations/${id}/pair`)).json()).code;
  const shown = await code();
  for (let i=0;i<20;i++) assert.equal(await from('127.0.0.2','AAAAA'+i),403);
  assert.equal(await from('127.0.0.2',shown),429);
  assert.equal((await app('/station-app/pair',{code:shown})).status,200);
  mock.timers.enable({apis:['Date'],now:Date.now()+11*60000});
  try { assert.equal(await from('127.0.0.2',await code()),200); } finally { mock.timers.reset(); }
});
test('an abandoned match does not count as live',async()=>{
  const live = async () => (await (await fetch(base.replace('/api','/health'))).json()).live;
  db.exec("UPDATE matches SET status='live' WHERE id='m1'");
  assert.deepEqual(await live(),[]);
  db.exec("INSERT INTO match_maps(match_id,veto_number,status,updated_at) VALUES ('m1',1,'live',datetime('now'))");
  assert.deepEqual(await live(),['Team 1 vs Team 2']);
  db.exec("UPDATE match_maps SET updated_at=datetime('now','-2 hours')");
  assert.deepEqual(await live(),[]);
});
