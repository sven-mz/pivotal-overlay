import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clashes,open,same,withEdit} from '../src/lib/edits.ts';

test('an entry stays until it is saved and says when somebody else saved another one',()=>{
  let saved={duration:'15',on:true};
  const at=key=>saved[key];
  let edits=withEdit({},'duration',at('duration'),'3');
  edits=withEdit(edits,'duration',at('duration'),'33');
  assert.deepEqual(edits,{duration:{from:'15',to:'33'}});
  assert.equal(open(edits,at),edits);
  saved={duration:'15',on:false};
  assert.deepEqual(clashes(edits,at),[]);
  saved={duration:'8',on:false};
  assert.deepEqual(clashes(edits,at),['duration']);
  saved={duration:'33',on:false};
  assert.deepEqual(clashes(edits,at),[]);
  assert.deepEqual(open(edits,at),{});
});
test('text is compared as a number, but empty is no 0',()=>{
  assert.ok(same('08','8')&&same('cut','cut')&&same(false,false));
  assert.ok(!same('','0')&&!same('cut','fade')&&!same(true,false));
});
