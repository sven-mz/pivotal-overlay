const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
Object.assign(process.env, {OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
const {onRun} = require('../dist/production');
let base;
before(async () => {
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
  db.exec("INSERT INTO teams (name,short_name) VALUES ('A','A'),('B','B')");
  db.exec("INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('hot',1,2,'BO1')");
  db.exec(`INSERT INTO match_maps (match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
    VALUES ('hot',(SELECT id FROM cs2_maps WHERE name='de_mirage'),1,1,'pick','CT')`);
});
after(() => { wss.close(); server.close(); db.close(); });
const write = (path,body,method='POST') => fetch(base+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer test'},body:JSON.stringify(body)});

test('a run needs six kills in three rounds, and cards keep their distance',()=>{
  const rounds=(a,b=[])=>a.map((frags,i)=>({n:i+1,players:[{steam:'a',frags},{steam:'b',frags:b[i]??0}]}));
  const cards=rows=>rows.map(r=>[onRun(rows,r.n)?.id,r.n]).filter(([id])=>id).map(([id,n])=>id+n);
  assert.deepEqual(onRun(rounds([1,2,3]),3),{id:'a',kills:6,rounds:3});
  assert.equal(onRun(rounds([1,2,2]),3),null);
  assert.equal(onRun(rounds([4,4]),2),null);
  // The same player waits six rounds, another one three.
  assert.deepEqual(cards(rounds(Array(12).fill(2))),['a3','a9']);
  assert.deepEqual(cards(rounds(Array(12).fill(3),Array(12).fill(2))),['a3','b6','a9','b12']);
  // The limits can be changed.
  const card={kills:4,rounds:2,any:1,same:2,seconds:6};
  assert.deepEqual(onRun(rounds([2,2]),2,card),{id:'a',kills:4,rounds:2});
  assert.deepEqual(rounds(Array(5).fill(2)).map((r,i,rows)=>!!onRun(rows,r.n,card)),[false,true,false,true,false]);
  // A round that was not recorded leaves a gap instead of a guess.
  assert.equal(onRun(rounds([3,3,3,3]).filter(r=>r.n!==3),4),null);
});
test('the card of a player on a run does not return after a timeout',async()=>{
  const auth=await (await write('/gsi/token/hot',{})).json();
  const at=async(round,phase,kills,clock)=>{
    const won=round+(phase==='over'?1:0);
    const allplayers={a:{team:'CT',name:'A',state:{health:100,round_kills:kills}},b:{team:'T',name:'B',state:{health:100,round_kills:0}}};
    const res=await write('/gsi',{auth,map:{name:'de_mirage',phase:'live',round,team_ct:{score:won},team_t:{score:0}},
      round:{phase,win_team:phase==='over'?'CT':undefined},phase_countdowns:{phase:clock||phase},allplayers});
    assert.equal(res.status,200);
    return (await (await fetch(base+'/gsi/state/hot')).json()).events.hot;
  };
  for(let round=0;round<3;round++){
    assert.equal(await at(round,'freezetime',0),undefined);
    await at(round,'live',2);
    assert.equal(await at(round,'over',2),undefined);
  }
  assert.deepEqual(await at(3,'freezetime',0),{id:'a',kills:6,rounds:3});
  assert.equal(await at(3,'freezetime',0,'timeout_ct'),undefined);
  assert.equal(await at(3,'freezetime',0),undefined);
  assert.equal(await at(3,'live',0),undefined);
  // Limits from the Director are checked, kept, and used in the next buy time.
  const change=card=>write('/director/hot',{card},'PATCH');
  for(const bad of [{kills:0},{rounds:11},{seconds:1.5},{same:'3'},{other:1},5])assert.equal((await change(bad)).status,400);
  assert.equal((await change({kills:2,rounds:1,any:1,same:1})).status,200);
  const saved=JSON.parse(db.prepare("SELECT program FROM production WHERE match_id='hot'").get().program);
  assert.deepEqual(saved.ownCard,{kills:2,rounds:1,any:1,same:1,seconds:6});
  await at(3,'live',2);await at(3,'over',2);
  assert.deepEqual(await at(4,'freezetime',0),{id:'a',kills:2,rounds:1});
});
