import test from 'node:test';
import assert from 'node:assert/strict';
import {highlights} from '../src/lib/highlights.ts';
import {heat} from '../src/huds/pivotal-one/heat.ts';
import {halfOf} from '../src/huds/pivotal-one/rounds.ts';

const player=(steam,team,frags=0,clutch=0)=>({steam,name:steam.toUpperCase(),team,frags,clutch});
const round=(n,winner,players,more={})=>({map:'de_mirage',n,winner,score:[n,0],players,...more});
const kill=(at,killer,victim,team)=>({at,killer,victim,team});

test('highlights name aces, clutches and three or more kills',()=>{
  const list=highlights([
    round(1,1,[player('a',1,5),player('x',2,2)]),
    round(2,1,[player('a',1,3,2),player('b',1,2)]),
    // A lost clutch and a duel are none.
    round(3,1,[player('x',2,1,3),player('a',1,1,1),player('b',1,4)]),
  ]);
  assert.deepEqual(list.map(h=>[h.n,h.name,h.what]),[[1,'A','Ace'],[2,'A','1v2 won, 3 kills'],[3,'B','4 kills']]);
  // Rounds from before the times were saved.
  assert.deepEqual([list[0].from,list[0].to,list[0].into],[undefined,undefined,undefined]);
});
test('a highlight runs from its first kill to its last, a clutch from the last teammate to the end',()=>{
  const kills=[kill(20000,'a','v',1),kill(30000,'x','b',2),kill(35000,'a','w',1),kill(41000,'a','x',1)];
  const [clutch]=highlights([round(4,1,[player('a',1,3,2)],{began:5000,over:60000,kills})]);
  assert.deepEqual([clutch.from,clutch.to,clutch.into],[20000,60000,15]);
  const [three]=highlights([round(4,1,[player('a',1,3)],{began:5000,over:60000,kills})]);
  assert.deepEqual([three.from,three.to],[20000,41000]);
  // A clutch without a kill of its own, won with the bomb.
  const [quiet]=highlights([round(5,1,[player('a',1,0,2)],{began:5000,over:60000,kills:[kill(30000,'x','b',2)]})]);
  assert.deepEqual([quiet.what,quiet.from,quiet.to,quiet.into],['1v2 won',30000,60000,25]);
});
test('the half that was played last',()=>{
  const at=(played,reg=24,half=3)=>Object.values(halfOf(played,reg,half));
  assert.deepEqual(at(12),['1st half',1,12]);
  assert.deepEqual(at(13),['2nd half',13,24]);
  assert.deepEqual(at(24),['2nd half',13,24]);
  assert.deepEqual(at(25),['Overtime 1',25,27]);
  assert.deepEqual(at(28),['Overtime 1',28,30]);
  assert.deepEqual(at(31),['Overtime 2',31,33]);
});
test('the heat takes the color of the team that wins an area',()=>{
  const spot=(x,team)=>({x,y:512,team,first:false}),colors=['#6daeff','#ffac55'];
  const pixels=heat([spot(200,0),spot(800,1),spot(810,1),spot(805,1)],colors,64,42);
  const at=x=>[...pixels.slice((32*64+Math.floor(x/16))*4,(32*64+Math.floor(x/16))*4+4)];
  assert.deepEqual(at(200).slice(0,3),[109,174,255]);
  assert.deepEqual(at(805).slice(0,3),[255,172,85]);
  assert.ok(at(805)[3]>at(200)[3]);
  assert.equal(at(500)[3],0);
});
