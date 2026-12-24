const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
Object.assign(process.env, {OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'', REQUIRE_ADMIN_KEY:''});
const WebSocket = require('ws');
// The matches are there before the server starts, as after a restart.
const {default:db,initializeDatabase} = require('../dist/database/schema');
initializeDatabase();
require('../dist/production').installProduction();
const [one,two] = ['One','Two'].map(n => db.prepare('INSERT INTO teams (name,short_name) VALUES (?,?)').run(n,n).lastInsertRowid);
const nuke = db.prepare("SELECT id FROM cs2_maps WHERE name='de_nuke'").pluck().get();
for (const [id,status,map] of [['on','live','live'],['fixed','live','live'],['between','live','upcoming'],['held','live','live'],['soon','upcoming','upcoming']]) {
  db.prepare("INSERT INTO matches(id,team1_id,team2_id,format,status) VALUES (?,?,?,'BO3',?)").run(id,one,two,status);
  db.prepare("INSERT INTO match_maps(match_id,map_id,map_number,veto_number,veto_type,team1_started_as,status,team1_score,team2_score) VALUES (?,?,1,1,'pick','CT',?,?,0)").run(id,nuke,map,map==='live'?3:0);
}
db.prepare("INSERT INTO production(match_id,held) VALUES ('held',1)").run();
const started = Date.now();
const {server,wss} = require('../dist/index');
let base;
before(async () => {
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
});
after(() => { wss.close(); server.close(); db.close(); });
const send = (method,path,body) => fetch(base+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const lost = async id => (await (await send('PATCH','/director/'+id,{cameras:true})).json()).lost;

test('only a map that was on waits for its game data after a restart',async()=>{
  assert.ok(await lost('on')>=started);
  for (const id of ['between','held','soon']) assert.equal(await lost(id),undefined,id);
});
test('an output learns it when it connects, and data ends it',async()=>{
  const socket = new WebSocket('ws://127.0.0.1:'+wss.address().port+'/?matchId=on');
  const [raw] = await once(socket,'message');
  socket.close();
  const {director,sent} = JSON.parse(raw);
  assert.ok(director.lost>=started&&director.lost<=sent);
  const auth = await (await send('POST','/gsi/token/on',{})).json();
  const res = await send('POST','/gsi',{auth,map:{name:'de_nuke',phase:'live',round:3,team_ct:{score:3},team_t:{score:0}},round:{phase:'live'},allplayers:{}});
  assert.equal(res.status,200);
  assert.equal(await lost('on'),undefined);
});
test('a result set by hand ends it and tells the outputs',async()=>{
  const socket = new WebSocket('ws://127.0.0.1:'+wss.address().port+'/?matchId=fixed'), got = [];
  socket.on('message',raw => got.push(JSON.parse(raw).director?.lost));
  await once(socket,'message');
  assert.ok(got[0]);
  const row = db.prepare("SELECT id FROM match_maps WHERE match_id='fixed'").pluck().get();
  assert.equal((await send('PUT',`/matches/fixed/maps/${row}/result`,{winner:1,score1:13,score2:5})).status,200);
  for (let i=0;i<100&&got.length<2;i++) await new Promise(r => setTimeout(r,10));
  socket.close();
  assert.deepEqual(got.slice(1),[undefined]);
});
