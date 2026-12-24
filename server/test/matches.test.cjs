const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const WebSocket = require('ws');
Object.assign(process.env, {OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
const {applyMap,switched,setResult} = require('../dist/matchEngine');
let base;
before(async () => {
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
  db.exec("INSERT INTO teams (name,short_name) VALUES ('A','A'),('B','B')");
});
after(() => {
  for (const ws of wss.clients) ws.terminate();
  wss.close();
  server.close();
  db.close();
});
const names = ['de_mirage','de_nuke','de_inferno','de_ancient','de_dust2'];
function seed(id,count=3) {
  db.prepare('INSERT INTO matches(id,team1_id,team2_id,format) VALUES (?,1,2,?)').run(id,'BO'+count);
  names.slice(0,count).forEach((name,i) => db.prepare(`INSERT INTO match_maps
    (match_id,map_id,map_number,veto_number,veto_type,team1_started_as)
    VALUES (?,(SELECT id FROM cs2_maps WHERE name=?),?,?,'pick','CT')`).run(id,name,i+1,i+1));
}
function state(ct,t,name=names[0],phase='gameover') {
  return {name,phase,round:ct+t,team_ct:{score:ct},team_t:{score:t}};
}
const status = id => db.prepare('SELECT status FROM matches WHERE id=?').get(id).status;
test('halftime, overtime halves and double overtime', () => {
  assert.deepEqual([11,12,24,26,27,30,33].map(r=>switched(r,24,3)),[false,true,true,true,false,false,true]);
  seed('ot',1);
  assert.equal(applyMap('ot',state(4,8,names[0],'live')),'T');
  assert.equal(db.prepare("SELECT team1_score FROM match_maps WHERE match_id='ot'").get().team1_score,8);
  assert.equal(applyMap('ot',state(14,12)),null);
  assert.equal(status('ot'),'live');
  assert.equal(applyMap('ot',state(16,14)),'CT');
  assert.equal(status('ot'),'completed');
});
for (const count of [1,3,5]) test('BO'+count+' ignores duplicate and out-of-order finals', () => {
  const id='m'+count;
  seed(id,count);
  assert.equal(applyMap(id,state(7,13,names[1])),null);
  assert.equal(applyMap(id,state(0,0,names[0],'warmup')),'CT');
  assert.equal(status(id),'upcoming');
  for(let i=0;i<Math.ceil(count/2);i++) {
    const map=state(7,13,names[i]);
    assert.equal(applyMap(id,map),'T');
    assert.equal(applyMap(id,map),null);
    assert.equal(status(id),i===Math.floor(count/2)?'completed':'live');
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM match_maps WHERE match_id=? AND winner_team=1').get(id).n,Math.ceil(count/2));
});
test('a restored round takes the score back once it lasts, and its rounds can return',()=>{
  seed('back',1);
  const at=(ct,t,now,phase='freezetime')=>applyMap('back',state(ct,t,names[0],'live'),phase,now);
  const score=()=>db.prepare("SELECT team1_score a,team2_score b FROM match_maps WHERE match_id='back'").get();
  const rounds=()=>db.prepare("SELECT n FROM rounds WHERE match_id='back' ORDER BY n").pluck().all();
  at(7,3,0);
  for(let n=1;n<=10;n++)db.prepare("INSERT INTO rounds VALUES ('back',?,?,'{\"players\":[]}')").run(names[0],n);
  db.prepare("INSERT INTO tracks VALUES ('back',?,9,x'00')").run(names[0]);
  // Late data comes and goes, or comes too rarely.
  for(const now of [1000,2000,3000])assert.equal(at(5,3,now),null);
  assert.equal(at(7,3,3500),'CT');
  for(const now of [4000,5000,6000,12000,13000])assert.equal(at(5,3,now),null);
  assert.deepEqual(score(),{a:7,b:3});
  assert.equal(at(5,3,15000),'CT');
  assert.deepEqual(score(),{a:5,b:3});
  assert.deepEqual(rounds(),[1,2,3,4,5,6,7,8]);
  // A round that is won does not bring back the old ones.
  assert.equal(at(5,4,20000,'over'),'CT');
  assert.equal(rounds().length,8);
  // A new server starts at 0:0 before the backup is loaded.
  for(const now of [30000,31500,33000])at(0,0,now);
  assert.deepEqual([score(),rounds()],[{a:0,b:0},[]]);
  assert.equal(at(6,3,40000),'CT');
  assert.deepEqual(rounds(),[1,2,3,4,5,6,7,8,9]);
  assert.equal(db.prepare("SELECT count(*) n FROM tracks WHERE match_id='back'").get().n,1);
  // The end of a map never counts as a restore.
  for(const now of [50000,52000,54000])assert.equal(applyMap('back',state(4,2),undefined,now),null);
  assert.deepEqual(score(),{a:6,b:3});
});
test('a map that does not fit the veto can take the place of the next one',async()=>{
  const {mismatch,playInstead}=require('../dist/matchEngine');
  const order=id=>db.prepare(`SELECT c.name||':'||mm.veto_type||':'||coalesce(mm.team1_started_as,'') FROM match_maps mm JOIN cs2_maps c ON c.id=mm.map_id
    WHERE match_id=? ORDER BY veto_number`).pluck().all(id);
  seed('wrong',3);
  db.prepare("UPDATE match_maps SET team1_started_as='T' WHERE match_id='wrong' AND map_number=2").run();
  db.prepare("INSERT INTO match_maps (match_id,map_id,veto_number,veto_type) VALUES ('wrong',(SELECT id FROM cs2_maps WHERE name=?),4,'ban')").run(names[3]);
  assert.equal(mismatch('wrong',state(0,0,names[0],'live')),undefined);
  assert.equal(mismatch('wrong',state(0,0,names[1],'warmup')).urgent,false);
  const auth=await (await write('/gsi/token/wrong',{},'POST')).json();
  const send=map=>write('/gsi',{auth,map,round:{phase:'freezetime'},allplayers:{}},'POST');
  const health=async()=>(await fetch(base+'/diagnostics/wrong')).json();
  await send(state(0,0,names[1],'live'));
  assert.deepEqual([(await health()).wrong.kind,(await health()).wrong.map],['other',names[1]]);
  const use=async map=>(await write('/recovery/wrong',{action:'playInstead',map},'POST')).status;
  assert.equal(await use(names[4]),409);
  assert.equal(await use(names[1]),204);
  // The two change places with their sides.
  assert.deepEqual(order('wrong'),[names[1]+':pick:T',names[0]+':pick:CT',names[2]+':pick:CT',names[3]+':ban:']);
  assert.equal((await send(state(0,0,names[1],'live'))).status,200);
  assert.equal((await health()).wrong,undefined);
  assert.throws(()=>playInstead('wrong',names[2]),/already/);
  assert.equal(mismatch('wrong',state(0,0,names[2],'live')),undefined);
  applyMap('wrong',state(13,5,names[1]));
  // A banned map and one that is not in the veto.
  playInstead('wrong',names[3]);
  assert.deepEqual(order('wrong').slice(1),[names[3]+':pick:CT',names[2]+':pick:CT',names[0]+':ban:']);
  playInstead('wrong','de_new');
  assert.equal(order('wrong')[1],'de_new:pick:CT');
  assert.throws(()=>playInstead('wrong',names[1]),/already played/);
});
test('the last map can be opened again and follows CS2',async()=>{
  const {mismatch,reopen}=require('../dist/matchEngine');
  seed('reopen',3);
  const row=n=>db.prepare("SELECT id,status,team1_score a,team2_score b,winner_team w FROM match_maps WHERE match_id='reopen' AND map_number=?").get(n);
  applyMap('reopen',state(13,5));
  applyMap('reopen',state(13,10,names[1]));
  assert.equal(status('reopen'),'completed');
  for(let n=1;n<=23;n++)db.prepare("INSERT INTO rounds VALUES ('reopen',?,?,'{\"players\":[]}')").run(names[1],n);
  assert.equal(mismatch('reopen',state(13,10,names[1])),undefined);
  assert.equal(mismatch('reopen',state(12,10,names[1],'live')).kind,'again');
  assert.throws(()=>reopen('reopen',row(1).id),/finished last/);
  // Without its confirmation nothing happens.
  assert.equal((await write('/recovery/reopen',{action:'reopen',mapId:row(2).id},'POST')).status,400);
  const lead=row(2).a>row(2).b?'a':'b',total=()=>row(2).a+row(2).b;
  assert.equal((await write('/recovery/reopen',{action:'reopen',mapId:row(2).id,confirm:'reopen'},'POST')).status,204);
  assert.deepEqual([status('reopen'),row(2).status,row(2).w,row(2)[lead],total()],['live','live',null,12,22]);
  assert.equal(db.prepare("SELECT max(n) FROM rounds WHERE match_id='reopen'").pluck().get(),22);
  // CS2 repeats the old end until the round is loaded.
  assert.equal(applyMap('reopen',state(13,10,names[1])),null);
  assert.equal(row(2).status,'live');
  assert.ok(applyMap('reopen',state(12,10,names[1],'live')));
  assert.ok(applyMap('reopen',state(12,11,names[1],'live')));
  assert.ok(applyMap('reopen',state(13,11,names[1])));
  assert.deepEqual([status('reopen'),row(2).status,total()],['completed','completed',24]);
  assert.equal(row(1).status,'completed');
});
test('the start of a late match can be moved until it is live',async()=>{
  seed('belated',1);
  const move=async minutes=>(await write('/matches/belated/start',{minutes},'PUT')).status;
  assert.equal(await move(10),204);
  const left=()=>db.prepare("SELECT strftime('%s',match_date)-strftime('%s','now') FROM matches WHERE id='belated'").pluck().get();
  assert.ok(left()>595&&left()<=600);
  for(const bad of [0,1.5,601,'5',undefined])assert.equal(await move(bad),400);
  applyMap('belated',state(0,0,names[0],'live'));
  assert.equal(await move(10),409);
});
test('admin key, GSI validation, private tokens, isolated sockets and reconnects',{timeout:5000}, async () => {
  seed('a'); seed('b');
  const post = (path,body={},admin=false) => fetch(base+path,{method:'POST',
    headers:{'Content-Type':'application/json',Authorization:admin?'Bearer test':''},body:JSON.stringify(body)});
  assert.equal((await post('/gsi/token/a')).status,401);
  assert.equal((await post('/gsi',{auth:{token:'a'}})).status,401);
  const connect = id => new WebSocket('ws://127.0.0.1:'+wss.address().port+'/?matchId='+id);
  const b=connect('b');
  await once(b,'open');
  const received=[];
  b.on('message', data=>received.push(JSON.parse(data)));
  for(const [id,score] of [['a',1],['b',2]]) {
    const auth=await (await post('/gsi/token/'+id,{},true)).json();
    assert.equal((await post('/gsi',{auth,map:{}})).status,400);
    assert.equal((await post('/gsi',{auth,map:state(score,0,names[0],'live')})).status,200);
    const snapshot=await (await fetch(base+'/gsi/state/'+id)).json();
    assert.equal(snapshot.auth,undefined);
    assert.equal(snapshot.map.team_ct.score,score);
    const replay=connect(id);
    const {sent,...replayed}=JSON.parse((await once(replay,'message'))[0]);
    assert.ok(sent>=snapshot.received);
    assert.deepEqual(replayed,snapshot);
    replay.close();
  }
  assert.deepEqual(received.map(s=>s.map.team_ct.score),[2]);
  b.close();
});

test('saving the veto preserves results and rejects a different played map', async () => {
  seed('edit');
  applyMap('edit',state(8,13));
  const rows=db.prepare("SELECT * FROM match_maps WHERE match_id='edit' ORDER BY veto_number").all();
  const save = () => fetch(base+'/matches/edit/maps/veto',{method:'PUT',
    headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify({vetoes:rows})});
  assert.equal((await save()).status,200);
  rows[0].map_id=rows[1].map_id;
  assert.equal((await save()).status,409);
  assert.equal(db.prepare("SELECT winner_team FROM match_maps WHERE match_id='edit' AND map_number=1").get().winner_team,1);
});

async function write(path,body,method='POST') {
  return fetch(base+path,{method,headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify(body)});
}
test('two tournaments share one React HUD with independent rules', async()=>{
  const hud=(await (await fetch(base+'/huds')).json()).find(h=>h.component==='pivotal-one');
  const rules=await (await write('/rulesets',{name:'Short',max_regulation_rounds:16,overtime_rounds_per_side:2})).json();
  assert.equal(rules.rounds_to_win,9);
  for (const ruleset_id of [rules.id,1]) {
    const event=await (await write('/tournaments',{name:'Open '+ruleset_id,hud_id:hud.id,ruleset_id})).json();
    assert.equal(event.hud_name,hud.name);
    const match=await (await write('/matches',{team1_id:1,team2_id:2,tournament_id:event.id,format:'BO1'})).json();
    const meta=await (await fetch(base+'/matches/'+match.id)).json();
    assert.equal(meta.hud_component,'pivotal-one');
    assert.equal(meta.max_regulation_rounds,ruleset_id===1?24:16);
    if(ruleset_id===1) continue;
    const auth=await (await write('/gsi/token/'+match.id,{})).json();
    const allplayers={p:{name:'MVP',team:'T',match_stats:{kills:12}}};
    await write('/gsi',{auth,map:state(5,8,names[0],'live'),allplayers});
    assert.equal((await write('/gsi',{auth,map:state(5,9)})).status,200);
    const result=await (await fetch(base+'/gsi/state/'+match.id)).json();
    assert.equal(result.result.status,'completed');
    assert.equal(result.allplayers.p.name,'MVP');
    assert.equal(result.result.wins1,1);
    assert.equal(result.auth,undefined);
    assert.ok(db.prepare('SELECT 1 FROM results WHERE match_id=?').get(match.id));
  }
  assert.equal((await write('/rulesets/'+rules.id,{},'DELETE')).status,409);
});
test('match dates are stored in UTC, kept when omitted and validated',async()=>{
  const body={team1_id:1,team2_id:2,format:'BO1'};
  const match=await (await write('/matches',{...body,match_date:'2027-01-16T18:00:00+01:00'})).json();
  assert.equal(match.match_date,'2027-01-16 17:00:00');
  const path='/matches/'+match.id;
  assert.equal((await (await write(path,body,'PUT')).json()).match_date,'2027-01-16 17:00:00');
  assert.equal((await (await write(path,{...body,match_date:'2027-02-01T10:30:00.000Z'},'PUT')).json()).match_date,'2027-02-01 10:30:00');
  for(const match_date of ['soon','2027-13-40T10:00:00Z',5])
    assert.equal((await write(path,{...body,match_date},'PUT')).status,400);
  assert.ok((await (await write('/matches',body)).json()).match_date);
});
test('a match keeps whether it decides the event',async()=>{
  const body={team1_id:1,team2_id:2,format:'BO1'};
  const made=await (await write('/matches',{...body,decides_event:true})).json();
  assert.equal(made.decides_event,1);
  const changed=await (await write('/matches/'+made.id,body,'PUT')).json();
  assert.equal(changed.decides_event,0);
});
test('matches list live first, then next upcoming, then latest completed',async()=>{
  const ids=['o1','o2','o3','o4','o5','o6'];
  ids.forEach((id,i)=>{
    db.prepare("INSERT INTO matches(id,team1_id,team2_id,format,status,match_date) VALUES (?,1,2,'BO1',?,?)")
      .run(id,['upcoming','completed','live','upcoming','completed','live'][i],'2030-01-0'+(i+1)+' 12:00:00');
  });
  const list=await (await fetch(base+'/matches')).json();
  assert.deepEqual(list.map(m=>m.id).filter(id=>ids.includes(id)),['o6','o3','o1','o4','o5','o2']);
  // What ended last comes first, whatever was planned.
  db.prepare("INSERT INTO results VALUES ('o2',?)").run(JSON.stringify({received:Date.parse('2030-01-07T12:00:00Z')}));
  const ended=await (await fetch(base+'/matches')).json();
  assert.deepEqual(ended.map(m=>m.id).filter(id=>ids.includes(id)),['o6','o3','o1','o4','o2','o5']);
  db.prepare("DELETE FROM matches WHERE id IN ('o1','o2','o3','o4','o5','o6')").run();
});
test('camera profiles accept direct media URLs and refuse embedded credentials',async()=>{
  const player={steam_id:'76561190000001000',first_name:'A',last_name:'B',nickname:'Test',camera_url:'https://example.org/cam.mjpeg'};
  const saved=await (await write('/players',player)).json();
  assert.equal(saved.camera_url,player.camera_url);
  assert.equal((await write('/players/'+saved.id,{...player,camera_url:'https://user:pass@example.org'},'PUT')).status,400);
  const updated=await (await write('/players/'+saved.id,{...player,camera_url:''},'PUT')).json();
  assert.equal(updated.camera_url,null);
});

test('director requires admin, synchronizes per match and replays controls before game state',{timeout:5000}, async()=>{
  seed('production');seed('other');
  const path='/director/production';
  assert.equal((await fetch(base+path,{method:'PATCH'})).status,401);
  assert.equal((await write('/director/unlock',{})).status,204);
  assert.equal((await write(path,{mode:'invalid'},'PATCH')).status,400);
  assert.equal((await write(path,{focus:true},'PATCH')).status,409);
  const auth=await (await write('/gsi/token/production',{})).json();
  await write('/gsi',{auth,map:state(2,1,names[0],'live')});
  const connect=id=>new WebSocket('ws://127.0.0.1:'+wss.address().port+'/?matchId='+id);
  const output=connect('production'), other=connect('other');
  const foreign=[];
  other.on('message',m=>foreign.push(m));
  await Promise.all([once(output,'message'),once(other,'open')]);
  const command=once(output,'message');
  const res=await write(path,{mode:'manual',cameras:false,clear:true},'PATCH');
  assert.equal(res.status,200);
  assert.equal(JSON.parse((await command)[0]).director.clear,true);
  await write(path,{focus:true,clear:false},'PATCH');
  const replay=connect('production');
  const frames=[];
  await new Promise(resolve=>replay.on('message',m=>{frames.push(JSON.parse(m));if(frames.length===2) resolve();}));
  assert.deepEqual(frames[0].director.override,{round:'de_mirage/3',focus:true});
  assert.equal(frames[0].director.cameras,false);
  assert.equal(frames[1].map.round,3);
  assert.deepEqual(foreign,[]);
  for(const client of [output,other,replay])client.close();
});

test('live round archive, original clutch size, recovery and replay safety',async()=>{
  seed('restart',1);
  const auth=await (await write('/gsi/token/restart',{})).json();
  const map=state(0,0,names[0],'live');
  const allplayers=Object.fromEntries(Array.from({length:10},(_,i)=>[String(i),{
    team:i<5?'CT':'T',name:'P'+i,observer_slot:i,state:{health:100,round_kills:0},match_stats:{kills:0}
  }]));
  const feed=(round)=>write('/gsi',{auth,map,allplayers,round,provider:{steamid:'observer'}});
  await feed({phase:'freezetime'});
  for(const i of [1,2,3,4,8,9])allplayers[i].state.health=0;
  await feed({phase:'live'});
  allplayers[0].state.round_kills=5;
  for(const i of [5,6,7])allplayers[i].state.health=0;
  map.team_ct.score=1;
  await feed({phase:'over',win_team:'CT'});
  await feed({phase:'over',win_team:'CT'});
  const g=await (await fetch(base+'/gsi/state/restart')).json();
  assert.equal(g.events.clutch.count,3);
  assert.equal(g.events.ace,'P0');
  assert.deepEqual(g.clutches,{1:{id:'0',count:3}});
  const history=async()=>await (await fetch(base+'/history/restart')).json();
  assert.equal((await history()).length,1);
  const final={auth,map:state(7,13),allplayers};
  assert.equal((await write('/gsi',final)).status,200);
  const mapId=db.prepare("SELECT id FROM match_maps WHERE match_id='restart'").get().id;
  assert.equal((await write('/recovery/restart',{action:'reset'})).status,400);
  assert.equal((await write('/recovery/restart',{action:'restore',confirm:'restart',mapId,a:1,b:0})).status,204);
  assert.equal(status('restart'),'live');
  assert.equal((await history()).length,1);
  assert.equal((await write('/gsi',final)).status,204);
  assert.equal((await (await fetch(base+'/diagnostics/restart')).json()).held,true);
  await write('/recovery/restart',{action:'resume'});
  assert.equal((await write('/gsi',final)).status,200);
  await write('/recovery/restart',{action:'reset',confirm:'restart'});
  assert.equal(status('restart'),'upcoming');
  assert.deepEqual(await history(),[]);
  assert.deepEqual(await (await fetch(base+'/gsi/state/restart')).json(),{});
  assert.equal(db.prepare("SELECT count(*) n FROM results WHERE match_id='restart'").get().n,0);
  const row=db.prepare('SELECT * FROM match_maps WHERE id=?').get(mapId);
  assert.equal(row.team1_score,0);assert.equal(row.winner_team,null);assert.equal(row.veto_type,'pick');
});
test('director scenes, automation validation and persistent controls',async()=>{
  seed('desk');
  const endpoint='/director/desk';
  const patch={scene:'break',transition:'fade',title:'Back soon',seconds:120,hidden:['feed'],
    rules:{ace:{enabled:true,duration:4,priority:99,cooldown:8,transition:'cut'}}};
  assert.equal((await write(endpoint,patch,'PATCH')).status,200);
  const program=JSON.parse(db.prepare("SELECT program FROM production WHERE match_id='desk'").get().program);
  assert.equal(program.scene,'break');assert.equal(program.rules.ace.priority,99);
  // Scenes from before lead to the one that took their place.
  for(const [old,now] of [['half','scoreboard'],['series','break'],['ace','game'],['issues','issues']])
    assert.equal((await (await write(endpoint,{scene:old},'PATCH')).json()).scene,now);
  await write(endpoint,patch,'PATCH');
  assert.equal((await write(endpoint,{scene:'bad'},'PATCH')).status,400);
  assert.equal((await write(endpoint,{rules:{ace:{}}},'PATCH')).status,400);
  assert.equal((await write(endpoint,{hidden:['bad']},'PATCH')).status,400);
  const shown=async show=>{const r=await write(endpoint,{show},'PATCH');return r.ok?(await r.json()).shown:r.status;};
  const feed=(await shown({feed:10})).feed;
  assert.ok(feed>Date.now()+8000&&feed<=Date.now()+10000);
  assert.deepEqual(Object.keys(await shown({radar:5})),['feed','radar']);
  assert.deepEqual(Object.keys(await shown({feed:0})),['radar']);
  for(const bad of [{bad:5},{feed:-1},{feed:1.5},{feed:'5'},['feed'],null])assert.equal(await shown(bad),400);
});
test('sponsor scoping and camera calibration',async()=>{
  const tournament=db.prepare("SELECT id FROM tournaments LIMIT 1").get().id;
  const match=db.prepare("SELECT id FROM matches WHERE tournament_id=?").get(tournament).id;
  const sponsor={name:'Local',logo:'/images/uploads/example.png',seconds:15,group_name:'Test',placement:'left',screens:['game'],tournaments:[tournament]};
  assert.equal((await write('/sponsors',sponsor)).status,204);
  const [saved,...others]=await (await fetch(base+'/sponsors?match='+match)).json();
  assert.equal(others.length,0);
  assert.equal(saved.color,null);
  assert.equal((await write('/sponsors',{...sponsor,id:saved.id,color:'#FFCC00'})).status,204);
  assert.equal((await (await fetch(base+'/sponsors?match='+match)).json())[0].color,'#FFCC00');
  for(const color of ['yellow','#fc0',5])assert.equal((await write('/sponsors',{...sponsor,id:saved.id,color})).status,400);
  assert.equal((await (await fetch(base+'/sponsors?match=desk')).json()).length,0);
  const player=db.prepare('SELECT id FROM players LIMIT 1').get().id;
  assert.equal((await write('/calibration/'+player,{x:1,y:0,zoom:1.2,mirror:true,delay:0},'PUT')).status,204);
  assert.equal((await write('/calibration/'+player,{x:1,y:0,zoom:10,delay:0},'PUT')).status,400);
});
test('sponsors of removed scenes move to the scene that took their place',()=>{
  const {installProduction}=require('../dist/production');
  const insert=screens=>db.prepare("INSERT INTO sponsors(name,logo,group_name,seconds,placement,screens) VALUES ('Old','/images/uploads/old.png','Partner',10,'top',?)").run(JSON.stringify(screens)).lastInsertRowid;
  const ids=[insert(['half','technical']),insert(['lineups','vetoStrip','series']),insert(['player','starting'])];
  installProduction();
  const screens=id=>JSON.parse(db.prepare('SELECT screens FROM sponsors WHERE id=?').pluck().get(id)).sort();
  // Pauses go to the break: on the game HUD they would be on screen during every round.
  assert.deepEqual(ids.map(screens),[['break'],['break','teams','veto'],['starting','teams']]);
  for(const id of ids)db.prepare('DELETE FROM sponsors WHERE id=?').run(id);
});

test('upgrade archives both old HUDs once and preserves tournament rules', () => {
  const {initializeCatalog}=require('../dist/database/catalog');
  const Database=require('better-sqlite3');
  const copy=new Database(db.serialize());
  try {
    for(const slug of ['classic','compact']){
      const hud=copy.prepare('INSERT INTO huds(slug,name,component) VALUES (?,?,?)').run(slug,slug,slug);
      copy.prepare('INSERT INTO tournaments(name,hud_id,ruleset_id) VALUES (?,?,1)').run(slug,hud.lastInsertRowid);
    }
    const rules=()=>copy.prepare('SELECT id,ruleset_id FROM tournaments ORDER BY id').all();
    const before=rules();
    // Events used to have map pools of their own.
    copy.exec(`CREATE TABLE map_pools (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL);
      CREATE TABLE pool_maps (pool_id INTEGER REFERENCES map_pools ON DELETE CASCADE, map_id INTEGER REFERENCES cs2_maps ON DELETE RESTRICT, PRIMARY KEY(pool_id,map_id));
      ALTER TABLE tournaments ADD COLUMN pool_id INTEGER REFERENCES map_pools(id);
      INSERT INTO map_pools VALUES (1,'Old'); INSERT INTO pool_maps SELECT 1,id FROM cs2_maps; UPDATE tournaments SET pool_id=1;`);
    initializeCatalog(copy);
    assert.equal(copy.prepare("SELECT count(*) FROM sqlite_master WHERE name IN ('map_pools','pool_maps') OR sql LIKE '%pool_id%'").pluck().get(),0);
    initializeCatalog(copy);
    assert.deepEqual(rules(),before);
    assert.deepEqual(copy.prepare('SELECT slug FROM huds').pluck().all(),['pivotal-one']);
    assert.deepEqual(copy.prepare('SELECT slug FROM archived_huds ORDER BY slug').pluck().all(),['classic','compact']);
    assert.equal(copy.prepare('SELECT count(*) FROM tournaments WHERE hud_id IS NOT (SELECT id FROM huds)').pluck().get(),0);
    assert.deepEqual(copy.pragma('foreign_key_check'),[]);
  } finally { copy.close(); }
});
test('the last round of a half keeps its sides, whenever CS2 raises the round number',()=>{
  const at=(round,ct,t,phase='live')=>({name:names[0],phase,round,team_ct:{score:ct},team_t:{score:t}});
  for(const [id,ended] of [['late',[at(11,8,4),at(12,8,4)]],['early',[at(12,7,4),at(12,8,4)]]]){
    seed(id,1);
    assert.equal(applyMap(id,at(11,7,4),'live'),'CT');
    for(const map of [...ended,at(12,8,4,'intermission')])assert.equal(applyMap(id,map,'over'),'CT');
    const row=db.prepare('SELECT team1_score a,team2_score b FROM match_maps WHERE match_id=?').get(id);
    assert.deepEqual([row.a,row.b],[8,4]);
    // The sides change with the next buy time. Its first round ends on the new sides.
    assert.equal(applyMap(id,at(12,4,8),'freezetime'),'T');
    assert.equal(applyMap(id,at(13,4,8),'over'),'T');
    assert.equal(applyMap(id,at(13,5,8),'over'),'T');
  }
  // After a restart of the server in the break, only the score is known.
  seed('restarted',1);
  assert.equal(applyMap('restarted',at(12,8,4,'intermission'),'over'),'CT');
});
test('a reset frees a map that only came from the game, and unknown maps stay out of the pool',async()=>{
  const match=await (await write('/matches',{team1_id:1,team2_id:2,format:'BO1'})).json();
  const live=name=>applyMap(match.id,state(0,0,name,'live'));
  assert.equal(live('de_workshop_test'),'CT');
  assert.equal(db.prepare("SELECT in_active_pool FROM cs2_maps WHERE name='de_workshop_test'").pluck().get(),0);
  assert.equal(live('de_mirage'),null);
  await write('/recovery/'+match.id,{action:'reset',confirm:match.id});
  assert.equal(live('de_mirage'),'CT');
});
test('the starting side of a live map can be corrected with its scores and rounds',async()=>{
  seed('sides',1);
  applyMap('sides',state(2,1,names[0],'live'));
  db.prepare('INSERT INTO rounds VALUES (?,?,?,?)').run('sides',names[0],1,JSON.stringify({n:1,winner:1,ct:1,score:[1,0],players:[{steam:'a',team:1}],kills:[{team:1}]}));
  const row=()=>db.prepare("SELECT * FROM match_maps WHERE match_id='sides'").get();
  const save=patch=>write('/matches/sides/maps/veto',{vetoes:[{...row(),...patch}]},'PUT');
  assert.equal((await save({team1_started_as:'T'})).status,200);
  assert.deepEqual([row().team1_started_as,row().team1_score,row().team2_score,row().status],['T',1,2,'live']);
  const [round]=await (await fetch(base+'/history/sides')).json();
  assert.deepEqual([round.winner,round.ct,round.score,round.players[0].team,round.kills[0].team],[2,2,[0,1],2,2]);
  assert.equal(applyMap('sides',state(2,1,names[0],'live')),'T');
  db.prepare("UPDATE match_maps SET status='completed' WHERE match_id='sides'").run();
  assert.equal((await save({team1_started_as:'CT'})).status,409);
});
test('deleted maps stay deleted and the floor height is saved',async()=>{
  const id=db.prepare("SELECT id FROM cs2_maps WHERE name='de_cache'").pluck().get();
  assert.equal((await write('/maps/'+id,{},'DELETE')).status,204);
  require('../dist/database/schema').initializeDatabase();
  assert.equal(db.prepare("SELECT 1 FROM cs2_maps WHERE name='de_cache'").get(),undefined);
  const body={name:'de_floors',display_name:'Floors',scale:'5',threshold:'-100'};
  const map=await (await write('/maps',body)).json();
  assert.equal(map.threshold,-100);
  const put=async patch=>(await (await write('/maps/'+map.id,{name:'de_floors',display_name:'Floors',...patch},'PUT')).json()).threshold;
  assert.equal(await put({}),-100);
  assert.equal(await put({threshold:''}),null);
  // Zones are kept by a save that does not name them, and go with null.
  const zones=async(patch,name='de_floors')=>{const r=await write('/maps/'+map.id,{name,display_name:'Floors',...patch},'PUT');return r.ok?(await r.json()).zones:r.status;};
  const mid=[{name:'Mid',x:10,y:20},{name:'Ramp',x:5,y:5,lower:true}];
  assert.deepEqual(JSON.parse(await zones({zones:mid})),mid);
  const full=await write('/maps/'+map.id,{name:'de_floors',display_name:'Floors',zones:Array(201).fill(mid[0])},'PUT');
  assert.deepEqual([full.status,(await full.json()).error],[400,'A map can have up to 200 zone points. This one has 201.']);
  assert.deepEqual(JSON.parse(await zones({})),mid);
  for(const bad of [[{name:' ',x:1,y:1}],[{name:'Mid',x:2000,y:1}],[null],'Mid'])assert.equal(await zones({zones:bad}),400);
  assert.equal(await zones({zones:null}),null);
});
test('uploads are named by type and cannot be deleted over the API',async()=>{
  const fs=require('node:fs'),path=require('node:path'),headers={Authorization:'Bearer test'};
  const body=new FormData();
  body.append('image',new Blob(['x'],{type:'image/jpeg'}),'logo.jfif');
  const {filename}=await (await fetch(base+'/upload',{method:'POST',headers,body})).json();
  const file=path.join(require('../dist/database/uploads').uploadsDir,filename);
  try {
    assert.match(filename,/\.jpg$/);
    for(const name of [filename,'..%2Fuploads%2F'+filename,'..%5Cuploads%5C'+filename])
      assert.equal((await fetch(base+'/upload/'+name,{method:'DELETE',headers})).status,404);
    assert.ok(fs.existsSync(file));
    const served=await fetch(base.replace(/\/api$/,'')+'/images/uploads/'+filename);
    assert.equal(await served.text(),'x');
  } finally { fs.rmSync(file,{force:true}); }
});
test('images can be links, and a replaced upload is deleted when nothing else uses it',async()=>{
  const fs=require('node:fs'),path=require('node:path'),{uploadsDir}=require('../dist/database/uploads');
  const url='/images/uploads/shared.png',file=path.join(uploadsDir,'shared.png'),link='https://cdn.example.com/logo.webp';
  fs.writeFileSync(file,'x');
  try{
    const team=await (await write('/teams',{name:'Image team',short_name:'IMG',logo_url:url})).json();
    const body={steam_id:'76561190000000777',nickname:'image',picture_url:url};
    const player=await (await write('/players',body)).json();
    assert.equal((await write('/teams/'+team.id,{name:'Image team',short_name:'IMG',logo_url:'javascript:alert(1)'},'PUT')).status,400);
    const saved=await (await write('/teams/'+team.id,{name:'Image team',short_name:'IMG',logo_url:link},'PUT')).json();
    assert.equal(saved.logo_url,link);
    assert.ok(fs.existsSync(file));
    assert.equal((await write('/players/'+player.id,{},'DELETE')).status,204);
    assert.equal(fs.existsSync(file),false);
    assert.equal((await write('/teams/'+team.id,{},'DELETE')).status,204);
    const sponsor={name:'Link',logo:link,seconds:15,group_name:'Test',placement:'left',screens:['game'],tournaments:[]};
    assert.equal((await write('/sponsors',sponsor)).status,204);
    assert.equal((await write('/sponsors',{...sponsor,logo:'http://cdn.example.com/a.png'})).status,400);
    db.prepare("DELETE FROM sponsors WHERE name='Link'").run();
  }finally{fs.rmSync(file,{force:true});}
});
test('director messages carry the server time',{timeout:5000},async()=>{
  seed('clock',1);
  const connect=()=>new WebSocket('ws://127.0.0.1:'+wss.address().port+'/?matchId=clock');
  const first=connect();
  await once(first,'open');
  const pushed=once(first,'message');
  await write('/director/clock',{scene:'break',seconds:20},'PATCH');
  const replay=connect();
  for(const [raw] of [await pushed,await once(replay,'message')]){
    const {sent,director}=JSON.parse(raw);
    assert.ok(sent>=director.takenAt);
  }
  first.close();replay.close();
});
test('results set by hand count for the series and can be corrected and removed',async()=>{
  seed('hand');
  const rows=()=>db.prepare("SELECT * FROM match_maps WHERE match_id='hand' ORDER BY map_number").all();
  const ids=rows().map(r=>r.id);
  const set=(i,winner,score1,score2)=>write('/matches/hand/maps/'+ids[i]+'/result',{winner,score1,score2},'PUT');
  const auth=await (await write('/gsi/token/hand',{})).json();
  const feed=map=>write('/gsi',{auth,map,allplayers:{}});
  const snapshot=async()=>(await fetch(base+'/gsi/state/hand')).json();
  for(const body of [[1,5,13],[3,0,0],[undefined,0,0],[1,-1,0],[1,1.5,0]])assert.equal((await set(0,...body)).status,400);
  assert.equal((await set(0,null)).status,409);
  assert.equal((await write('/matches/a/maps/'+ids[0]+'/result',{winner:1},'PUT')).status,409);
  assert.equal((await write('/matches/none/maps/'+ids[0]+'/result',{winner:1},'PUT')).status,404);
  // An advantage does not start the match, and CS2 goes on with the next map.
  assert.deepEqual(await (await set(0,1,0,0)).json(),{status:'upcoming'});
  assert.equal((await feed(state(0,0,names[0],'live'))).status,204);
  assert.equal((await feed(state(3,5,names[1],'live'))).status,200);
  assert.equal(status('hand'),'live');
  // Ending a live map by hand ends it for the show too. CS2 no longer changes it.
  assert.deepEqual(await (await set(1,2,3,13)).json(),{status:'live'});
  let last=await snapshot();
  assert.deepEqual([last.map.phase,last.map.team_ct.score,last.map.team_t.score,last.result],['gameover',3,13,{status:'live',wins1:1,wins2:1}]);
  assert.equal((await feed(state(4,5,names[1],'live'))).status,204);
  assert.deepEqual([rows()[1].team1_score,rows()[1].winner_team],[3,2]);
  // Turning the winner around decides the match. Correcting it opens the match again.
  assert.deepEqual(await (await set(1,1,13,3)).json(),{status:'completed'});
  assert.deepEqual((await snapshot()).result,{status:'completed',wins1:2,wins2:0});
  assert.deepEqual(await (await set(0,2,0,0)).json(),{status:'live'});
  last=await snapshot();
  assert.deepEqual([last.map.name,last.map.team_ct.score,last.result.wins2],[names[1],13,1]);
  // A removed result is open for CS2 again, without the rounds of before.
  db.prepare('INSERT INTO rounds VALUES (?,?,?,?)').run('hand',names[1],9,'{}');
  // An open map before a played one would take the game data of the later map.
  assert.equal((await set(0,null)).status,409);
  assert.equal((await set(1,null)).status,200);
  assert.deepEqual([rows()[1].status,rows()[1].winner_team,await snapshot()],['upcoming',null,{}]);
  assert.equal((await feed(state(0,0,names[1],'live'))).status,200);
  assert.equal(db.prepare("SELECT count(*) FROM rounds WHERE match_id='hand'").pluck().get(),0);
  db.prepare("UPDATE match_maps SET veto_type='ban' WHERE id=?").run(ids[2]);
  assert.equal((await set(2,1,0,0)).status,409);
});
test('a removed result does not come back from the final scoreboard',()=>{
  seed('gone');
  const first=()=>db.prepare("SELECT * FROM match_maps WHERE match_id='gone' AND map_number=1").get();
  applyMap('gone',state(13,8));
  setResult('gone',first().id,null,0,0);
  assert.equal(applyMap('gone',state(13,8)),null);
  assert.equal(first().status,'upcoming');
  // Once the map has started again, its end counts.
  assert.ok(applyMap('gone',state(0,0,names[0],'live')));
  assert.ok(applyMap('gone',state(13,8)));
  assert.equal(first().status,'completed');
});
test('a match completed by hand stays completed when a score is corrected',async()=>{
  seed('closed');
  applyMap('closed',state(8,13));
  db.prepare("UPDATE matches SET status='completed' WHERE id='closed'").run();
  const id=db.prepare("SELECT id FROM match_maps WHERE match_id='closed' AND map_number=1").pluck().get();
  assert.deepEqual(await (await write('/matches/closed/maps/'+id+'/result',{winner:1,score1:13,score2:9},'PUT')).json(),{status:'completed'});
});
