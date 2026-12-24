import test from 'node:test';
import assert from 'node:assert/strict';
import {isOutage,retry} from '../src/lib/retry.ts';
import {getLogoFilter,getLogoUrl} from '../src/utils/overlay.ts';

const pause=ms=>new Promise(r=>setTimeout(r,ms));
const refused=status=>({response:{status}});

test('loading goes on until the server answers and reports the first failure once',async()=>{
  let calls=0,told=0,got;
  retry(async()=>{if(++calls<4)throw calls===1?new Error('Network Error'):refused(500);return 'data';},v=>{got=v;},()=>told++,5);
  await pause(150);
  assert.deepEqual([calls,told,got],[4,1,'data']);
});
test('a refused request is not repeated, and leaving the page stops everything',async()=>{
  assert.equal(isOutage(refused(404)),false);
  let calls=0;
  retry(async()=>{calls++;throw refused(404);},()=>{},undefined,5);
  await pause(40);
  assert.equal(calls,1);
  let late=0,told=0;
  const stop=retry(async()=>{late++;throw refused(503);},()=>{},()=>told++,5);
  stop();
  await pause(40);
  assert.deepEqual([late,told],[1,0]);
});
test('logos with black parts are readable on dark panels',()=>{
  assert.equal(getLogoUrl('/images/hltv/team-8474.svg'),'/images/hltv/team-8474-dark.svg');
  assert.equal(getLogoUrl('/images/uploads/a.svg'),'/images/uploads/a.svg');
  assert.equal(getLogoFilter('/images/hltv/team-8474.svg'),undefined);
});
