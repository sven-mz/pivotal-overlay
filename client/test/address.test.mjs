import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isAddress,isLocal,onHost} from '../src/lib/address.ts';

test('only an address that a link keeps is accepted',()=>{
  for(const good of ['192.168.1.20','server','Studio-PC','my_pc.local'])assert.ok(isAddress(good),good);
  for(const bad of ['','300.1.1.1','192.168.1','1','a..b','-','pc.','a b','pc:3000','http://pc'])assert.ok(!isAddress(bad),bad);
  assert.equal(onHost('192.168.1.20','http://localhost:3000/x'),'http://192.168.1.20:3000');
});
test('the server PC is known by its local names',()=>{
  assert.ok(isLocal('localhost')&&isLocal('127.0.0.1')&&isLocal('[::1]'));
  assert.ok(!isLocal('192.168.1.20')&&!isLocal('localhost.studio'));
});
