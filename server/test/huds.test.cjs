const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'pivotal-huds-'));
Object.assign(process.env, {OVERLAY_DB:':memory:', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true', HUDS_DIR:dir});
function write(slug,hud,panel,html='<p>HUD</p>') {
  fs.mkdirSync(path.join(dir,slug),{recursive:true});
  fs.writeFileSync(path.join(dir,slug,'hud.json'),typeof hud==='string'?hud:JSON.stringify(hud));
  if (panel) fs.writeFileSync(path.join(dir,slug,'panel.json'),JSON.stringify(panel));
  if (html) fs.writeFileSync(path.join(dir,slug,'index.html'),html);
}
const panel=[{name:'look',label:'Look',inputs:[{type:'color',name:'accent',label:'Accent',value:'#112233'},{type:'checkbox',name:'logos',label:'Logos'},
  {type:'select',name:'size',label:'Size',values:[{name:'small',label:'Small'},{name:'big',label:'Big'}]}]}];
write('mine',{name:'Mine',version:'2.0.0',scenes:['starting','nonsense'],radar:{left:10},settings:{ct_color:'#010203'}},panel);
write('broken','{');
write('no-page',{name:'X'},undefined,'');
write('pivotal-one',{name:'Fake'});

const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
let root;
before(async () => {
  if (!server.listening) await once(server,'listening');
  root = 'http://127.0.0.1:' + server.address().port;
  db.exec("INSERT INTO teams (name,short_name) VALUES ('A','A'),('B','B')");
});
after(() => {wss.close();server.close();db.close();fs.rmSync(dir,{recursive:true,force:true});});
const get = url => fetch(root+'/api'+url).then(r=>r.json());
const send = (method,url,body) => fetch(root+'/api'+url,{method,headers:{Authorization:'Bearer test','Content-Type':'application/json'},body:JSON.stringify(body)});

test('folders become HUDs next to the built-in one, and problems are explained', async () => {
  const huds=await get('/huds');
  assert.deepEqual(huds.map(h=>[h.component,h.template]),[['pivotal-one',false],['mine',true]]);
  assert.equal(huds[0].name,'Pivotal One');
  assert.deepEqual(huds[1].radar,{left:10,top:32,size:300});
  assert.equal(huds[1].killfeed,null);
  assert.deepEqual(huds[1].config,{look:{accent:'#112233',logos:false,size:'small'}});
  const {problems}=await get('/huds/problems');
  assert.deepEqual(problems.map(p=>p.folder).sort(),['broken','mine','no-page','pivotal-one']);
  assert.match(problems.find(p=>p.folder==='mine').error,/nonsense/);
});
test('template files are sandboxed and stay inside the folder', async () => {
  const page=await fetch(root+'/huds/mine/index.html');
  assert.equal(page.status,200);
  assert.equal(page.headers.get('content-security-policy'),'sandbox allow-scripts');
  assert.equal(page.headers.get('access-control-allow-origin'),'*');
  assert.equal((await fetch(root+'/huds/..%2f..%2fpackage.json')).ok,false);
  // A sandboxed page sends the origin "null" and may not read the API.
  assert.equal((await fetch(root+'/api/huds',{headers:{Origin:'null'}})).headers.get('access-control-allow-origin'),null);
});
test('settings are checked, saved and survive a change of the panel', async () => {
  const {id}=(await get('/huds'))[1];
  const good={look:{accent:'#ABCDEF',logos:true,size:'big'},other:{x:1}};
  assert.equal((await fetch(root+'/api/huds/'+id+'/config',{method:'PUT'})).status,401);
  for (const bad of [{},{look:{...good.look,accent:'red'}},{look:{...good.look,size:'huge'}}])
    assert.equal((await send('PUT','/huds/'+id+'/config',bad)).status,400);
  assert.deepEqual((await (await send('PUT','/huds/'+id+'/config',good)).json()).config,{look:good.look});
  write('mine',{name:'Mine',scenes:['starting']},[{...panel[0],inputs:[...panel[0].inputs,{type:'text',name:'title',label:'Title',value:'Hi'}]}]);
  assert.deepEqual((await get('/huds/'+id)).config,{look:{...good.look,title:'Hi'}});
});
test('a HUD has its own colors for CT and T, and the match carries them', async () => {
  const [one,mine]=await get('/huds'),colors=h=>{const {ct_color,t_color}=JSON.parse(h.settings??h.hud_settings);return [ct_color,t_color];};
  const put=(id,ct_color,t_color)=>send('PUT','/huds/'+id+'/colors',{ct_color,t_color});
  const original=colors(one);
  for (const bad of [['red','#ffffff'],['#ffffff',undefined]]) assert.equal((await put(one.id,...bad)).status,400);
  assert.deepEqual(colors(await (await put(one.id,'#112233','#445566')).json()),['#112233','#445566']);
  const {id}=await (await send('POST','/matches',{team1_id:1,team2_id:2})).json();
  // A restart writes the built-in HUD again but keeps the choice.
  require('../dist/database/catalog').initializeCatalog(db);
  const match=await get('/matches/'+id);
  assert.deepEqual(colors(match),['#112233','#445566']);
  assert.equal(JSON.parse(match.hud_settings).primary_font,JSON.parse(one.settings).primary_font);
  assert.deepEqual(colors((await get('/huds'))[1]),colors(mine));
  assert.deepEqual(colors(await (await put(one.id,null,null)).json()),original);
});
test('a HUD shows its logos in one color, and null brings the originals back', async () => {
  const {id,settings}=(await get('/huds'))[0],put=(team_logo_color,sponsor_logo_color)=>send('PUT','/huds/'+id+'/logos',{team_logo_color,sponsor_logo_color});
  for (const bad of [['white',null],['#ffffff',undefined]]) assert.equal((await put(...bad)).status,400);
  const saved=JSON.parse((await (await put('#ffffff',null)).json()).settings);
  assert.deepEqual(saved,{...JSON.parse(settings),team_logo_color:'#ffffff'});
  const match=await (await send('POST','/matches',{team1_id:1,team2_id:2})).json();
  assert.equal(JSON.parse((await get('/matches/'+match.id)).hud_settings).team_logo_color,'#ffffff');
  assert.equal((await (await put(null,null)).json()).settings,settings);
});
test('a HUD hides elements for all its matches and keeps its colors', async () => {
  const one=(await get('/huds'))[0],put=hidden=>send('PUT','/huds/'+one.id+'/hidden',{hidden});
  assert.deepEqual(one.hidden,[]);
  for (const bad of [undefined,'money',['bad']]) assert.equal((await put(bad)).status,400);
  await send('PUT','/huds/'+one.id+'/colors',{ct_color:'#112233',t_color:'#445566'});
  const saved=await (await put(['money','logos','money'])).json();
  assert.deepEqual([saved.hidden,saved.ct_color],[['money','logos'],'#112233']);
  const {id}=await (await send('POST','/matches',{team1_id:1,team2_id:2})).json();
  assert.equal((await get('/matches/'+id)).hud_hidden,'["money","logos"]');
  await put([]);await send('PUT','/huds/'+one.id+'/colors',{ct_color:null,t_color:null});
});
test('an event chooses its HUD, other matches keep Pivotal One, and a missing folder falls back', async () => {
  const mine=(await get('/huds'))[1];
  const ruleset_id=db.prepare('SELECT id FROM rulesets LIMIT 1').pluck().get();
  const event=await (await send('POST','/tournaments',{name:'Own',hud_id:mine.id,ruleset_id})).json();
  assert.equal(event.hud_name,'Mine');
  const plain=await (await send('POST','/tournaments',{name:'Plain',ruleset_id})).json();
  assert.equal(plain.hud_name,'Pivotal One');
  const create=async tournament_id=>(await (await send('POST','/matches',{team1_id:1,team2_id:2,tournament_id})).json()).id;
  const own=await create(event.id),other=await create(plain.id),alone=await create();
  const component=async id=>(await get('/matches/'+id)).hud_component;
  assert.deepEqual([await component(own),await component(other),await component(alone)],['mine','pivotal-one','pivotal-one']);
  fs.renameSync(path.join(dir,'mine'),path.join(dir,'_mine'));
  assert.equal((await get('/huds')).find(h=>h.id===mine.id).available,0);
  assert.equal(await component(own),'pivotal-one');
  // A restart keeps the choice and the settings of a template.
  require('../dist/database/catalog').initializeCatalog(db);
  fs.renameSync(path.join(dir,'_mine'),path.join(dir,'mine'));
  assert.equal((await get('/huds/'+mine.id)).config.look.size,'big');
  assert.equal(await component(own),'mine');
});
test('HUD changes of others and live matches are not overlooked', async () => {
  const [one,mine]=await get('/huds'),put=async(path,body)=>{const r=await send('PUT','/huds/'+path,body);return {status:r.status,body:await r.json()};};
  const start={ct_color:null,t_color:null,...Object.fromEntries(Object.entries(JSON.parse(one.settings)).filter(([k])=>/^(ct|t)_color$/.test(k)))};
  assert.equal((await put(one.id+'/colors',{ct_color:'#111111',t_color:start.t_color,was:start})).status,200);
  assert.equal((await put(one.id+'/colors',{ct_color:'#222222',t_color:start.t_color,was:start})).body.changed,true);
  assert.equal((await put(one.id+'/logos',{team_logo_color:'#ffffff',sponsor_logo_color:null,was:{team_logo_color:null,sponsor_logo_color:null}})).status,200);
  assert.equal((await put(one.id+'/logos',{team_logo_color:'#000000',sponsor_logo_color:null,was:{team_logo_color:null,sponsor_logo_color:null}})).body.changed,true);
  await put(one.id+'/logos',{team_logo_color:null,sponsor_logo_color:null});await put(one.id+'/colors',{ct_color:null,t_color:null});
  const config=mine.config,other={...config,look:{...config.look,accent:'#abcabc'}};
  assert.equal((await put(mine.id+'/config',{...other,$was:config})).status,200);
  assert.equal((await put(mine.id+'/config',{...other,$was:config})).body.changed,true);
  const match=db.prepare("SELECT id,status,tournament_id FROM matches LIMIT 1").get();
  db.prepare("UPDATE matches SET status='live',tournament_id=NULL WHERE id=?").run(match.id);
  const name=(await get('/huds')).map(h=>h.live);
  assert.match(name[0],/ vs /);
  assert.equal(name[1],null);
  const asked=await put(one.id+'/hidden',{element:'radar',hide:true,live:false});
  assert.deepEqual([asked.status,asked.body.live],[409,true]);
  assert.equal((await put(one.id+'/hidden',{element:'radar',hide:true,live:true})).status,200);
  assert.equal((await put(one.id+'/hidden',{element:'radar',hide:false,live:false})).status,200);
  assert.equal((await put(mine.id+'/hidden',{element:'radar',hide:true,live:false})).status,200);
  db.prepare("UPDATE matches SET status=?,tournament_id=? WHERE id=?").run(match.status,match.tournament_id,match.id);
  assert.match((await put('9999/colors',{ct_color:null,t_color:null})).body.error,/no longer exists/);
});
