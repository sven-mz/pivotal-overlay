const {test,after} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
Object.assign(process.env, {RECORDINGS_DIR:require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'pivotal-rec-')),OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
const {record} = require('../dist/production');
const {playback} = require('../dist/recorder');
after(()=>{wss.close();server.close();db.close();});

const steam=i=>'7656119800000000'+i;
db.exec("INSERT INTO teams (name,short_name) VALUES ('A','A'),('B','B')");
const add=id=>db.prepare("INSERT INTO matches(id,team1_id,team2_id,format) VALUES (?,1,2,'BO1')").run(id);
/** Plays one round. Everyone walks 100 units a second. `times` are the seconds at which the game sends data. */
function round(match,n,times,{first='freezetime',dead={}}={}){
  const send=(phase,at,score=n-1)=>record(match,{team1Side:'CT',round:{phase,win_team:phase==='over'?'CT':undefined},
    map:{name:'de_mirage',phase:'live',round:score,team_ct:{score},team_t:{score:0}},
    allplayers:Object.fromEntries(Array.from({length:10},(_,i)=>[steam(i),{team:i<5?'CT':'T',name:'P'+i,position:`${at*100}.4, ${i}, -8.2`,
      state:{health:at>=(dead[i]??Infinity)?0:100,round_kills:0}}]))},undefined,1e12+n*1e6+at*1000);
  if(first)send(first,-5);
  for(const at of times)send('live',at);
  send('over',60,n);
}
const saved=(match,n,i)=>JSON.parse(db.prepare('SELECT data FROM rounds WHERE match_id=? AND n=?').pluck().get(match,n)).players[i].positions;

test('positions are saved 5, 10 and 15 seconds after the buy time',()=>{
  add('walk');
  round('walk',1,[0,4.9,5.2,5.6,10,15.1,20],{dead:{3:9}});
  // The first data after each moment counts, and the dead stand nowhere.
  assert.deepEqual(saved('walk',1,0),{5:[520,0,-8],10:[1000,0,-8],15:[1510,0,-8]});
  assert.deepEqual(saved('walk',1,3),{5:[520,3,-8]});
});
test('moments without game data stay empty',()=>{
  round('walk',2,[0,5,12,15]);
  assert.deepEqual(Object.keys(saved('walk',2,0)),['5','15']);
  // Without its buy time nobody knows how far into the round it is.
  round('walk',3,[3,5,10],{first:null});
  assert.equal(saved('walk',3,0),undefined);
});
test('the HUD hears where everyone went in the first 20 seconds only',()=>{
  add('early');
  const at=(phase,s)=>record('early',{team1Side:'CT',round:{phase},map:{name:'de_mirage',phase:'live',round:0,team_ct:{score:0},team_t:{score:0}},
    allplayers:{[steam(1)]:{team:'CT',name:'P1',position:'1, 2, 3',state:{health:100,round_kills:0}}}},undefined,1e12+s*1000).early;
  assert.equal(at('freezetime',-5),undefined);
  assert.deepEqual(at('live',0),{});
  assert.deepEqual(at('live',10),{[steam(1)]:[1,2,3]});
  assert.deepEqual(at('live',19),{[steam(1)]:[1,2,3]});
  assert.equal(at('live',20),undefined);
});
test('a player has the positions of all matches, without those played from a recording',async()=>{
  if(!server.listening)await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/api/players/';
  add('second');round('second',1,[0,5]);
  if(!db.prepare('SELECT 1 FROM matches WHERE id=?').get(playback.id))add(playback.id);
  round(playback.id,1,[0,5]);
  const id=db.prepare("INSERT INTO players(steam_id,nickname,first_name,last_name) VALUES (?,'P7','','')").run(steam(7)).lastInsertRowid;
  const {maps,rounds}=await (await fetch(base+id+'/positions')).json();
  assert.deepEqual(maps.map(m=>m.name),['de_mirage']);
  assert.deepEqual(rounds.map(r=>[r.match,r.n,r.side]),[['second',1,'T'],['walk',1,'T'],['walk',2,'T']]);
  assert.deepEqual(rounds[0].at,{5:[500,7,-8]});
  const other=db.prepare("INSERT INTO players(nickname,first_name,last_name) VALUES ('None','','')").run().lastInsertRowid;
  assert.deepEqual(await (await fetch(base+other+'/positions')).json(),{maps:[],rounds:[]});
  assert.equal((await fetch(base+'9999/positions')).status,404);
  // The HUD asks for the players on the server, by side, ten seconds into the round.
  const starts=async match=>(await fetch(base.replace('players/','starts/')+match+'?map=de_mirage&players='+[steam(0),steam(7)])).json();
  assert.deepEqual(await starts('second'),{[steam(0)]:{CT:[[1000,0,-8]]},[steam(7)]:{T:[[1000,7,-8]]}});
  assert.equal((await fetch(base.replace('players/','starts/')+'second')).status,400);
});
