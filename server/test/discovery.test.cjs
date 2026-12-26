const {test} = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {answerSearches,broadcasts,searchMainPcs} = require('../dist/discovery');
const local = {to:['127.0.0.1'],wait:400};

test('a search finds main PCs once each and ignores everything else',async()=>{
  const socket = answerSearches(3000,0);
  await once(socket,'listening');
  const at = socket.address().port, name = os.hostname();
  // As on a PC with two networks.
  assert.deepEqual(await searchMainPcs({...local,at,to:['127.0.0.1','127.0.0.1']}),[{name,server:'127.0.0.1:3000'}]);
  socket.removeAllListeners('message');
  const answers = ['nonsense','{}','null','{"pivotal":"a","name":"x","port":99999}','{"pivotal":"b","name":"P\\u0000C\\n","port":3001}'];
  socket.on('message',(_m,from)=>{for (const text of answers) socket.send(text,from.port,from.address);});
  assert.deepEqual(await searchMainPcs({...local,at}),[{name:'PC',server:'127.0.0.1:3001'}]);
  socket.close();
  assert.deepEqual(await searchMainPcs({...local,at}),[]);
});
test('every network is asked at its own broadcast address',()=>{
  const v4 = (address,netmask,internal=false) => ({family:'IPv4',address,netmask,internal});
  assert.deepEqual(broadcasts({lo:[v4('127.0.0.1','255.0.0.0',true)],a:[v4('192.168.1.20','255.255.255.0'),{family:'IPv6',address:'fe80::1',netmask:'ffff::'}],b:[v4('10.1.2.3','255.255.252.0')]}),
    ['192.168.1.255','10.1.3.255']);
});
for (const [host,answers] of [['0.0.0.0',true],['127.0.0.1',false]]) test(`a server on ${host} ${answers?'answers, without a secret':'stays silent'}`,async()=>{
  const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(),'discovery-')), port = 20000+Math.floor(Math.random()*20000);
  const child = spawn(process.execPath,[path.join(__dirname,'../dist/index.js')],{env:{...process.env,DATA_DIR,OVERLAY_DB:'',SERVER_HOST:host,SERVER_PORT:String(port),WS_PORT:'',CLIENT_PORT:'',ADMIN_KEY:'very-secret'},stdio:['ignore','pipe','inherit']});
  try {
    for await (const line of child.stdout) if (String(line).includes('Listening')) break;
    // Other tests may run a server too.
    const found = (await searchMainPcs(local)).filter(pc=>pc.server.endsWith(':'+port));
    assert.deepEqual(found.map(pc=>Object.keys(pc).sort()),answers?[['name','server']]:[]);
  } finally {
    const gone = once(child,'exit');child.kill();await gone;
    fs.rmSync(DATA_DIR,{recursive:true,force:true});
  }
});
