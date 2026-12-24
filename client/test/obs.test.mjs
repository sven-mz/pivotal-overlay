import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {digest,obsLink,savedLogin,saveLogin} from '../src/director/obsLink.ts';

const sockets=[];
class Fake {
  constructor(url){this.url=url;this.sent=[];this.readyState=1;sockets.push(this);}
  send(text){this.sent.push(JSON.parse(text));}
  close(code){this.readyState=3;this.onclose?.({code});}
  say(op,d={}){this.onmessage({data:JSON.stringify({op,d})});}
}
const real=globalThis.WebSocket;
globalThis.WebSocket=Fake;
afterEach(()=>{sockets.length=0;});
process.on('exit',()=>{globalThis.WebSocket=real;});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function open(patient=false){
  const log=[];
  const link=obsLink({port:4455,password:'secret'},patient,{ready:()=>log.push('ready'),answer:d=>log.push(d.requestType),down:why=>log.push(why)},5);
  return {link,log};
}

test('the digest is SHA-256, also for long and non-ASCII text',()=>{
  for(const text of ['','abc','pässwörd','x'.repeat(55),'x'.repeat(56),'x'.repeat(64),'ü'.repeat(300)])
    assert.equal(digest(text),createHash('sha256').update(text).digest('base64'));
});
test('the login follows the protocol of OBS',()=>{
  const {link,log}=open();
  sockets[0].say(0,{authentication:{salt:'s',challenge:'c'}});
  assert.equal(sockets[0].sent[0].d.authentication,digest(digest('secrets')+'c'));
  sockets[0].say(2);link.request('GetSceneList');
  assert.equal(sockets[0].sent[1].d.requestType,'GetSceneList');
  assert.deepEqual(log,['ready']);
  link.close();
});
test('after a restart of OBS the connection comes back, until it is closed by hand',async()=>{
  const {link,log}=open();
  sockets[0].say(2);
  sockets[0].close(1001);await wait(20);
  // OBS is not up yet.
  sockets[1].close(1006);await wait(20);
  sockets[2].say(0);sockets[2].say(2);
  assert.deepEqual(log,['ready','waiting','waiting','ready']);
  link.close();await wait(20);
  assert.equal(sockets.length,3);
  assert.equal(log.length,4);
});
test('closing while waiting stops the attempts',async()=>{
  const {link}=open(true);
  sockets[0].close(1006);link.close();await wait(20);
  assert.equal(sockets.length,1);
});
test('a wrong password or a first try without OBS is not repeated',async()=>{
  const wrong=open(true);
  sockets[0].say(0);sockets[0].close(4009);
  const nobody=open();
  sockets[1].close(1006);await wait(20);
  assert.deepEqual([wrong.log,nobody.log,sockets.length],[['refused'],['failed'],2]);
});
test('a damaged saved login is ignored',()=>{
  const kept=new Map();
  globalThis.localStorage={getItem:k=>kept.get(k)??null,setItem:(k,v)=>kept.set(k,v),removeItem:k=>kept.delete(k)};
  assert.equal(savedLogin(),null);
  for(const bad of ['{','5','{"port":"4455"}']){kept.set('obs.connection',bad);assert.equal(savedLogin(),null);}
  saveLogin({port:4455,password:'',follow:'station/1'});
  assert.equal(savedLogin().follow,'station/1');
  saveLogin(null);assert.equal(savedLogin(),null);
  delete globalThis.localStorage;
});
