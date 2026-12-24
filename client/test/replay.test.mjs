import test from 'node:test';
import assert from 'node:assert/strict';
import {endedBy,frameAt,momentAt,spotAt} from '../src/lib/replay.ts';

const player=(steam,side,died)=>({steam,name:steam,side,died,path:[[0,0,0,0,0],[died??60,60,0,0,0]]});
const round=(more={})=>({map:'de_mirage',n:3,ct:2,winner:1,score:[2,1],length:60,players:[player('a','CT',30),player('b','T')],grenades:[],bomb:[],
  kills:[{at:30,killer:'b',victim:'a',team:1}],...more});

test('players move evenly and turn the short way',()=>{
  const path=[[0,0,0,0,170],[2,100,0,0,-170],[10,100,0,0,-170]];
  assert.deepEqual(spotAt(path,1),[50,0,0,180]);
  assert.deepEqual(spotAt(path,5),[100,0,0,-170]);
  assert.deepEqual(spotAt(path,-1),[0,0,0,170]);
  assert.deepEqual(spotAt(path,99),[100,0,0,-170]);
});
test('a fallen player stays where they fell, and teams follow their side',()=>{
  const [a,b]=frameAt(round(),45).players;
  assert.deepEqual([a.team,a.dead,a.spot[0]],[2,true,60]);
  assert.deepEqual([b.team,b.dead,b.spot[0]],[1,false,45]);
});
test('grenades fly, then stand or go off',()=>{
  const r=round({grenades:[{type:'smoke',path:[[5,0,0,0],[7,20,0,0]],open:8,end:25},{type:'frag',path:[[5,0,0,0],[6,10,0,0]],end:6},{type:'inferno',path:[[10]],flames:[[1,2,3]],end:17}]});
  const at=t=>frameAt(r,t).grenades.map(g=>g.type+' '+g.state);
  assert.deepEqual(at(4),[]);
  assert.deepEqual(at(5.5),['smoke air','frag air']);
  assert.deepEqual(at(6.1),['smoke air','frag burst']);
  assert.deepEqual(at(12),['smoke smoke','inferno fire']);
  assert.deepEqual(at(30),[]);
});
test('the bomb lies on the map only when nobody carries it',()=>{
  const r=round({bomb:[{t:0,state:'carried',by:'b',spot:[0,0,0]},{t:20,state:'planted',spot:[5,5,0]}]});
  assert.equal(frameAt(r,10).bomb,undefined);
  assert.ok(frameAt(r,10).players[1].bomb);
  assert.deepEqual(frameAt(r,20).bomb.spot,[5,5,0]);
});
test('a replay on air skips the quiet start and ends in time',()=>{
  assert.equal(momentAt(round(),0,30),18);
  assert.equal(momentAt(round(),26,30),60);
  // A short round is not slowed down.
  assert.equal(momentAt(round({length:32}),2,30),19);
  assert.equal(momentAt(round({kills:[]}),30,30),60);
});
test('the end of a round has a name',()=>{
  assert.equal(endedBy(round({ending:'defused'})),'Bomb defused');
  assert.equal(endedBy(round()),'Elimination');
  assert.equal(endedBy(round({winner:2})),'Time ran out');
});
