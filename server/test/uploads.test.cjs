const {test,after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const Database = require('better-sqlite3');
const {dropUploads,isImage,moveUploads} = require('../dist/database/uploads');

const root = fs.mkdtempSync(path.join(os.tmpdir(),'uploads-'));
const from = path.join(root,'uploads'), middle = path.join(root,'data/uploads'), to = path.join(root,'images/uploads');
const db = new Database(':memory:');
after(()=>{db.close();fs.rmSync(root,{recursive:true,force:true});});

test('uploads from the old folders keep working',()=>{
  db.exec(`CREATE TABLE teams(logo_url TEXT);CREATE TABLE players(picture_url TEXT);CREATE TABLE sponsors(logo TEXT);
    CREATE TABLE cs2_maps(icon_url TEXT,radar_url TEXT,radar_lower_url TEXT);CREATE TABLE hud_templates(config TEXT,manifest TEXT NOT NULL DEFAULT '{}');
    INSERT INTO teams VALUES ('/uploads/a.png'),('/images/uploads/b.png'),(NULL);INSERT INTO players VALUES ('/uploads/p.png');
    INSERT INTO sponsors VALUES ('/uploads/s.svg');INSERT INTO cs2_maps VALUES ('/uploads/i.png','/images/maps/r.png',NULL);`);
  db.prepare('INSERT INTO hud_templates(config) VALUES (?)').run(JSON.stringify({a:{logo:'/uploads/t.png',text:'x'}}));
  for(const dir of [from,middle,to])fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(middle,'p.png'),'p');
  fs.writeFileSync(path.join(from,'a.png'),'a');fs.writeFileSync(path.join(from,'b.png'),'old');fs.writeFileSync(path.join(to,'b.png'),'new');
  // The second run changes nothing.
  for(let i=0;i<2;i++){
    moveUploads(db,[from,middle],to);
    assert.deepEqual(db.prepare('SELECT logo_url FROM teams').pluck().all(),['/images/uploads/a.png','/images/uploads/b.png',null]);
    assert.equal(db.prepare('SELECT picture_url FROM players').pluck().get(),'/images/uploads/p.png');
    assert.equal(db.prepare('SELECT logo FROM sponsors').pluck().get(),'/images/uploads/s.svg');
    assert.deepEqual(db.prepare('SELECT * FROM cs2_maps').get(),{icon_url:'/images/uploads/i.png',radar_url:'/images/maps/r.png',radar_lower_url:null});
    assert.deepEqual(JSON.parse(db.prepare('SELECT config FROM hud_templates').pluck().get()),{a:{logo:'/images/uploads/t.png',text:'x'}});
  }
  assert.equal(fs.readFileSync(path.join(to,'a.png'),'utf8'),'a');
  assert.equal(fs.readFileSync(path.join(to,'p.png'),'utf8'),'p');
  // A file that is already there is never overwritten.
  assert.equal(fs.readFileSync(path.join(to,'b.png'),'utf8'),'new');
});
test('only uploads that nothing uses any more are deleted',()=>{
  const there=name=>fs.existsSync(path.join(to,name));
  for(const name of ['old.png','t.png','default.png'])fs.writeFileSync(path.join(to,name),'x');
  fs.writeFileSync(path.join(root,'images/keep.png'),'x');
  db.prepare('UPDATE hud_templates SET manifest=?').run(JSON.stringify({panel:[{inputs:[{value:'/images/uploads/default.png'}]}]}));
  dropUploads(db,['/images/uploads/old.png','/images/uploads/a.png','/images/uploads/t.png','/images/uploads/default.png','/images/uploads/gone.png',
    '/images/uploads/../keep.png','/images/hltv/a.png','https://cdn.example.com/images/uploads/b.png',null,undefined,5],to);
  assert.equal(there('old.png'),false);
  for(const name of ['a.png','b.png','t.png','default.png','../keep.png'])assert.ok(there(name),name);
});
test('images are files on the server or https links',()=>{
  for(const ok of ['/images/uploads/a.png','/images/hltv/team-1.svg','https://cdn.example.com/a.webp?w=200&v=2'])assert.ok(isImage(ok),ok);
  for(const bad of ['',null,5,'a.png','//cdn.example.com/a.png','http://cdn.example.com/a.png','javascript:alert(1)','data:image/png;base64,AA',
    'https://','https://user:pass@example.com/a.png','https://example.com/a b.png','https://example.com/'+'a'.repeat(2000)])assert.equal(isImage(bad),false,String(bad));
});
