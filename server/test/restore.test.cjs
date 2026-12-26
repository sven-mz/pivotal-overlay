const {test,after} = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');
const Database = require('better-sqlite3');

const root = fs.mkdtempSync(path.join(os.tmpdir(),'restore-')), RESTART = 75;
after(()=>fs.rmSync(root,{recursive:true,force:true}));
let count = 0;
/** A server with a data folder of its own, which starts again when it asks for it. */
async function serve(name,more={}) {
  const dir = path.join(root,name), port = 21000+(process.pid%2000)*10+count++, base = `http://127.0.0.1:${port}/api`, codes = [];
  let child, stopped = false, log = '';
  const env = {...process.env,DATA_DIR:dir,OVERLAY_DB:'',HUDS_DIR:'',RECORDINGS_DIR:'',SERVER_HOST:'127.0.0.1',SERVER_PORT:String(port),WS_PORT:'',CLIENT_PORT:'',ADMIN_KEY:'test',REQUIRE_ADMIN_KEY:'true',RESTARTS:'1',...more};
  const run = () => {
    child = spawn(process.execPath,[path.join(__dirname,'../dist/index.js')],{env,stdio:['ignore','pipe','pipe']});
    for (const out of [child.stdout,child.stderr]) out.on('data',d=>{log += d;});
    child.on('exit',code=>{codes.push(code);if (code===RESTART&&!stopped) run();});
  };
  const send = (method,at,body,headers={'Content-Type':'application/json'}) => fetch(base+at,{method,headers:{Authorization:'Bearer test',...headers},body:body===undefined||Buffer.isBuffer(body)?body:JSON.stringify(body)});
  const state = async()=>(await fetch(base+'/backups')).json();
  /** Waits for another start than the given one. */
  const up = async before => {
    for (let i = 0;i<200;i++) {const s = await state().catch(()=>undefined);if (s&&s.run!==before) return s;await new Promise(r=>setTimeout(r,50));}
    throw Error('The server does not answer: '+log);
  };
  const stop = async()=>{stopped = true;if (child.exitCode===null&&child.signalCode===null) {const gone = once(child,'exit');child.kill();await gone;}};
  run();await up();
  return {dir,send,state,up,stop,codes,run:()=>{stopped = false;run();return up();},
    teams:async()=>(await (await fetch(base+'/teams')).json()).map(t=>t.name).sort(),
    add:async name=>assert.equal((await send('POST','/teams',{name,short_name:'T'})).status<300,true),
    restore:async body=>{const {run} = await state(),res = await send('POST','/backups/restore',body);assert.equal(res.status,200,await res.clone().text());return up(run);},
    pack:async recordings=>{const {url} = await (await send('POST','/backups/export',{recordings})).json();const res = await fetch(new URL(url,base));assert.match(res.headers.get('content-disposition'),/pivotal-overlay-[\d-]+\.tar\.gz/);return Buffer.from(await res.arrayBuffer());}};
}
const left = dir => ['restore','restore.json','unfinished'].filter(f=>fs.existsSync(path.join(dir,f)));
const gz = {'Content-Type':'application/gzip'};

test('a backup is restored after the current state was saved, and that can be restored too',{timeout:60000},async()=>{
  const s = await serve('one');
  try {
    const before = await s.teams();
    await s.add('First');await s.stop();
    const {list} = await s.run();
    assert.equal(list[0].reason,'start');
    assert.ok(Math.abs(Date.now()-list[0].time)<60000&&list[0].size>10000);
    assert.equal(list[0].path,undefined);
    await s.add('Second');
    assert.equal((await fetch(new URL('/',(await s.send('GET','/backups')).url)+'api/backups/restore',{method:'POST'})).status,401);
    for (const file of ['../overlay.db','overlay.db',undefined]) assert.equal((await s.send('POST','/backups/restore',{file})).status,404);
    const after = await s.restore({file:list[0].file});
    assert.equal(after.error,undefined);
    assert.deepEqual(await s.teams(),[...before,'First'].sort());
    assert.deepEqual(left(s.dir),[]);
    const saved = after.list.find(b=>b.reason==='restore');
    // What was restored is there already, so the start makes no second copy.
    assert.equal(after.list.length,list.length+1);
    await s.restore({file:saved.file});
    assert.deepEqual(await s.teams(),[...before,'First','Second'].sort());
    // A live match is asked about first. Scripts have to say it too, because the show stops.
    const match = await (await s.send('POST','/matches',{team1_id:1,team2_id:2,format:'BO1'})).json();
    const auth = await (await s.send('POST','/gsi/token/'+match.id,{})).json();
    await s.send('POST','/gsi',{auth,map:{name:'de_mirage',phase:'live',round:0,team_ct:{score:0},team_t:{score:0}},round:{phase:'live'},allplayers:{}});
    const file = path.join(s.dir,'overlay.db'),db = new Database(file);db.prepare("UPDATE matches SET status='live' WHERE id=?").run(match.id);db.close();
    const asked = await s.send('POST','/backups/restore',{file:list[0].file,live:false}),answer = await asked.json();
    assert.deepEqual([asked.status,answer.live],[409,true]);
    assert.match(answer.error,/ is live\. /);
    await s.restore({file:list[0].file,live:true});
    // A damaged one is refused before anything changes.
    fs.writeFileSync(path.join(s.dir,'backups',saved.file),'nothing');
    const {run} = await s.state();
    assert.equal((await s.send('POST','/backups/restore',{file:saved.file})).status,400);
    assert.equal((await s.state()).run,run);
  } finally {await s.stop();}
});
test('an export moves everything to another PC and takes nothing away there',{timeout:60000},async()=>{
  const a = await serve('a'), b = await serve('b');
  try {
    const put = (s,name,text) => {const f = path.join(s.dir,name);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);};
    const read = (s,name) => fs.readFileSync(path.join(s.dir,name),'utf8');
    await a.add('Moved');
    put(a,'uploads/a.png','A');put(a,'huds/mine/index.html','new');put(a,'huds/mine/.git/x','x');put(a,'recordings/m-2025-01-02T03-04-05.jsonl.gz','R');put(a,'.env','SECRET=1');put(a,'uploads/evil.html','x');
    await b.add('Stays in the backup');
    put(b,'uploads/b.png','B');put(b,'huds/mine/index.html','old');put(b,'huds/other/index.html','other');
    const small = await a.pack(false), whole = await a.pack(true);
    assert.ok(!zlib.gunzipSync(whole).includes('SECRET=1')&&!zlib.gunzipSync(small).includes('recordings/'));
    assert.deepEqual(left(a.dir).flatMap(f=>fs.readdirSync(path.join(a.dir,f))),[]);
    assert.equal((await b.send('PUT','/backups/import',whole,{...gz,Authorization:'Bearer wrong'})).status,401);
    for (const bad of [Buffer.from('hello'),whole.subarray(0,whole.length-20),zlib.gzipSync(Buffer.alloc(2048)),zlib.gzipSync('x'.repeat(2048))]) {
      const res = await b.send('PUT','/backups/import',bad,gz);
      assert.equal(res.status,400,await res.text());
    }
    assert.deepEqual(fs.readdirSync(path.join(b.dir,'unfinished')),[]);
    const plan = await (await b.send('PUT','/backups/import',whole,gz)).json();
    assert.deepEqual([plan.images,plan.recordings,plan.huds],[1,1,['mine','starter']]);
    assert.ok(!(await b.teams()).includes('Moved'));
    const state = await b.restore({import:plan.id});
    assert.equal(state.error,undefined);
    assert.ok((await b.teams()).includes('Moved')&&!(await b.teams()).includes('Stays in the backup'));
    assert.deepEqual(['uploads/a.png','uploads/b.png','huds/mine/index.html','huds/other/index.html','recordings/m-2025-01-02T03-04-05.jsonl.gz'].map(f=>read(b,f)),['A','B','new','other','R']);
    // Only the HUD that differs was replaced, and its old version is kept.
    const [kept] = fs.readdirSync(path.join(b.dir,'backups')).filter(f=>f.startsWith('huds-'));
    assert.deepEqual(fs.readdirSync(path.join(b.dir,'backups',kept)),['mine']);
    assert.equal(read(b,`backups/${kept}/mine/index.html`),'old');
    assert.deepEqual(left(b.dir),[]);
    await b.restore({file:state.list.find(x=>x.reason==='restore').file});
    assert.ok((await b.teams()).includes('Stays in the backup'));
  } finally {await Promise.all([a.stop(),b.stop()]);}
});
test('whenever a restore breaks off, the next start has the old data',{timeout:60000},async()=>{
  const s = await serve('broken');
  try {
    await s.add('Old');await s.stop();
    const file = path.join(s.dir,'overlay.db'), ready = path.join(s.dir,'restore'), old = fs.readFileSync(file);
    const hud = path.join(s.dir,'huds/starter/index.html'), html = fs.readFileSync(hud,'utf8');
    const lay = write => {fs.mkdirSync(path.join(ready,'huds/starter'),{recursive:true});fs.writeFileSync(path.join(ready,'huds/starter/index.html'),'new');write(path.join(ready,'overlay.db'));};
    const same = async()=>{assert.ok((await s.teams()).includes('Old'));assert.equal(fs.readFileSync(hud,'utf8'),html);assert.deepEqual(left(s.dir),[]);};
    // The server cannot start with this database, so it goes back on its own.
    lay(f=>{const db = new Database(f);db.exec('CREATE VIEW teams AS SELECT 1 name');db.close();});
    s.codes.length = 0;
    assert.match((await s.run()).error,/could not start with the restored data/);
    assert.deepEqual(s.codes,[RESTART]);
    await same();
    assert.equal((await s.state()).list.some(b=>b.reason==='restore'),false);
    await s.stop();
    // The power goes after any of the moves. This does what the start does up to there.
    const kept = path.join(s.dir,'backups/huds-x/starter'), backup = path.join(s.dir,'backups/overlay-2025-01-01T00-00-00-000Z-restore.db');
    const steps = [[path.join(s.dir,'huds/starter'),kept],[path.join(ready,'huds/starter'),path.join(s.dir,'huds/starter')],[file,backup],[path.join(ready,'overlay.db'),file]];
    for (let done = 0;done<=steps.length;done++) {
      lay(f=>fs.writeFileSync(f,old));
      fs.writeFileSync(path.join(s.dir,'restore.json'),JSON.stringify({steps}));
      for (const [from,to] of steps.slice(0,done)) {fs.mkdirSync(path.dirname(to),{recursive:true});fs.renameSync(from,to);}
      if (done===steps.length) fs.writeFileSync(file+'-journal','of the new one');
      assert.ok((await s.run()).error,'after '+done);
      await same();
      assert.equal(fs.existsSync(backup),false);
      await s.stop();
    }
    // Everything was taken back already, and only the end was missing.
    lay(f=>fs.writeFileSync(f,'rest'));
    fs.writeFileSync(path.join(s.dir,'restore.json'),JSON.stringify({steps:[],undone:true}));
    await s.run();await same();
    await s.stop();
    // Without a database there is nothing to take.
    fs.mkdirSync(ready);
    assert.equal((await s.run()).error,undefined);await same();
  } finally {await s.stop();}
});
