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
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('m1',1,2,'BO1')");
});
after(() => { wss.close(); server.close(); db.close(); });
const send = (key,path,body={},method='POST') => fetch(base+path,{method,headers:{'Content-Type':'application/json',...(key&&{Authorization:'Bearer '+key})},body:JSON.stringify(body)});
const admin = (...args) => send('test',...args), app = (...args) => send('',...args);
const station = async id => (await fetch(base+'/stations/'+id)).json();
const poll = (secret,more={}) => app('/station-app/poll',{secret,server:'http://10.0.0.1:3000',version:'1.0.0',cs2:true,obs:false,...more});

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
  assert.equal((await poll(paired.secret,{server:'http://x"\n"y'})).status,400);

  await admin('/stations/'+id,{match_id:'m1'},'PATCH');
  const got = await (await poll(paired.secret,{restart:true})).json();
  assert.equal(got.match,'Team 1 vs Team 2');
  assert.match(got.files['gamestate_integration_pivotaloverlay.cfg'],/"uri" "http:\/\/10\.0\.0\.1:3000\/api\/gsi"/);
  assert.deepEqual(Object.keys(got.files).sort(),['gamestate_integration_pivotaloverlay.cfg','hud_off.cfg','hud_on.cfg']);
  const seen = await station(id);
  assert.deepEqual(seen.app,{online:true,version:'1.0.0',cs2:true,obs:false,restart:true});
  assert.ok(!JSON.stringify(seen).includes(paired.secret));

  // Its secret opens nothing else.
  assert.equal((await send(paired.secret,'/stations')).status,401);

  // Keys for this match go to the CS2 of the station.
  const keys = admin('/director/m1/slots',{port:2020,slots:{}},'PUT');
  let job; while (!(job=(await (await poll(paired.secret)).json()).job)) await new Promise(r=>setTimeout(r,20));
  assert.equal(job.port,2020); assert.ok(job.lines.includes('bind "1" "slot1"'));
  await poll(paired.secret,{done:{id:job.id}});
  assert.equal((await keys).status,204);
  const failing = admin('/director/m1/slots',{port:2020,slots:{}},'PUT');
  while (!(job=(await (await poll(paired.secret)).json()).job)) await new Promise(r=>setTimeout(r,20));
  await poll(paired.secret,{done:{id:job.id,error:'closed'}});
  assert.equal((await failing).status,502);

  assert.equal((await admin(`/stations/${id}/pair`,{},'DELETE')).status,204);
  assert.equal((await poll(paired.secret)).status,401);
  assert.equal((await station(id)).app,null);
});
test('trying out codes makes the shown one useless',async()=>{
  const {id} = await (await admin('/stations')).json(), {code} = await (await admin(`/stations/${id}/pair`)).json();
  for (let i=0;i<20;i++) await app('/station-app/pair',{code:'AAAAA'+i});
  assert.equal((await app('/station-app/pair',{code})).status,403);
});
