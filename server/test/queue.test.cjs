const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
Object.assign(process.env, {OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
const {initial,restore,settle} = require('../dist/production');
let base;
before(async () => {
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
  db.exec("INSERT INTO teams (name,short_name) VALUES ('A','A'),('B','B')");
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('queue',1,2,'BO1')");
  db.exec(`INSERT INTO match_maps (match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
    VALUES ('queue',(SELECT id FROM cs2_maps WHERE name='de_mirage'),1,1,'pick','CT')`);
});
after(() => { wss.close(); server.close(); db.close(); });
const write = (path,body,method='POST') => fetch(base+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer test'},body:JSON.stringify(body)});
const change = async queue => { const res=await write('/director/queue',{queue},'PATCH'); return res.ok?(await res.json()).queue:res.status; };

test('a queue is checked and saved by moment',async()=>{
  const items=[{scene:'sponsor',seconds:10},{scene:'economy',seconds:0}];
  assert.deepEqual(await change({stage:'buy',items}),{buy:{items,from:0}});
  const began=Date.now(),{buy,timeout}=await change({stage:'timeout',items:[{scene:'playerCard',seconds:5,run:true,extra:1}],age:2000});
  assert.deepEqual(buy.items,items);
  assert.deepEqual(timeout.items,[{scene:'playerCard',seconds:5,run:true}]);
  assert.ok(Math.abs(timeout.from-(began-2000))<500);
  assert.deepEqual(await change({stage:'timeout',items:null}),{buy:{items,from:0}});
  for(const wrong of [null,{},{stage:'live',items},{stage:'buy'},{stage:'buy',items:[{scene:'nope',seconds:1}]},{stage:'buy',items:[{scene:'sponsor',seconds:-1}]},
    {stage:'buy',items:[{scene:'sponsor',seconds:'5'}]},{stage:'buy',items:Array(13).fill(items[0])},{stage:'buy',items,age:-1}])assert.equal(await change(wrong),400);
  assert.deepEqual(restore('{"mode":"auto"}').queue,{});
});
test('a queue waits for its moment, survives a timeout and counts once',async()=>{
  const auth=await (await write('/gsi/token/queue',{})).json();
  const feed=async(phase,score,round,clock)=>{
    const map={name:'de_mirage',phase,round:score,team_ct:{score},team_t:{score:0}};
    assert.equal((await write('/gsi',{auth,map,round:{phase:round},allplayers:{},phase_countdowns:clock&&{phase:clock}})).status,200);
    const row=db.prepare("SELECT program FROM production WHERE match_id='queue'").get();
    return Object.keys(JSON.parse(row.program).queue).join();
  };
  await feed('live',3,'live');
  await change({stage:'buy',items:[{scene:'sponsor',seconds:10}]});
  assert.equal(await feed('live',3,'live'),'buy');
  assert.equal(await feed('live',4,'over'),'buy');
  assert.equal(await feed('live',4,'freezetime'),'buy');
  assert.equal(await feed('live',4,'freezetime','timeout_ct'),'buy');
  assert.equal(await feed('live',4,'freezetime'),'buy');
  assert.equal(await feed('live',4,'live'),'');
});
test('a break planned during a round waits through the rounds before it',()=>{
  const q={items:[],from:0};let program={...initial,queue:{intermission:q}},was={stage:'live',map:'a'};
  for(const stage of ['over','buy','timeout','buy','live','over','intermission']){const now={stage,map:'a'};program=settle(program,was,now)??program;was=now;assert.deepEqual(program.queue,{intermission:q},stage);}
  assert.deepEqual(settle(program,was,{stage:'buy',map:'a'}).queue,{});
});
test('what is left of a queue never reaches another map',()=>{
  const q={items:[],from:5},program={...initial,queue:{buy:q,warmup:q,gameover:q}},at=(stage,map='a')=>({stage,map});
  const left=(was,now)=>{const next=settle(program,was,now);return next?next.queue:undefined;};
  assert.equal(left(at('buy'),at('buy')),undefined);
  assert.deepEqual(left(at('buy'),at('timeout')),{buy:{items:[],from:0},warmup:q,gameover:q});
  assert.deepEqual(left(at('live'),at('gameover')),{warmup:q,gameover:q});
  assert.deepEqual(left(at('gameover'),at('warmup','b')),{warmup:q});
  assert.deepEqual(left(at('warmup'),at('buy')),{buy:q,gameover:q});
});
test('a queue keeps what was chosen for a scene',async()=>{
  const item={scene:'replay',seconds:20,title:'Look',round:'de_mirage/3',sponsor:2};
  assert.deepEqual((await change({stage:'intermission',items:[{...item,player:''}]})).intermission.items,[item]);
  for(const wrong of [{title:5},{title:'x'.repeat(121)},{player:7},{sponsor:-1},{sponsor:'2'}])
    assert.equal(await change({stage:'intermission',items:[{...item,...wrong}]}),400);
});
test('the manual queue moves on only when the next scene is taken',async()=>{
  const patch=async body=>{const res=await write('/director/queue',body,'PATCH');return res.ok?res.json():res.status;};
  const rundown=[{scene:'playerCard',seconds:10,player:'observed'},{scene:'break',seconds:0,title:'Back soon',sponsor:4}];
  assert.deepEqual((await patch({rundown:{items:rundown},mode:'auto'})).rundown,rundown);
  assert.equal(await patch({next:2}),400);
  await patch({mode:'manual',clear:true});
  const first=await patch({next:2,transition:'fade'});
  assert.deepEqual([first.scene,first.seconds,first.player,first.clear,first.transition,first.rundown.length],['playerCard',10,'',false,'fade',1]);
  // A second press that was meant for the same scene.
  assert.equal(await patch({next:2}),409);
  const second=await patch({next:1});
  assert.deepEqual([second.scene,second.title,second.sponsor,second.rundown],['break','Back soon',4,[]]);
  assert.equal(await patch({next:0}),400);
  assert.equal(await patch({rundown:{items:[{scene:'nope',seconds:0}]}}),400);
  assert.deepEqual(restore('{"mode":"manual"}').rundown,[]);
});
test('a list changed by somebody else is not overwritten',async()=>{
  const patch=async body=>{const res=await write('/director/queue',body,'PATCH');return res.ok?res.json():res.status;};
  const [a,b,c]=['break','history','sponsor'].map(scene=>({scene,seconds:5}));
  await patch({mode:'manual',rundown:{items:[a,b]}});
  await patch({next:2});
  // Made while the first scene was still in the list.
  assert.equal(await patch({rundown:{items:[b,a],was:[a,b]}}),409);
  assert.deepEqual((await patch({rundown:{add:c}})).rundown,[b,c]);
  assert.deepEqual((await patch({rundown:{items:[c,b],was:[b,c]}})).rundown,[c,b]);
  await patch({queue:{stage:'buy',items:null}});
  assert.deepEqual((await patch({queue:{stage:'buy',items:[a],was:null}})).queue.buy.items,[a]);
  assert.equal(await patch({queue:{stage:'buy',items:[b],was:null}}),409);
  assert.deepEqual((await patch({queue:{stage:'buy',items:[b],was:[a]}})).queue.buy.items,[b]);
});
