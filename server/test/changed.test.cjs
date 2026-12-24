const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
Object.assign(process.env, {OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
let base,one,two;
before(async () => {
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
  [one,two] = ['One','Two'].map(n => db.prepare('INSERT INTO teams (name,short_name) VALUES (?,?)').run(n,n).lastInsertRowid);
});
after(() => { wss.close(); server.close(); db.close(); });
const get = async path => (await fetch(base+path)).json();
const send = async (method,path,body) => {
  const res = await fetch(base+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer test'},body:JSON.stringify(body??{})});
  const text = await res.text();
  return {status:res.status,...(text.startsWith('{')&&{body:JSON.parse(text)})};
};
const map = name => db.prepare('SELECT id FROM cs2_maps WHERE name=?').pluck().get(name);
const match = async vetoes => {
  const {id} = (await send('POST','/matches',{team1_id:one,team2_id:two,format:'BO3'})).body;
  if (vetoes) assert.equal((await send('PUT',`/matches/${id}/maps/veto`,{vetoes})).status,200);
  return id;
};

test('a save that started from old values is refused, one without them is not',async()=>{
  const ruleset_id = db.prepare('SELECT id FROM rulesets LIMIT 1').pluck().get(), team = await get('/teams/'+one);
  const event = (await send('POST','/tournaments',{name:'Open',ruleset_id})).body, player = (await send('POST','/players',{steam_id:'76561198000000001',nickname:'P'})).body;
  const nuke = await get('/maps/'+map('de_nuke'));
  for (const [path,row,field,value] of [['/teams/',team,'short_name','X'],['/players/',player,'nickname','Q'],['/tournaments/',event,'name','Closed'],['/maps/',{...nuke,zones:null},'display_name','N']]) {
    const was = {[field]:row[field]}, put = body => send('PUT',path+row.id,{...row,...body});
    assert.equal((await put({[field]:value,was})).status,200,path);
    const late = await put({[field]:'Late',was});
    assert.deepEqual([late.status,late.body.changed],[409,true],path);
    assert.equal((await get(path+row.id))[field],value);
    assert.equal((await put({})).status,200,path);
    assert.equal((await send('PUT',path+99999,row)).status,404,path);
  }
  const sponsor = {name:'S',logo:'/images/uploads/s.png',seconds:10,group_name:'Partner',placement:'left',screens:['game'],tournaments:[]};
  await send('POST','/sponsors',sponsor);
  const {id,tournaments} = (await get('/sponsors'))[0];
  assert.equal((await send('POST','/sponsors',{...sponsor,id,tournaments:[event.id],was:{tournaments}})).status,204);
  assert.equal((await send('POST','/sponsors',{...sponsor,id,was:{tournaments}})).status,409);
  assert.equal((await send('POST','/sponsors',{...sponsor,id:999})).status,404);
});
test('the veto of a match is not overwritten and its steps keep their id',async()=>{
  const vetoes = [{veto_number:1,veto_type:'pick',map_id:map('de_mirage')},{veto_number:2,veto_type:'pick',map_id:map('de_nuke')}], id = await match(vetoes);
  const was = await get(`/matches/${id}/maps`), save = body => send('PUT',`/matches/${id}/maps/veto`,body);
  const next = [vetoes[0],{...vetoes[1],map_id:map('de_inferno')}];
  assert.equal((await save({vetoes:next,was})).status,200);
  const late = await save({vetoes,was});
  assert.deepEqual([late.status,late.body.changed],[409,true]);
  const now = await get(`/matches/${id}/maps`);
  assert.deepEqual(now.map(m=>[m.id,m.map_name,m.map_number]),[[was[0].id,'de_mirage',1],[was[1].id,'de_inferno',2]]);
  await save({vetoes:[vetoes[0]]});
  assert.equal((await get(`/matches/${id}/maps`)).length,1);
});
test('a map or team that a match needs cannot be deleted',async()=>{
  const id = await match([{veto_number:1,veto_type:'pick',map_id:map('de_nuke')}]);
  const refused = await send('DELETE','/maps/'+map('de_nuke'));
  assert.equal(refused.status,409);assert.match(refused.body.error,/active pool/);
  assert.match((await send('DELETE','/teams/'+one)).body.error,/plays in/);
  db.prepare('DELETE FROM matches').run();
  assert.equal((await send('DELETE','/maps/'+map('de_nuke'))).status,204);
  assert.equal((await send('DELETE','/teams/'+one)).status,204);
  assert.ok(id);
});
test('a Steam ID is checked, but an old one may stay',async()=>{
  assert.equal((await send('POST','/players',{steam_id:'STEAM_0:1:1',nickname:'Bad'})).status,400);
  const id = db.prepare("INSERT INTO players(steam_id,nickname,first_name,last_name) VALUES ('old','Old','','')").run().lastInsertRowid;
  assert.equal((await send('PUT','/players/'+id,{steam_id:'old',nickname:'Same'})).status,200);
  assert.equal((await send('PUT','/players/'+id,{steam_id:'new',nickname:'Same'})).status,400);
  assert.equal((await send('PUT','/players/'+id,{steam_id:'',nickname:'Same'})).status,200);
});
test('two people can each hide an element of the HUD',async()=>{
  const path = '/huds/'+(await get('/huds'))[0].id+'/hidden', put = async body => { const r = await send('PUT',path,body); return r.body?.hidden ?? r.status; };
  assert.deepEqual(await put({element:'radar',hide:true}),['radar']);
  assert.deepEqual(await put({element:'feed',hide:true}),['radar','feed']);
  assert.deepEqual(await put({element:'radar',hide:false}),['feed']);
  assert.equal(await put({element:'bad',hide:true}),400);
  assert.equal(await put({element:'radar'}),400);
});
test('the radar theme and a camera are not overwritten',async()=>{
  const theme = body => send('PUT','/settings/radar_theme',body);
  assert.equal((await theme({value:'a',was:null})).status,200);
  assert.equal((await theme({value:'b',was:null})).body.changed,true);
  assert.equal((await theme({value:'b',was:'a'})).status,200);
  assert.equal((await theme({value:'c'})).status,200);
  const id = db.prepare('SELECT id FROM players LIMIT 1').pluck().get(), plain = {zoom:1,x:0,y:0,mirror:0,delay:0};
  const camera = body => send('PUT','/calibration/'+id,body);
  assert.equal((await camera({...plain,x:5,was:plain})).status,204);
  assert.equal((await camera({...plain,y:5,was:plain})).body.changed,true);
  assert.equal((await camera({...plain,x:5,y:5,was:{...plain,x:5}})).status,204);
  assert.match((await send('PUT','/calibration/99999',plain)).body.error,/player no longer exists/);
});
test('two directors do not undo each other',async()=>{
  const teams = ['Three','Four'].map(n => db.prepare('INSERT INTO teams (name,short_name) VALUES (?,?)').run(n,n).lastInsertRowid);
  const {id} = (await send('POST','/matches',{team1_id:teams[0],team2_id:teams[1]})).body, path = '/director/'+id;
  await send('PATCH',path,{hide:{radar:true}});
  assert.deepEqual((await send('PATCH',path,{hide:{feed:true}})).body.hidden,['radar','feed']);
  assert.deepEqual((await send('PATCH',path,{hide:{radar:false}})).body.hidden,['feed']);
  for (const hide of [{bad:true},{radar:1},{},null]) assert.equal((await send('PATCH',path,{hide})).status,400);
  const rule = {enabled:true,duration:8,cooldown:0,priority:50,transition:'cut'}, station = (await send('POST','/stations',{name:'S'})).body;
  for (const place of [path,'/stations/'+station.id]) {
    const save = body => send('PATCH',place,{rules:{scoreboard:body}});
    assert.equal((await save({...rule,was:null})).status,200);
    assert.equal((await save({...rule,duration:9,was:null})).status,409);
    const next = await save({...rule,duration:9,was:rule});
    assert.deepEqual([next.status,next.body.rules.scoreboard],[200,{...rule,duration:9}]);
    assert.equal((await save(rule)).status,200);
  }
  assert.equal((await send('PATCH',path,{card:{kills:9}})).body.card.rounds,3);
  assert.deepEqual((({kills,rounds})=>[kills,rounds])((await send('PATCH',path,{card:{rounds:5}})).body.card),[9,5]);
});
test('a map result does not replace one that came meanwhile',async()=>{
  const teams = ['Five','Six'].map(n => db.prepare('INSERT INTO teams (name,short_name) VALUES (?,?)').run(n,n).lastInsertRowid);
  const map_id = map('de_mirage'), other = map('de_ancient');
  const {id} = (await send('POST','/matches',{team1_id:teams[0],team2_id:teams[1],format:'BO3'})).body;
  const step = (veto_number,map_id) => ({veto_number,veto_type:'pick',map_id});
  assert.equal((await send('PUT','/matches/'+id+'/maps/veto',{vetoes:[step(1,map_id),step(2,map_id)]})).status,400);
  assert.equal((await send('PUT','/matches/'+id+'/maps/veto',{vetoes:[step(1,map_id),step(2,other)]})).status,200);
  const [row] = await get('/matches/'+id+'/maps');
  const save = (score1,result,live=false,shown=map_id) => send('PUT','/matches/'+id+'/maps/'+row.id+'/result',{winner:1,score1,score2:3,was:{map_id:shown,result,live}});
  assert.equal((await save(9,null,false,other)).status,409);
  assert.equal((await save(9,null)).status,200);
  assert.equal((await save(10,null)).status,409);
  // The result belongs to a team, so the teams stay while it is there.
  const swap = () => send('PUT','/matches/'+id,{team1_id:teams[1],team2_id:teams[0],format:'BO3'});
  assert.equal((await swap()).status,409);
  assert.equal((await save(10,{winner:1,score1:9,score2:3})).status,200);
  await send('PUT','/matches/'+id+'/maps/'+row.id+'/result',{winner:null});
  assert.equal((await swap()).status,200);
  db.prepare("UPDATE match_maps SET status='live' WHERE id=?").run(row.id);
  assert.equal((await save(9,null)).status,409);
  assert.equal((await save(9,null,true)).status,200);
  db.prepare("UPDATE matches SET status='live' WHERE id=?").run(id);
  assert.equal((await send('DELETE','/matches/'+id+'?status=upcoming')).status,409);
  assert.equal((await send('DELETE','/matches/'+id+'?status=live')).status,204);
});
test('events and rulesets ask before they change a live match, and completed ones keep their rules',async()=>{
  // Tests above delete the shared teams.
  [one,two] = ['Seven','Eight'].map(n => db.prepare('INSERT INTO teams (name,short_name) VALUES (?,?)').run(n,n).lastInsertRowid);
  const rules = async (name,max_regulation_rounds=24) => (await send('POST','/rulesets',{name,max_regulation_rounds,overtime_rounds_per_side:3})).body;
  const r = await rules('Rules A'), event = (await send('POST','/tournaments',{name:'Cup A',ruleset_id:r.id})).body;
  assert.equal((await send('POST','/tournaments',{name:'cup a',ruleset_id:r.id})).status,409);
  assert.match((await send('POST','/tournaments',{name:'Cup B',ruleset_id:r.id,hud_id:9999})).body.error,/HUD no longer exists/);
  assert.match((await send('POST','/tournaments',{name:'Cup B',ruleset_id:9999})).body.error,/ruleset no longer exists/);
  const make = async status => {
    const {id} = (await send('POST','/matches',{team1_id:one,team2_id:two,tournament_id:event.id,format:'BO1'})).body;
    db.prepare('UPDATE matches SET status=? WHERE id=?').run(status,id);
    return id;
  };
  const done = await make('completed'), live = await make('live'), rounds = async id => (await get('/matches/'+id)).max_regulation_rounds;
  const put = body => send('PUT','/rulesets/'+r.id,{name:'Rules A',max_regulation_rounds:30,overtime_rounds_per_side:3,...body});
  const asked = await put();
  assert.equal(asked.status,409);
  assert.equal(asked.body.live,true);
  assert.equal((await put({name:'Rules A2',max_regulation_rounds:24})).status,200);
  assert.equal((await put({live:true})).status,200);
  assert.deepEqual([await rounds(done),await rounds(live)],[24,30]);
  // Another ruleset with the same rounds changes nothing on air.
  const same = await rules('Rules B',30), other = await rules('Rules C',16);
  const move = (ruleset_id,live) => send('PUT','/tournaments/'+event.id,{name:'Cup A',ruleset_id,hud_id:event.hud_id,live});
  assert.equal((await move(same.id)).status,200);
  assert.equal((await move(other.id)).status,409);
  assert.equal((await move(other.id,true)).status,200);
  assert.deepEqual([await rounds(done),await rounds(live)],[24,16]);
  // The match itself can get another event, with the same question.
  const swap = (id,tournament_id,live) => send('PUT','/matches/'+id,{team1_id:one,team2_id:two,format:'BO1',tournament_id,live});
  const asks = await swap(live,null);
  assert.equal(asks.body.live,true);
  assert.match(asks.body.error,/24 regulation rounds/);
  assert.equal((await swap(live,9999)).status,400);
  assert.equal((await swap(live,null,true)).status,200);
  assert.equal((await swap(live,event.id,true)).status,200);
  // A match that starts again takes the rules of its event.
  db.prepare("UPDATE matches SET status='upcoming' WHERE id=?").run(done);
  assert.equal(await rounds(done),16);
  const drop = was => send('DELETE','/tournaments/'+event.id,{was});
  assert.match((await drop()).body.error,/vs/);
  db.prepare('DELETE FROM matches WHERE tournament_id=?').run(event.id);
  assert.equal((await drop({name:'Old name'})).status,409);
  assert.equal((await drop({name:'Cup A',sponsors:null})).status,204);
  assert.equal((await drop()).status,404);
});
test('a map keeps a usable code, and the same one while it is played',async()=>{
  const id = map('de_ancient'), row = (await get('/maps')).find(m=>m.id===id);
  const put = body => send('PUT','/maps/'+id,{...row,zones:undefined,...body});
  for (const body of [{display_name:' '},{name:'de x'},{scale:0}]) assert.equal((await put(body)).status,400);
  const m = await match([{veto_number:1,veto_type:'pick',map_id:id}]);
  db.prepare("UPDATE match_maps SET status='live' WHERE match_id=?").run(m);
  assert.equal((await put({name:'de_other'})).status,409);
  assert.equal((await put({display_name:'Ancient 2'})).status,200);
});
test('players and teams: live matches, deletes and imports do not surprise anybody',async()=>{
  const team = async name => (await send('POST','/teams',{name,short_name:name.slice(-3)})).body.id, player = async body => (await send('POST','/players',body)).body;
  const a = await team('Team Ten'), b = await team('Team Six');
  assert.equal((await send('POST','/teams',{name:' team ten ',short_name:'X'})).status,400);
  const steam = '76561198000000501', p = await player({steam_id:steam,nickname:'Ana',team_id:a});
  const {id} = (await send('POST','/matches',{team1_id:a,team2_id:b,format:'BO1'})).body;
  db.prepare("UPDATE matches SET status='live' WHERE id=?").run(id);
  const put = body => send('PUT','/players/'+p.id,{steam_id:steam,nickname:'Ana',team_id:a,is_coach:false,live:false,...body});
  assert.equal((await put({first_name:'Anna'})).status,200);
  for (const body of [{team_id:b},{steam_id:'76561198000000502'},{is_coach:true}]) {
    const asked = await put(body);
    assert.equal(asked.body.live,true);
    assert.match(asked.body.error,/Team Ten vs Team Six/);
  }
  assert.match((await put({team_id:99999})).body.error,/team no longer exists/);
  assert.equal((await put({team_id:b,live:true})).status,200);
  assert.equal((await send('DELETE','/players/'+p.id,{was:{nickname:'Ana',team_name:'Team Ten'}})).status,409);
  assert.equal((await send('DELETE','/players/'+p.id,{was:{nickname:'Ana',live:null}})).status,409);
  // The check of an import tells what changes and saves nothing.
  const bulk = (players,more) => send('POST','/players/bulk',{players,overwrite:true,...more});
  const rows = [{nickname:'Anita',steam_id:steam,team_id:a},{nickname:'Fresh'}];
  const plan = (await bulk(rows,{check:true})).body;
  assert.deepEqual(plan,{created:1,updated:1,changes:['Ana, in a live match: nickname Anita (was Ana), team Team Ten (was Team Six)']});
  assert.equal((await get('/players/'+p.id)).nickname,'Ana');
  await put({nickname:'Else',team_id:b,live:true});
  const refused = await bulk(rows,{plan});
  assert.equal(refused.status,409);
  assert.match(refused.body.plan.changes[0],/was Else/);
  assert.equal((await bulk(rows,{plan:refused.body.plan})).status,200);
  // Without a team the nickname finds the player, if there is only one.
  assert.deepEqual((await bulk([{nickname:'anita',country:'DK'}],{check:true})).body.changes.length,1);
  await player({steam_id:'76561198000000503',nickname:'Anita',team_id:b});
  assert.match((await bulk([{nickname:'Anita',country:'DK'}])).body.error,/2 players are called/);
  assert.match((await bulk([{nickname:'Anita',steam_id:steam},{nickname:'Anita',team_id:a}])).body.error,/twice/);
  const teams = await send('POST','/teams/bulk',{teams:[{name:'team ten',short_name:'T10'}],check:true});
  assert.deepEqual(teams.body.changes,['Team Ten: short name T10 (was Ten)']);
  assert.equal((await send('DELETE','/players/'+p.id)).status,204);
  assert.equal((await send('DELETE','/players/'+p.id)).status,404);
});
test('sponsors: a live match, the same name and deleted events are not overlooked',async()=>{
  const event = async name => (await send('POST','/tournaments',{name,ruleset_id:1,hud_id:1})).body.id, one = await event('Sp one'), two = await event('Sp two');
  const base = {name:'Brand',logo:'/images/uploads/b.png',seconds:10,group_name:'Partner',placement:'top',screens:['game','break'],tournaments:[one,two]};
  assert.equal((await send('POST','/sponsors',base)).status,204);
  assert.match((await send('POST','/sponsors',{...base,name:' brand '})).body.error,/already a sponsor/);
  assert.match((await send('POST','/sponsors',{...base,name:'X',tournaments:[9999]})).body.error,/event no longer exists/);
  assert.match((await send('POST','/sponsors',{...base,name:'X',logo:'https://user:pw@example.com/a.png'})).body.error,/logo cannot be used/);
  const find = async () => (await get('/sponsors')).find(s=>s.name==='Brand'), {id,live} = await find();
  assert.equal(live,null);
  const team = async name => (await send('POST','/teams',{name,short_name:name.slice(-3)})).body.id;
  const match = (await send('POST','/matches',{team1_id:await team('Sponsor A'),team2_id:await team('Sponsor B'),format:'BO1',tournament_id:one})).body.id;
  db.prepare("UPDATE matches SET status='live' WHERE id=?").run(match);
  assert.equal((await find()).live,'Sponsor A vs Sponsor B');
  const put = body => send('POST','/sponsors',{...base,id,live:false,...body});
  assert.equal((await put({seconds:12,tournaments:[one]})).status,204);
  assert.equal((await put({})).status,204);
  for (const [body,text] of [[{tournaments:[two]},/Without the event/],[{screens:['game']},/scenes you removed/],[{screens:[]},/Without a scene/]]) {
    const asked = await put(body);
    assert.equal(asked.body.live,true);
    assert.match(asked.body.error,text);
  }
  assert.equal((await send('DELETE','/sponsors/'+id,{was:{name:'Brand',live:null}})).status,409);
  assert.equal((await put({tournaments:[two],live:true})).status,204);
  assert.equal((await send('DELETE','/sponsors/'+id,{was:{name:'Brand',live:null}})).status,204);
  assert.equal((await send('DELETE','/sponsors/'+id)).status,404);
});
