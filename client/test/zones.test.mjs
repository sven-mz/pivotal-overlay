import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {habit,placer,readZones,shares,standardZones,zoneAt} from '../src/lib/zones.ts';

test('a place counts for the nearest point on its own floor',()=>{
  const zones=[{name:'Mid',x:0,y:0},{name:'Long',x:100,y:0},{name:'Ramp',x:10,y:0,lower:true}];
  assert.equal(zoneAt(zones,40,0),'Mid');
  assert.equal(zoneAt(zones,60,0),'Long');
  assert.equal(zoneAt(zones,90,0,true),'Ramp');
  assert.equal(zoneAt([],0,0),undefined);
});
test('dust2 knows its callouts in the units of the game',()=>{
  const zones=standardZones('de_dust2','/images/radars/de_dust2.svg'),at=(x,y)=>zoneAt(zones,(x+2476)/4.4,(3239-y)/4.4);
  assert.equal(at(-450,900),'Mid');
  assert.equal(at(1150,2480),'A site');
  assert.equal(at(-1500,2650),'B site');
  assert.equal(at(-700,-800),'T spawn');
  // Another picture has other pixels.
  assert.deepEqual(standardZones('de_dust2','/images/uploads/a.png'),[]);
});
test('standard zones lie on the map, for every map of the active pool',()=>{
  const schema=fs.readFileSync(new URL('../../server/src/database/schema.ts',import.meta.url),'utf8');
  const active=[...schema.matchAll(/name: '(de_\w+)', display_name: '[^']*', active: 1, hasLower: (\w+)/g)];
  assert.ok(active.length>=7);
  for(const [,map,floors] of active){
    const zones=standardZones(map,`/images/radars/${map}.svg`);
    assert.ok(zones.length,map);
    assert.equal(zones.some(z=>z.lower),floors==='true',map);
    assert.ok(zones.every(z=>z.name.length<=24&&z.x>0&&z.x<1024&&z.y>0&&z.y<1024),map);
  }
});
test('zones are counted with the most frequent first',()=>{
  assert.deepEqual(shares(['Mid','Long',undefined,'Mid']),[{name:'Mid',rounds:2},{name:'Long',rounds:1}]);
  assert.equal(readZones(null),null);
  assert.equal(readZones('{'),null);
});
test('a habit needs enough rounds and half of them in one zone',()=>{
  const list=(mid,long)=>[...Array(mid).fill('Mid'),...Array(long).fill('Long')];
  assert.deepEqual(habit(list(8,4)),{name:'Mid',rounds:8,of:12});
  assert.equal(habit(list(9,0)),undefined);
  assert.equal(habit([...list(5,4),'Pit','Pit']),undefined);
  // A place without a zone still counts as a round.
  assert.equal(habit([...list(5,0),...Array(6)]),undefined);
});
test('a map places positions on the right floor, and not at all without a radar',()=>{
  const nuke={name:'de_nuke',radar_url:'/images/radars/de_nuke.svg',radar_lower_url:'/images/radars/de_nuke_lower.svg',pos_x:-3453,pos_y:2887,scale:7,threshold:-480};
  const at=z=>placer(nuke)([-3453+587*7,2887-560*7,z]);
  assert.equal(at(-700).zone,'B site');
  assert.equal(at(-400).below,false);
  assert.notEqual(at(-400).zone,'B site');
  assert.equal(placer({...nuke,radar_url:null}),undefined);
});
