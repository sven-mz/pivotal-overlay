import test from 'node:test';
import assert from 'node:assert/strict';
import {lastCompleted} from '../src/lib/dates.ts';

const now=Date.UTC(2026,0,2,12);
const match=(id,status,updated_at)=>({id,status,updated_at});

test('the match completed last is found, whatever the order of the list',()=>{
  const list=[match('a','completed','2026-01-02 09:00:00'),match('b','completed','2026-01-02 11:00:00'),match('c','upcoming','2026-01-02 11:30:00')];
  assert.equal(lastCompleted(list,now).id,'b');
});
test('a match from another day is not offered as the last one',()=>{
  assert.equal(lastCompleted([match('a','completed','2026-01-01 20:00:00'),match('b','completed')],now),undefined);
});
