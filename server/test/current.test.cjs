const {test,after,before,beforeEach} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
Object.assign(process.env, {OVERLAY_DB:':memory:', HUDS_DIR:'none', SERVER_HOST:'127.0.0.1', SERVER_PORT:'0', WS_PORT:'0', ADMIN_KEY:'test', REQUIRE_ADMIN_KEY:'true'});
const {server,wss} = require('../dist/index');
const db = require('../dist/database/schema').default;
const {pickCurrent,FAREWELL,ABANDONED} = require('../dist/current');
before(async () => {
  if (!server.listening) await once(server,'listening');
  db.exec("INSERT INTO teams (name,short_name) VALUES ('A','A'),('B','B')");
});
beforeEach(() => db.exec('DELETE FROM matches'));
after(() => { wss.close(); server.close(); db.close(); });

const now = 1e12;
function add(id,status,date,ended) {
  db.prepare("INSERT INTO matches(id,team1_id,team2_id,format,status,match_date) VALUES (?,1,2,'BO1',?,?)").run(id,status,date);
  if (ended) db.prepare('INSERT INTO results VALUES (?,?)').run(id,JSON.stringify({received:ended}));
}
const pick = (previous,{seen={},held=[],programs={},at=now}={}) =>
  pickCurrent(previous,at,{seen:new Map(Object.entries(seen)),held:new Set(held),programs:new Map(Object.entries(programs))});

test('the fixed link follows the game data and does not alternate between two matches',()=>{
  assert.equal(pick(null),null);
  add('late','upcoming','2027-01-02 10:00:00');add('soon','upcoming','2027-01-01 10:00:00');add('open','upcoming',null);
  assert.equal(pick(null),'soon');
  // Warmup: the match is not live yet, but its data arrives.
  assert.equal(pick('soon',{seen:{late:now-500}}),'late');
  add('one','live','2027-01-01 08:00:00');add('two','live','2027-01-01 09:00:00');
  assert.equal(pick('one',{seen:{one:now-900,two:now-100}}),'one');
  // Data stops: the match stays, unless another one is being played.
  assert.equal(pick('one',{seen:{one:now-60000}}),'one');
  assert.equal(pick('one',{seen:{one:now-60000,two:now-100}}),'two');
  assert.equal(pick('one',{seen:{two:now-100},held:['one']}),'one');
});
test('a finished match stays for a while, then the next one is announced',()=>{
  const ended=now-FAREWELL+1000;
  add('done','completed','2027-01-01 08:00:00',ended);add('next','upcoming','2027-01-01 10:00:00');
  assert.equal(pick('done'),'done');
  assert.equal(pick(null),'done');
  assert.equal(pick('done',{at:now+1000}),'next');
  assert.equal(pick('done',{seen:{next:now-100}}),'next');
  // Goodbye scenes stay until they are released or run out.
  const at=now+60000;
  assert.equal(pick('done',{at,programs:{done:{scene:'end',seconds:0,takenAt:ended}}}),'done');
  assert.equal(pick('done',{at,programs:{done:{scene:'end',seconds:10,takenAt:ended}}}),'next');
  db.exec("DELETE FROM matches WHERE id='next'");
  assert.equal(pick('done',{at}),'done');
  // A deleted match is never returned.
  db.exec('DELETE FROM matches');
  assert.equal(pick('done'),null);
});
test('an abandoned live match makes room for the next one',()=>{
  const at=ms=>new Date(ms).toISOString().slice(0,19).replace('T',' ');
  add('left','live','2027-01-01 08:00:00');
  db.prepare("INSERT INTO match_maps(match_id,veto_number,status,updated_at) VALUES ('left',1,'live',?)").run(at(now-ABANDONED-1000));
  // Without another match it stays.
  assert.equal(pick(null),'left');
  add('next','upcoming','2027-01-01 10:00:00');
  assert.equal(pick(null),'next');
  assert.equal(pick('left'),'next');
  assert.equal(pick('left',{seen:{left:now-60000}}),'left');
  // Saving the match or its veto is not play.
  db.prepare("UPDATE matches SET updated_at=? WHERE id='left'").run(at(now-1000));
  db.prepare("INSERT INTO match_maps(match_id,veto_number,status,updated_at) VALUES ('left',2,'upcoming',?)").run(at(now-1000));
  assert.equal(pick(null),'next');
  assert.equal(pick('next'),'next');
  // After a restart of the server the stored score shows that it is still being played.
  db.prepare("UPDATE match_maps SET updated_at=? WHERE match_id='left' AND veto_number=1").run(at(now-60000));
  assert.equal(pick(null),'left');
});
test('the current match is readable without a key',async()=>{
  add('only','upcoming','2027-01-01 10:00:00');
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/current');
  assert.equal(res.headers.get('cache-control'),'no-store');
  assert.deepEqual(await res.json(),{id:'only'});
});
