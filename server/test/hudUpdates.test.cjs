const {test,afterEach} = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
Object.assign(process.env,{OVERLAY_DB:':memory:'});
const {outdatedHuds,seedHuds,updateHuds} = require('../dist/hudUpdates');
const shipped = path.join(__dirname,'../../huds');

const root = fs.mkdtempSync(path.join(os.tmpdir(),'hud-updates-')), at = (...names) => path.join(root,...names);
const places = {own:at('own'),huds:at('huds'),note:at('huds.json'),kept:()=>at('kept'),first:{}};
const put = (name,text) => {fs.mkdirSync(path.dirname(at(name)),{recursive:true});fs.writeFileSync(at(name),text);};
const text = name => fs.readFileSync(at(name),'utf8');
afterEach(()=>fs.rmSync(root,{recursive:true,force:true}));
function setUp() {
  put('own/starter/hud.js','one\ntwo');put('own/starter/hud.json','{}');put('own/README.md','guide');
  seedHuds(places);
  put('huds/mine/hud.js','mine');
}
const release = () => {put('own/starter/hud.js','newer');put('own/starter/extra.js','x');};

test('a newer template is offered and replaced, and own HUDs stay',()=>{
  setUp();
  assert.deepEqual(outdatedHuds(places),[]);
  release();
  // The start with the new version changes nothing on its own.
  seedHuds(places);
  assert.equal(text('huds/starter/hud.js'),'one\ntwo');
  assert.deepEqual(outdatedHuds(places),[{name:'starter',changed:false}]);
  updateHuds(places);
  assert.deepEqual([text('huds/starter/hud.js'),text('huds/starter/extra.js'),text('huds/mine/hud.js'),text('kept/starter/hud.js')],['newer','x','mine','one\ntwo']);
  assert.deepEqual(fs.readdirSync(places.huds).sort(),['README.md','mine','starter']);
  assert.deepEqual(outdatedHuds(places),[]);
  // The new one is known now, so the next version finds it unchanged.
  put('own/starter/hud.js','third');
  assert.deepEqual(outdatedHuds(places),[{name:'starter',changed:false}]);
});
test('changes of the user are seen, but line ends and hidden files are none',()=>{
  setUp();
  put('huds/starter/hud.js','one\r\ntwo');put('huds/starter/.vscode/settings.json','{}');
  release();
  assert.equal(outdatedHuds(places)[0].changed,false);
  put('huds/starter/own.css','x');
  assert.equal(outdatedHuds(places)[0].changed,true);
  put('own/README.md','new guide');
  assert.deepEqual(outdatedHuds(places),[{name:'README.md',changed:false},{name:'starter',changed:true}]);
});
test('without a newer version nothing is offered, also for a changed or deleted template',()=>{
  setUp();
  put('huds/starter/hud.js','changed');
  seedHuds(places);
  assert.deepEqual(outdatedHuds(places),[]);
  release();
  fs.rmSync(at('huds/starter'),{recursive:true});
  seedHuds(places);
  assert.deepEqual(outdatedHuds(places),[]);
});
test('a data folder from before the note is recognized',()=>{
  setUp();
  const old = {...places,first:JSON.parse(text('huds.json'))};
  fs.rmSync(places.note);
  release();
  assert.deepEqual(outdatedHuds(old),[{name:'starter',changed:false}]);
  put('huds/starter/hud.css','mine');
  assert.deepEqual(outdatedHuds(old),[{name:'starter',changed:true}]);
});
test('an update that fails leaves the old template',()=>{
  setUp();release();
  assert.throws(()=>updateHuds({...places,kept:()=>at('own/README.md/no')}));
  assert.equal(text('huds/starter/hud.js'),'one\ntwo');
  assert.deepEqual(fs.readdirSync(places.huds).sort(),['README.md','mine','starter']);
});
test('the server asks before it replaces a changed template',{timeout:30000},async()=>{
  const data = at('data'), port = 45000+process.pid%5000, base = `http://127.0.0.1:${port}/api/huds`;
  fs.cpSync(shipped,path.join(data,'huds'),{recursive:true});
  fs.writeFileSync(path.join(data,'huds.json'),JSON.stringify({starter:'older'}));
  fs.writeFileSync(path.join(data,'huds/starter/hud.css'),'mine');
  const child = spawn(process.execPath,[path.join(__dirname,'../dist/index.js')],{stdio:['ignore','pipe','inherit'],
    env:{...process.env,DATA_DIR:data,OVERLAY_DB:'',HUDS_DIR:'',SERVER_HOST:'127.0.0.1',SERVER_PORT:String(port),WS_PORT:'',CLIENT_PORT:'',ADMIN_KEY:'test',REQUIRE_ADMIN_KEY:'true'}});
  try {
    for await (const line of child.stdout) if (String(line).includes('Listening')) break;
    const outdated = async()=>(await (await fetch(base+'/problems')).json()).outdated, css = () => fs.readFileSync(path.join(data,'huds/starter/hud.css'),'utf8');
    const update = (body,key='test') => fetch(base+'/update',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.deepEqual(await outdated(),[{name:'starter',changed:true}]);
    assert.equal((await update({live:true},'wrong')).status,401);
    const asked = await update({});
    assert.deepEqual([asked.status,(await asked.json()).error.startsWith('You have changed huds/starter.')],[409,true]);
    assert.equal(css(),'mine');
    assert.equal((await update({live:true})).status,200);
    assert.notEqual(css(),'mine');
    assert.deepEqual(await outdated(),[]);
    const [kept] = fs.readdirSync(path.join(data,'backups')).filter(f=>f.startsWith('huds-'));
    assert.equal(fs.readFileSync(path.join(data,'backups',kept,'starter/hud.css'),'utf8'),'mine');
  } finally {const gone = once(child,'exit');child.kill();await gone;}
});
