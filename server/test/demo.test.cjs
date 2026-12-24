const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.OVERLAY_DB=':memory:';
const {default:db,initializeDatabase} = require('../dist/database/schema');
const {installProduction} = require('../dist/production');
const {addDemo,demoMatch} = require('../dist/demo');
initializeDatabase();installProduction();

test('example data is complete, agrees with itself and is added only once',()=>{
  db.exec("INSERT INTO teams(name,short_name,logo_url) VALUES ('northwind','X','/images/own.svg')");
  assert.equal(addDemo(),true);
  assert.equal(addDemo(),false);
  assert.equal(db.prepare("SELECT logo_url FROM teams WHERE name='Northwind' COLLATE NOCASE").pluck().get(),'/images/own.svg');
  const players=db.prepare("SELECT * FROM players WHERE steam_id LIKE 'demo-%'").all();
  assert.equal(players.length,10);
  const images=[...players.map(p=>p.picture_url),db.prepare("SELECT logo_url FROM teams WHERE name='Redshift'").pluck().get()].filter(Boolean);
  assert.equal(images.length,6);
  for(const url of images)assert.ok(fs.existsSync(path.join(__dirname,'..',url)),url);
  const maps=db.prepare("SELECT mm.*,c.name FROM match_maps mm JOIN cs2_maps c ON c.id=mm.map_id WHERE match_id=? AND winner_team IS NOT NULL ORDER BY map_number").all(demoMatch);
  assert.deepEqual(maps.map(m=>m.winner_team),[1,2,1]);
  let rounds;
  for(const m of maps){
    rounds=db.prepare('SELECT data FROM rounds WHERE match_id=? AND map=? ORDER BY n').pluck().all(demoMatch,m.name).map(r=>JSON.parse(r));
    assert.deepEqual(rounds.at(-1).score,[m.team1_score,m.team2_score]);
    assert.equal(rounds.length,m.team1_score+m.team2_score);
    for(const r of rounds){
      const sum=key=>r.players.reduce((n,p)=>n+p[key],0);
      assert.equal(sum('frags'),r.players.filter(p=>!p.alive).length);
      assert.equal(sum('kills'),sum('deaths'));
      assert.ok(r.players.some(p=>p.alive&&p.team===r.winner));
      assert.ok(r.players.every(p=>p.frags<=5&&p.hs<=p.frags));
    }
  }
  const last=JSON.parse(db.prepare('SELECT snapshot FROM results WHERE match_id=?').pluck().get(demoMatch));
  assert.deepEqual([last.map.name,last.team1Side==='CT'?last.map.team_ct.score:last.map.team_t.score,Object.keys(last.stats).length],['de_inferno',13,10]);
});
