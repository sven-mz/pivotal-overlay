const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const Database = require('better-sqlite3');
const {backup,backupAtStart,backupError} = require('../dist/database/backup');

test('backups hold the data, keep the last 20 and survive a failure',async()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'pivotal-backup-')),dir=path.join(home,'backups');
  const db=new Database(path.join(home,'overlay.db'));
  const files=()=>fs.existsSync(dir)?fs.readdirSync(dir).sort():[];
  // A new database has nothing to save.
  backupAtStart(db);
  assert.deepEqual(files(),[]);
  db.exec('CREATE TABLE t(n); INSERT INTO t VALUES (1)');
  backupAtStart(db);
  assert.match(files()[0],/-start\.db$/);
  // Nothing changed, so a restart needs no other copy.
  backupAtStart(db);
  assert.equal(files().length,1);
  db.exec('INSERT INTO t VALUES (2)');
  await Promise.all([backup(db,'map'),backup(db,'recovery')]);
  assert.equal(files().length,3);
  const copy=new Database(path.join(dir,files().find(f=>f.endsWith('-map.db'))),{readonly:true});
  assert.deepEqual(copy.prepare('SELECT n FROM t').pluck().all(),[1,2]);
  copy.close();
  // Files of the user are left alone, and starts never push out the copies of a show.
  fs.writeFileSync(path.join(dir,'mine.db'),'');
  for(let i=0;i<12;i++){fs.writeFileSync(path.join(dir,`overlay-2020-01-01T00-00-${10+i}-000Z-start.db`),'');}
  await backup(db,'map');
  assert.equal(files().filter(f=>f.endsWith('-start.db')).length,8);
  assert.equal(files().filter(f=>f.endsWith('-map.db')).length,2);
  for(let i=0;i<20;i++)await backup(db,'map');
  assert.equal(files().filter(f=>f.startsWith('overlay-')).length,20);
  assert.ok(files().includes('mine.db'));
  assert.equal(backupError(),undefined);
  // A copy that cannot be written is reported and takes no old one away.
  const before=files().length;
  fs.renameSync(dir,dir+'2');fs.writeFileSync(dir,'');
  await backup(db,'map');
  assert.match(backupError(),/^The automatic backup failed/);
  fs.rmSync(dir);fs.renameSync(dir+'2',dir);
  assert.equal(files().length,before);
  await backup(db,'map');
  assert.equal(backupError(),undefined);
  db.close();fs.rmSync(home,{recursive:true});
  const memory=new Database(':memory:');
  backupAtStart(memory);await backup(memory,'map');
  assert.equal(backupError(),undefined);
  memory.close();
});
