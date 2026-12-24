const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
Object.assign(process.env, {OVERLAY_DB:':memory:', HUDS_DIR:'none', RECORDINGS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
let base;
before(async () => {
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
  db.exec("INSERT INTO teams (name,short_name) VALUES ('A','A'),('B','B')");
});
after(() => { for (const ws of wss.clients) ws.terminate(); wss.close(); server.close(); db.close(); });

const write = (path,body={},method='POST') => fetch(base+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer test'},body:JSON.stringify(body)});
const get = async id => (await fetch(base+'/streams/'+id)).json();
const match = (id,status='upcoming') => {db.prepare("INSERT INTO matches(id,team1_id,team2_id,status) VALUES (?,1,2,?)").run(id,status);return id;};
const set = (id,status) => db.prepare('UPDATE matches SET status=? WHERE id=?').run(status,id);
const soon = (hours=0) => new Date(Date.now()+hours*3600000).toISOString();
const create = async (matches,start_at=soon(1),name='Cup night') => (await write('/streams',{name,start_at,matches})).json();
const obs = (id,stream,record=false) => write(`/director/${id}/obs`,{stream,record},'PUT');

test('a stream keeps its matches in order and goes on air with the first of them',async()=>{
  const s=await create([match('a2'),match('a1')]);
  assert.equal(s.status,'planned');
  assert.deepEqual(s.matches,['a2','a1']);
  assert.deepEqual((await (await write('/streams/'+s.id,{name:'Day 1',start_at:null,matches:['a1','a2']},'PUT')).json()).matches,['a1','a2']);
  set('a1','live');
  const live=await get(s.id);
  assert.equal(live.status,'live');
  assert.ok(live.started_at);
  // Between two matches, and after the last one, the show goes on.
  set('a1','completed');set('a2','completed');
  assert.equal((await get(s.id)).status,'live');
});
test('a match can only be in one stream, and bad input changes nothing',async()=>{
  const s=await create([match('b1')]);
  const twice=await write('/streams',{name:'Other',start_at:soon(),matches:['b1']});
  assert.equal(twice.status,409);
  assert.match((await twice.json()).error,/Cup night/);
  for(const [body,code] of [[{name:' ',matches:[]},400],[{name:'X',matches:['b1','b1']},400],[{name:'X',matches:['gone']},404],[{name:'X',start_at:'soon',matches:[]},400]])
    assert.equal((await write('/streams/'+s.id,body,'PUT')).status,code);
  assert.deepEqual((await get(s.id)).matches,['b1']);
  assert.equal((await get(s.id)).name,'Cup night');
});
test('deleting a match takes it out of its stream, deleting a stream keeps its matches',async()=>{
  const s=await create([match('c1'),match('c2')]);
  await write('/matches/c1',{},'DELETE');
  assert.deepEqual((await get(s.id)).matches,['c2']);
  assert.equal((await write('/streams/'+s.id,{},'DELETE')).status,204);
  assert.ok(db.prepare("SELECT 1 FROM matches WHERE id='c2'").get());
  assert.equal((await fetch(base+'/streams/'+s.id)).status,404);
});
test('a match that is already live starts the stream it is put into',async()=>{
  assert.equal((await create([match('d1','live')])).status,'live');
});
test('the state can be set by hand and taken back',async()=>{
  const s=await create([match('e1')]);
  const put=async status=>(await write('/streams/'+s.id,{status},'PATCH')).json();
  const {started_at}=await put('live');
  assert.equal((await put('over')).status,'over');
  // Taken back, it goes on from its first start.
  const again=await put('live');
  assert.equal(again.status,'live');assert.equal(again.started_at,started_at);assert.equal(again.ended_at,null);
  assert.equal((await put('planned')).started_at,null);
  assert.equal((await write('/streams/'+s.id,{status:'constructor'},'PATCH')).status,400);
});
test('OBS starts a stream near its planned time, and ends it once every match is over',async()=>{
  const far=await create([match('f1')],soon(24)),near=await create([match('f2')],soon(1));
  await obs('f1',true);await obs('f2',true,true);
  assert.equal((await get(far.id)).status,'planned');
  assert.equal((await get(near.id)).status,'live');
  assert.deepEqual((await get(near.id)).obs,{stream:true,record:true});
  // A dropped connection in the middle of the show.
  await obs('f2',false);
  assert.equal((await get(near.id)).status,'live');
  await obs('f2',true);set('f2','completed');
  assert.equal((await get(near.id)).status,'live');
  await obs('f2',false);
  assert.equal((await get(near.id)).status,'over');
});
test('changes need the admin key, and OBS reports are checked',async()=>{
  assert.equal((await fetch(base+'/streams',{method:'POST'})).status,401);
  match('g1');
  assert.equal((await write('/director/g1/obs',{stream:'yes'},'PUT')).status,400);
  assert.equal((await write('/director/none/obs',{stream:true,record:false},'PUT')).status,404);
  // A match in no stream has nothing to report to.
  assert.equal((await obs('g1',true)).status,204);
});
