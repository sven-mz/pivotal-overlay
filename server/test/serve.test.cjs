const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {once} = require('node:events');
const WebSocket = require('ws');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'pivotal-data-'));
for (const name of ['OVERLAY_DB','HUDS_DIR','RECORDINGS_DIR','WS_PORT']) delete process.env[name];
Object.assign(process.env, {DATA_DIR:dir, SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
const paths = require('../dist/paths');
before(async () => { if (!server.listening) await once(server,'listening'); });
after(() => { for (const ws of wss.clients) ws.terminate(); wss.close(); server.close(); db.close(); fs.rmSync(dir,{recursive:true,force:true}); });

test('everything the user creates is in the data folder', () => {
  assert.equal(db.name, path.join(dir,'overlay.db'));
  assert.equal(paths.uploadsDir, path.join(dir,'uploads'));
  assert.equal(paths.recordingsDir, path.join(dir,'recordings'));
  assert.ok(fs.existsSync(path.join(dir,'huds/starter/hud.json')));
  assert.equal(db.prepare("SELECT count(*) FROM huds WHERE slug='starter'").pluck().get(), 1);
});
test('the live feed shares the port and refuses other websites', async () => {
  const id = db.prepare("INSERT INTO teams(name,short_name) VALUES ('A','A'),('B','B')").run() && 'feed';
  db.prepare('INSERT INTO matches(id,team1_id,team2_id) VALUES (?,1,2)').run(id);
  const port = server.address().port, stays = async (url,origin) => {
    const ws = new WebSocket('ws://127.0.0.1:'+port+url,{origin});
    // A refused page is let in first and closed at once.
    const open = await new Promise(done => {
      ws.on('error',()=>done(false)); ws.on('close',()=>done(false)); ws.on('open',()=>setTimeout(done,150,true));
    });
    ws.terminate(); return open;
  };
  assert.equal(await stays('/feed?matchId=feed','http://127.0.0.1:'+port), true);
  assert.equal(await stays('/feed?matchId=feed','https://example.com'), false);
  assert.equal(await stays('/other?matchId=feed'), false);
});
test('unknown data addresses do not answer with a page', async () => {
  const base = 'http://127.0.0.1:'+server.address().port;
  for (const url of ['/api/nothing','/images/nothing.png','/assets/old.js']) assert.equal((await fetch(base+url)).status, 404, url);
});
