const {test,after} = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {pack,unpack,Unreadable} = require('../dist/archive');
const root = fs.mkdtempSync(path.join(os.tmpdir(),'archive-'));
after(()=>fs.rmSync(root,{recursive:true,force:true}));
let n = 0;
const fresh = () => {const dir = path.join(root,String(++n));fs.mkdirSync(dir);return dir;};
const bytes = async entries => {const parts = [];for await (const p of pack(entries)) parts.push(p);return Buffer.concat(parts);};
/** In pieces that never fit the blocks. */
async function* pieces(data,size=777) {for (let i = 0;i<data.length;i += size) yield data.subarray(i,i+size);}
const long = 'huds/mine/'+'a'.repeat(120)+'/ünïcode 文.js';

test('files come back as they were, with long and foreign names',async()=>{
  const file = path.join(root,'big'),big = Buffer.alloc(100001,7);
  fs.writeFileSync(file,big);fs.utimesSync(file,1700000000,1700000000);
  const data = await bytes([{name:'a.txt',from:Buffer.from('a')},{name:'empty',from:Buffer.alloc(0)},{name:'huds/x/big',from:file},{name:long,from:Buffer.from('ü')},{name:'512',from:Buffer.alloc(512,1)}]);
  const dir = fresh();
  await unpack(pieces(data),dir,()=>true);
  assert.equal(fs.readFileSync(path.join(dir,'a.txt'),'utf8'),'a');
  assert.equal(fs.statSync(path.join(dir,'empty')).size,0);
  assert.deepEqual(fs.readFileSync(path.join(dir,'huds/x/big')),big);
  assert.equal(fs.statSync(path.join(dir,'huds/x/big')).mtimeMs,1700000000000);
  assert.equal(fs.readFileSync(path.join(dir,long),'utf8'),'ü');
  assert.equal(fs.statSync(path.join(dir,'512')).size,512);
  // Every other program can read it, and what it writes can be read here.
  fs.writeFileSync(path.join(root,'x.tar'),data);
  const out = fresh(),tar = (...args) => spawnSync('tar',args,{encoding:'utf8'});
  const read = tar('-xf',path.join(root,'x.tar'),'-C',out);
  assert.equal(read.status,0,read.stderr);
  assert.equal(fs.readFileSync(path.join(out,long),'utf8'),'ü');
  if (process.platform!=='win32') {
    assert.equal(tar('--format=pax','-cf',path.join(root,'y.tar'),'-C',out,'a.txt','huds').status,0);
    const back = fresh();
    await unpack(pieces(fs.readFileSync(path.join(root,'y.tar'))),back,()=>true);
    assert.equal(fs.readFileSync(path.join(back,long),'utf8'),'ü');
  }
});
test('nothing is written outside the folder, and broken files are refused',async()=>{
  for (const name of ['../up','/abs','a/../../up','a\\b','C:x','a//b','con.txt','a/.','x ','ä/../../up']) {
    const dir = fresh();
    await assert.rejects(unpack(pieces(await bytes([{name,from:Buffer.from('x')}])),dir,()=>true),Unreadable,name);
    assert.deepEqual(fs.readdirSync(dir),[],name);
  }
  const good = await bytes([{name:'a',from:Buffer.alloc(2000,1)}]);
  await assert.rejects(unpack(pieces(good),fresh(),()=>false),Unreadable);
  await assert.rejects(unpack(pieces(good.subarray(0,1500)),fresh(),()=>true),/not complete/);
  await assert.rejects(unpack(pieces(Buffer.alloc(3000,65)),fresh(),()=>true),/no export/);
  await assert.rejects(unpack(pieces(await bytes([{name:'a',from:Buffer.from('1')},{name:'a',from:Buffer.from('2')}])),fresh(),()=>true),{code:'EEXIST'});
});
