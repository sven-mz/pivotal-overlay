const {test,after} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
Object.assign(process.env, {RECORDINGS_DIR:require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'pivotal-rec-')),OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
const {record,recover} = require('../dist/production');
const {replay} = require('../dist/tracks');
const {bestRound} = require('../dist/playerStats');
after(()=>{wss.close();server.close();db.close();});

const steam=i=>'7656119800000000'+i;
db.exec("INSERT INTO teams (name,short_name) VALUES ('A','A'),('B','B')");
const add=id=>db.prepare("INSERT INTO matches(id,team1_id,team2_id,format) VALUES (?,1,2,'BO1')").run(id);
/** Ten updates a second for 20 seconds. Player 0 walks for ten seconds, the others stand. Player 5 dies at 12.1 s. */
function round(match,n,{first='freezetime',until=20,extra=()=>({})}={}){
  const send=(phase,at,score=n-1)=>record(match,{team1Side:'CT',round:{phase,win_team:phase==='over'?'CT':undefined},
    map:{name:'de_mirage',phase:'live',round:score,team_ct:{score},team_t:{score:0}},
    allplayers:Object.fromEntries(Array.from({length:10},(_,i)=>[steam(i),{team:i<5?'CT':'T',name:'P'+i,forward:'0.0, 1.0, 0.0',
      position:`${i?0:Math.min(at,10)*100}, ${i}, -8.2`,state:{health:i===5&&at>=12.1?0:100,round_kills:i===0&&at>=12.1?1:0}}])),...extra(at)},undefined,1e12+n*1e6+Math.round(at*1000));
  if(first)send(first,-5);
  for(let t=0;t<until*10;t++)send('live',t/10);
  send('over',until,n);send('over',until+3,n);
}
test('a round is kept with the way of every player, short for those who stand',()=>{
  add('film');round('film',1);
  const r=replay('film','de_mirage',1);
  assert.equal(r.length,20);assert.equal(r.players.length,10);assert.deepEqual([r.ct,r.winner,r.score],[1,1,[1,0]]);
  const [walker,standing]=r.players;
  assert.deepEqual(walker.path[0],[0,0,0,-8,90]);
  assert.deepEqual(walker.path.at(-1),[20,1000,0,-8,90]);
  assert.ok(walker.path.length>30&&walker.path.length<50,String(walker.path.length));
  assert.deepEqual(standing.path,[[0,0,1,-8,90],[20,0,1,-8,90]]);
  assert.equal(r.players[5].died,12.1);
  assert.deepEqual(r.kills,[{at:12.1,killer:steam(0),victim:steam(5),team:1}]);
});
test('grenades and the bomb are part of it',()=>{
  const extra=at=>({
    bomb:at<5?{state:'carried',player:steam(6),position:'1, 1, 1'}:at<7?{state:'dropped',position:`${at<6?5:9}, 1, 1`}:{state:'planted',position:'20, 1, 1'},
    grenades:{...(at>=2&&at<8&&{1:{type:'smoke',position:at<3?`${at*10}, 0, 0`:'30, 0, 0',effecttime:at<4?'0.0':String(at-4)}}),
      ...(at>=3&&at<6&&{2:{type:'inferno',flames:at<4?{a:'1, 2, 3'}:{a:'1, 2, 3',b:'4, 5, 6'}}}),3:{type:'decoy',position:'0, 0, 0'}}});
  round('film',2,{extra});
  const r=replay('film','de_mirage',2);
  assert.deepEqual(r.bomb.map(b=>[b.state,b.by,b.spot[0]]),[['carried',steam(6),1],['dropped',undefined,9],['planted',undefined,20]]);
  const [smoke,fire,...others]=r.grenades;
  assert.equal(others.length,0);
  assert.equal(smoke.open,4);assert.ok(Math.abs(smoke.end-8)<.3);
  assert.equal(fire.flames.length,2);assert.ok(Math.abs(fire.path[0][0]-3)<.3);
});
test('a round without its buy time has no replay, and a deleted round takes its own along',()=>{
  round('film',3,{first:null});
  assert.equal(replay('film','de_mirage',3),undefined);
  recover('film','reset');
  assert.equal(db.prepare('SELECT count(*) n FROM tracks').get().n,0);
});
test('the server lists the rounds with a replay and hands one out',async()=>{
  if(!server.listening)await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/api/';
  add('api');round('api',1);round('api',2,{first:null});
  assert.deepEqual((await (await fetch(base+'history/api')).json()).map(r=>r.replay),[true,false]);
  assert.equal((await (await fetch(base+'replay/api/de_mirage/1')).json()).n,1);
  assert.equal((await fetch(base+'replay/api/de_mirage/2')).status,404);
});
test('the best round of the last half is replayed',()=>{
  const r=(n,ct,frags=0,clutch=0)=>({n,ct,winner:1,players:[{team:1,frags,clutch}]});
  const all=[r(1,1,5),r(2,2,3),r(3,2,1,2),r(4,2,1)];
  assert.equal(bestRound(all,[1,2,3,4]),3);
  assert.equal(bestRound(all,[1,2,4]),2);
  assert.equal(bestRound(all,[4]),4);
  assert.equal(bestRound(all,[1]),undefined);
  assert.equal(bestRound([],[]),undefined);
});
