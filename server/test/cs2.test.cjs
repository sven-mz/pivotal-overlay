const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const fs = require('node:fs'), net = require('node:net'), os = require('node:os'), path = require('node:path');
Object.assign(process.env, {OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const steam = process.env.STEAM_PATH = fs.mkdtempSync(path.join(os.tmpdir(),'pivotal-steam-'));
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
const {countsFromZero,safeName} = require('../dist/cs2');
let base;
const id = n => '7656119800000000'+n;
const write = (url,body,method='POST') => fetch(base+url,{method,headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify(body)});
const roster = (start,count=10) => Object.fromEntries(Array.from({length:count},(_,i)=>[id(i),{name:'P'+i,team:i<count/2?'CT':'T',observer_slot:(i+start)%(start?10:99),state:{health:100}}]));
const map = {name:'de_mirage',phase:'live',round:0,team_ct:{score:0},team_t:{score:0}};
let auth;
const feed = async allplayers => {
  assert.equal((await write('/gsi',{auth,map,round:{phase:'live'},provider:{steamid:'observer'},allplayers})).status,200);
  return (await fetch(base+'/gsi/state/m')).json();
};
before(async()=>{
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:'+server.address().port+'/api';
  db.exec("INSERT INTO teams (name,short_name) VALUES ('Alpha','A'),('Beta','B'); INSERT INTO matches(id,team1_id,team2_id,format) VALUES ('m',1,2,'BO1')");
  db.exec("INSERT INTO match_maps(match_id,veto_number) VALUES ('m',1)");
  auth = await (await write('/gsi/token/m',{})).json();
});
after(()=>{wss.close();server.close();db.close();fs.rmSync(steam,{recursive:true,force:true});});

test('slots from CS2 become number keys, whichever way they are counted',async()=>{
  assert.equal(countsFromZero(roster(0)),true);
  assert.equal(countsFromZero(roster(1)),false);
  assert.equal(countsFromZero(roster(0,12)),true);
  assert.equal(countsFromZero(roster(0,4)),undefined);
  const keys = g => Array.from({length:10},(_,i)=>g.allplayers[id(i)].observer_slot);
  assert.deepEqual(keys(await feed(roster(1))),[1,2,3,4,5,6,7,8,9,0]);
  assert.deepEqual(keys(await feed(roster(0))),[1,2,3,4,5,6,7,8,9,0]);
});
test('coaches never reach the HUD',async()=>{
  await write('/players',{steam_id:id(0),nickname:'Coach',is_coach:true});
  const players = roster(0);
  players['76561198000000011'] = {name:'P11',team:'CT',observer_slot:10,state:{health:100}};
  // Not a player, CS2 can send who joined and left like this.
  players.custom = {left:[],joined:[]};
  const g = await feed(players);
  assert.equal(Object.keys(g.allplayers).length,10);
  assert.deepEqual(g.coaches,{[id(0)]:{name:'P0',team:'CT'}});
  assert.equal(g.allplayers['76561198000000011'].observer_slot,11);
  const row = db.prepare('SELECT * FROM players WHERE steam_id=?').get(id(0));
  await write('/players/'+row.id,{steam_id:row.steam_id,nickname:'Coach'},'PUT');
  assert.equal(db.prepare('SELECT is_coach FROM players WHERE id=?').pluck().get(row.id),1);
  // The form sends the country. Without it the saved one stays.
  const country=()=>db.prepare('SELECT country FROM players WHERE id=?').pluck().get(row.id);
  await write('/players/'+row.id,{steam_id:row.steam_id,nickname:'Coach',country:' DK '},'PUT');
  assert.equal(country(),'DK');
  await write('/players/'+row.id,{steam_id:row.steam_id,nickname:'Coach',is_coach:false},'PUT');
  assert.equal(country(),'DK');
});
test('fixed keys are bound in CS2 first and never carry foreign commands',{timeout:20000},async()=>{
  for (const name of ['a"b','a;quit','a\nquit','a//b','']) assert.equal(safeName(name),false);
  assert.ok(safeName('ZywOo 1'));
  let sent = '';
  const game = net.createServer(s=>s.on('data',d=>{sent+=d;})).listen(0,'127.0.0.1');
  await once(game,'listening');
  const port = game.address().port, players = roster(0);
  await feed(players);
  assert.equal((await write('/director/m/slots',{port,slots:{[id(0)]:1,[id(1)]:1}},'PUT')).status,400);
  assert.equal((await write('/director/m/slots',{port,slots:{stranger:1}},'PUT')).status,409);
  assert.equal((await write('/director/m/slots',{port,slots:{[id(9)]:1,[id(0)]:0}},'PUT')).status,204);
  assert.equal((await write('/director/m/slots',{port,slots:{[id(1)]:1},was:{}},'PUT')).status,409);
  const both=await Promise.all([1,2].map(n=>write('/director/m/slots',{port,slots:{[id(9)]:1,[id(0)]:0},was:{[id(0)]:0,[id(9)]:1}},'PUT')));
  assert.deepEqual(both.map(r=>r.status).sort(),[204,409]);
  assert.match(sent,/alias pivotal_1 "spec_player P9; spec_mode 1"\r\nbind "1" "pivotal_1"/);
  let g = await feed(players);
  assert.equal(g.allplayers[id(9)].observer_slot,1);
  assert.equal(g.allplayers[id(0)].observer_slot,0);
  assert.equal(g.allplayers[id(1)].observer_slot,2);
  players[id(2)].name = 'x;quit';
  await feed(players);
  assert.equal((await write('/director/m/slots',{port,slots:{[id(2)]:3}},'PUT')).status,409);
  assert.ok(!sent.includes('x;quit'));
  game.close();
  assert.equal((await write('/director/m/slots',{port,slots:{[id(1)]:1}},'PUT')).status,502);
  assert.equal((await (await fetch(base+'/director/m/slots')).json())[id(9)],1);
  assert.equal((await write('/director/m/slots',{port,slots:{}},'PUT')).status,502);
  assert.deepEqual(await (await fetch(base+'/director/m/slots')).json(),{});
});
test('many players are saved together or not at all',async()=>{
  db.prepare("INSERT INTO players(nickname,first_name,last_name,team_id) VALUES ('Solo','Sam','One',1)").run();
  const rows = [{steam_id:id(5),nickname:'solo',team_id:1},{steam_id:id(6),nickname:'New',team_id:1}];
  assert.equal((await write('/players/bulk',{players:[...rows,{nickname:'Bad',steam_id:'7,65612E+16'}]})).status,400);
  assert.equal(db.prepare("SELECT count(*) FROM players WHERE nickname='New'").pluck().get(),0);
  assert.deepEqual(await (await write('/players/bulk',{players:rows})).json(),{created:1,updated:1});
  assert.deepEqual(db.prepare('SELECT nickname,first_name FROM players WHERE steam_id=?').get(id(5)),{nickname:'Solo',first_name:'Sam'});
  await write('/players/bulk',{players:[{steam_id:id(5),nickname:'Renamed',team_id:2,is_coach:true}]});
  assert.deepEqual(db.prepare('SELECT nickname,team_id,is_coach FROM players WHERE steam_id=?').get(id(5)),{nickname:'Solo',team_id:2,is_coach:1});
  await write('/players/bulk',{overwrite:true,players:[{steam_id:id(5),nickname:'Renamed'}]});
  assert.deepEqual(db.prepare('SELECT nickname,first_name,team_id FROM players WHERE steam_id=?').get(id(5)),{nickname:'Renamed',first_name:'Sam',team_id:2});
  assert.deepEqual(await (await write('/teams/bulk',{teams:[{name:'alpha',short_name:'ALP'},{name:'Gamma',short_name:'G',region:'EU'}]})).json(),{created:1,updated:1});
});
test('the config asks for round wins and is installed into the library that holds CS2',async()=>{
  assert.equal((await write('/gsi/install/m',{})).status,404);
  const setup = async () => {const text = await (await fetch(base+'/setup')).text();assert.ok(!/token|cfg/.test(text)&&!text.includes(auth.token));return JSON.parse(text);};
  assert.deepEqual([(await setup()).cs2,(await setup()).config],[false,null]);
  const library = path.join(steam,'second'), folder = path.join(library,'steamapps','common','Counter-Strike Global Offensive','game','csgo','cfg');
  fs.mkdirSync(folder,{recursive:true});fs.mkdirSync(path.join(steam,'steamapps'));
  fs.writeFileSync(path.join(steam,'steamapps','libraryfolders.vdf'),'"libraryfolders"{"1"{"path" "'+library.replaceAll('\\','\\\\')+'"}}');
  assert.equal((await fetch(base+'/gsi/install/m',{method:'POST'})).status,401);
  assert.deepEqual(await (await write('/gsi/install/m',{})).json(),{folder});
  const file = fs.readFileSync(path.join(folder,'gamestate_integration_pivotaloverlay.cfg'),'utf8');
  assert.match(file,/"map_round_wins" "1"/);
  assert.ok(file.includes(auth.token));
  assert.match(fs.readFileSync(path.join(folder,'hud_off.cfg'),'utf8'),/cl_draw_only_deathnotices 1/);
  assert.match(fs.readFileSync(path.join(folder,'hud_on.cfg'),'utf8'),/cl_draw_only_deathnotices 0/);
  const hud = await fetch(base+'/gsi/hud/hud_off.cfg');
  assert.match(hud.headers.get('content-disposition'),/attachment; filename="?hud_off.cfg/);
  assert.match(await hud.text(),/unbind tab/);
  assert.equal((await fetch(base+'/gsi/hud/other.cfg')).status,404);
  // Another config takes the data away from a live match, so the pages are asked first. Scripts are not.
  const one = db.prepare("SELECT status FROM matches WHERE id='m'").pluck().get();
  const other = (await (await write('/matches',{team1_id:1,team2_id:2,format:'BO1'})).json()).id, station = await (await write('/stations',{})).json();
  const token = () => /"token" "(\w+)"/.exec(fs.readFileSync(path.join(folder,'gamestate_integration_pivotaloverlay.cfg'),'utf8'))[1];
  db.prepare("UPDATE matches SET status='upcoming' WHERE id='m'").run();
  assert.equal((await write('/gsi/install/'+other,{live:false})).status,200);
  await write('/gsi/install/m',{});
  db.prepare("UPDATE matches SET status='live' WHERE id='m'").run();
  for (const at of ['/gsi/install/'+other,`/stations/${station.id}/install`]) {
    const asked = await write(at,{live:false});
    assert.deepEqual([asked.status,(await asked.json()).live,token()],[409,true,auth.token]);
  }
  assert.equal((await write('/gsi/install/m',{live:false})).status,200);
  assert.equal((await write('/gsi/install/'+other,{live:true})).status,200);
  assert.notEqual(token(),auth.token);
  await write('/gsi/install/m',{});
  db.prepare("UPDATE matches SET status=? WHERE id='m'").run(one);
  db.prepare('DELETE FROM stations WHERE id=?').run(station.id);
  db.prepare('DELETE FROM matches WHERE id=?').run(other);
  assert.equal((await write('/gsi/config/m',{server:'http://x" "y'})).status,400);
  // The setup check knows whose config is installed and whether it leads here.
  const clock = performance.now;performance.now = () => clock.call(performance)+16000;
  const found = await setup();performance.now = clock;
  assert.deepEqual([found.cs2,found.config,found.network.open,found.network.reached],[true,{match:'m',station:null,here:true},false,null]);
  const cfg = path.join(folder,'gamestate_integration_pivotaloverlay.cfg');
  fs.writeFileSync(cfg,fs.readFileSync(cfg,'utf8').replace('127.0.0.1','192.0.2.99'));
  assert.equal((await setup()).config.here,false);
  assert.match(await (await write('/gsi/config/m',{server:'http://127.0.0.1:3000'})).text(),/"uri" "http:\/\/127\.0\.0\.1:3000\/api\/gsi"/);
});
