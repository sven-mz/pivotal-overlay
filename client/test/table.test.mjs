import test from 'node:test';
import assert from 'node:assert/strict';
import {matches,nextSort,sortRows} from '../src/lib/table.ts';

const self=v=>v;
test('every word has to be found, in any column',()=>{
  assert.ok(matches('alpha  CUP',['Alpha','Beta',null,'Winter Cup']));
  assert.ok(!matches('alpha summer',['Alpha','Winter Cup']));
  assert.ok(!matches('null',['Alpha',null,undefined]));
});
test('empty values stay last in both directions and zero is a value',()=>{
  assert.deepEqual(sortRows([null,2,0,10],self,true),[0,2,10,null]);
  assert.deepEqual(sortRows([null,2,0,10],self,false),[10,2,0,null]);
  assert.deepEqual(sortRows(['b','','C','a'],self,false),['C','b','a','']);
});
test('names ignore case, numbers in them count, equal rows keep their order',()=>{
  assert.deepEqual(sortRows(['team 10','Team 2'],self,true),['Team 2','team 10']);
  const rows=[{n:1,k:'x'},{n:2,k:'X'},{n:3,k:'x'}];
  assert.deepEqual(sortRows(rows,r=>r.k,false).map(r=>r.n),[1,2,3]);
});
test('a new column starts with A or the highest number, the same one turns around',()=>{
  assert.deepEqual(nextSort(undefined,'name',['a'],self),{by:'name',up:true});
  assert.deepEqual(nextSort({by:'name',up:true},'kills',[null,3],self),{by:'kills',up:false});
  assert.deepEqual(nextSort({by:'kills',up:false},'kills',[3],self),{by:'kills',up:true});
});
