import test from 'node:test';
import assert from 'node:assert/strict';
import {flashReader} from '../src/hooks/flash.ts';

const game=(flashed,watched=false)=>({allplayers:{a:{state:{flashed}}},...(watched&&{player:{steamid:'a',state:{flashed}}})});
const run=(read,steps)=>steps.map(([now,v])=>read(game(v),now).allplayers.a.state.flashed);

test('0 and 1 become no flash and a full one',()=>{
  assert.deepEqual(run(flashReader(),[[0,0],[100,1],[200,1],[250,1],[900,1],[926,0]]),[0,0,0,255,255,0]);
});

test('a flash of a single update does not flicker',()=>{
  assert.deepEqual(run(flashReader(),[[0,1],[26,0],[200,1],[226,0]]),[0,0,0,0]);
});

test('graded values stay, down to the last 1',()=>{
  assert.deepEqual(run(flashReader(),[[0,0],[10,255],[500,90],[900,1],[1200,1],[1210,0]]),[0,255,90,1,1,0]);
});

test('the watched player is flashed like in the list',()=>{
  const read=flashReader();
  read(game(1,true),0);
  assert.equal(read(game(1,true),300).player.state.flashed,255);
});
