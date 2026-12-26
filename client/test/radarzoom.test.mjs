import test from 'node:test';
import assert from 'node:assert/strict';
import {bombView,easeView,wholeRadar} from '../src/components/overlay/radarZoom.ts';
import {bombDown} from '../src/huds/pivotal-one/rounds.ts';

const size=350,margin=25;
/** Where a point lands on the canvas. */
const seen=(view,p)=>[(p.x-view.x)*size/view.span+size/2,(p.y-view.y)*size/view.span+size/2];

test('the radar centers on the bomb while everyone is close',()=>{
  assert.deepEqual(bombView({x:170,y:180},[{x:160,y:170},{x:190,y:200}],size,margin),{x:170,y:180,span:size/2});
  assert.deepEqual(bombView({x:170,y:180},[],size,margin),{x:170,y:180,span:size/2});
});
test('nobody alive leaves the picture',()=>{
  const bomb={x:100,y:110};
  for(const players of [[{x:210,y:120}],[{x:250,y:240},{x:90,y:60}],[{x:60,y:200},{x:180,y:190}]]){
    const view=bombView(bomb,players,size,margin);
    assert.ok(view.span<size);
    for(const p of [bomb,...players])for(const n of seen(view,p))assert.ok(n>=margin-1e-6&&n<=size-margin+1e-6,String(n));
  }
});
test('the view stays on the map and never gets wider than it',()=>{
  const corner=bombView({x:5,y:345},[],size,margin);
  assert.deepEqual(corner,{x:size/4,y:size*3/4,span:size/2});
  assert.deepEqual(bombView({x:10,y:10},[{x:340,y:340}],size,margin),wholeRadar(size));
});
test('the view eases to the next one',()=>{
  const from=wholeRadar(size),to=bombView({x:170,y:180},[],size,margin);
  assert.deepEqual(easeView(from,to,0),from);
  assert.deepEqual(easeView(from,to,1),to);
  assert.equal(easeView(from,to,.5).span,size*3/4);
});
test('the bomb is down from the plant to the end of the round',()=>{
  assert.equal(bombDown({round:{phase:'live',bomb:'planted'}}),true);
  assert.equal(bombDown({round:{phase:'live'},bomb:{state:'defusing'}}),true);
  assert.equal(bombDown({round:{phase:'live'},bomb:{state:'planting'}}),false);
  assert.equal(bombDown({round:{phase:'over',bomb:'planted'},bomb:{state:'planted'}}),false);
  assert.equal(bombDown({}),false);
});
