const {test,after,before} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
Object.assign(process.env, {OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0',
  ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'false', CLIENT_ORIGINS:'http://localhost:5176'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
let base;
before(async () => {
  if (!server.listening) await once(server,'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
});
after(() => {
  wss.close();
  server.close();
  db.close();
});
test('loopback server needs no key but refuses other websites', async () => {
  assert.deepEqual(await (await fetch(base+'/access')).json(),{keyRequired:false});
  const unlock = headers => fetch(base+'/director/unlock',{method:'POST',headers}).then(r=>r.status);
  assert.equal(await unlock({}),204);
  assert.equal(await unlock({Origin:'http://localhost:5176'}),204);
  assert.equal(await unlock({Origin:'https://example.com'}),403);
  assert.equal(await unlock({Origin:'null'}),403);
});
