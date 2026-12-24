import {test} from 'node:test';
import assert from 'node:assert/strict';
import {merge,mergeLists,mergeThemes,mergeVeto,pick,saveOver} from '../src/lib/merge.ts';

const step=(veto_number,map='',type='')=>({veto_number,map_id:map,veto_type:type});
const changed={response:{data:{changed:true}}};
test('changes to different fields are joined, changes to the same field clash',()=>{
  const start={name:'A',team:'1',coach:false};
  assert.deepEqual(merge({...start,name:'B'},start,{...start,team:'2'}),{value:{name:'B',team:'2',coach:false},clash:false});
  assert.deepEqual(merge({...start,name:'B'},start,{...start,name:'C'}),{value:{...start,name:'B'},clash:true});
  assert.equal(merge({...start,name:'B'},start,{...start,name:'B'}).clash,false);
});
test('the veto is joined step by step',()=>{
  const start={format:'BO3',vetoes:[step(1),step(2),step(3)]},mine={...start,vetoes:[step(1),step(2,'5'),step(3)]};
  // CS2 filled the first step while the form was open.
  assert.deepEqual(mergeVeto(mine,start,{format:'BO1',vetoes:[step(1,'9'),step(2),step(3)]}),
    {value:{format:'BO1',vetoes:[step(1,'9'),step(2,'5'),step(3)]},clash:false});
  // Two halves of one step may not fit together, so somebody has to look.
  assert.deepEqual(mergeVeto(mine,start,{...start,vetoes:[step(1),step(2,'','ban'),step(3)]}),
    {value:{...start,vetoes:[step(1),step(2,'5','ban'),step(3)]},clash:true});
  assert.deepEqual(mergeVeto(mine,start,{...start,vetoes:[step(1)]}).value.vetoes,[step(1)]);
});
test('the same map from two people in two steps needs a look',()=>{
  const start={vetoes:[step(1),step(2)]};
  assert.equal(mergeVeto({vetoes:[step(1,'5'),step(2)]},start,{vetoes:[step(1),step(2,'5')]}).clash,true);
});
test('radar themes are joined color by color',()=>{
  const start={active:'A',palettes:{A:{Ground:'1',Cover:'1'},B:{Ground:'1',Cover:'1'}}};
  const mine={...start,palettes:{...start.palettes,A:{Ground:'2',Cover:'1'}}};
  assert.deepEqual(mergeThemes(mine,start,{active:'B',palettes:{...start.palettes,A:{Ground:'1',Cover:'3'}}}),
    {value:{active:'B',palettes:{A:{Ground:'2',Cover:'3'},B:{Ground:'1',Cover:'1'}}},clash:false});
  assert.equal(mergeThemes(mine,start,{...start,palettes:{...start.palettes,A:{Ground:'3',Cover:'1'}}}).clash,true);
});
test('saving again joins what somebody else saved and stops at a clash',async()=>{
  const start={a:'1',b:'1'},save=async(mine,now)=>{
    const sent=[];
    const result=await saveOver(mine,{form:start,raw:start},async(value,raw)=>{sent.push(value);if(raw!==now)throw changed;return 'ok';},async()=>({form:now,raw:now}),merge);
    return {result,sent};
  };
  const joined=await save({a:'2',b:'1'},{a:'1',b:'3'});
  assert.deepEqual([joined.result,joined.sent[1]],[{done:'ok'},{a:'2',b:'3'}]);
  const now={a:'3',b:'3'},clash=await save({a:'2',b:'1'},now);
  assert.deepEqual([clash.result,clash.sent.length],[{clash:{a:'2',b:'3'},from:{form:now,raw:now}},1]);
  await assert.rejects(saveOver(start,{form:start,raw:start},async()=>{throw Error('down');},async()=>assert.fail(),merge),/down/);
  assert.deepEqual(pick({a:1,b:2},['b','c']),{b:2});
});
test('events and scenes that two operators choose are joined',()=>{
  const row=(name,list)=>({name,list:JSON.stringify(list)}),start=row('A',[1,2]);
  assert.deepEqual(mergeLists(row('A',[1,2,3]),start,row('B',[1,2,4]),['list']),{value:row('B',[1,2,4,3]),clash:false});
  assert.deepEqual(mergeLists(row('C',[2]),start,row('A',[1]),['list']),{value:row('C',[]),clash:false});
  assert.equal(mergeLists(row('C',[1]),start,row('B',[1,2]),['list']).clash,true);
});
