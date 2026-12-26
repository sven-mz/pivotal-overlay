import test from 'node:test';
import assert from 'node:assert/strict';
import {setupChecks,stationChecks} from '../src/lib/readiness.ts';

const match={id:'m',status:'upcoming'},paths=path=>[{scene:'Game',path}];
const ready={setup:{cs2:true,config:{match:'m',station:null,here:true},network:{open:false,port:3000,reached:null}},match,console:2020,
  health:{held:false,age:100,outputs:1,fixed:false},pc:{cs2:{runs:true,port:true},obs:{ok:true,overlays:paths('/overlay/m')}}};
const look=change=>Object.fromEntries(setupChecks({...ready,...change}).map(c=>[c.key,c]));
const open=list=>list.filter(c=>c.ok===false).map(c=>c.key);

test('a PC that is ready has nothing to do',()=>{
  assert.deepEqual(open(setupChecks(ready)),[]);
  assert.deepEqual(Object.keys(look({})),['cs2','config','port','obs','overlay','data','network']);
});
test('each problem says what to do and gets its button',()=>{
  const {setup,pc}=ready,config=c=>look({setup:{...setup,config:c}}).config;
  assert.equal(config(null).fix,'install');
  assert.match(config({match:'m',station:null,here:false}).note,/another port or server/);
  assert.match(config({match:'x',station:null,here:true}).note,/another match/);
  assert.match(config({match:'x',station:'Station 2',here:true}).note,/Belongs to Station 2\./);
  assert.equal(look({pc:{...pc,cs2:{runs:false,port:false}}}).port.fix,'start');
  assert.match(look({pc:{...pc,cs2:{runs:true,port:false}}}).port.note,/without console port 2020/);
  assert.equal(look({pc:{...pc,obs:{ok:false,text:'Start OBS.',overlays:[]}}}).obs.note,'Start OBS.');
  const closed={...ready.health,outputs:0},other=look({health:closed,pc:{...pc,obs:{ok:true,overlays:paths('/overlay/x')}}});
  assert.deepEqual([other.overlay.ok,other.overlay.fix],[false,'add']);
  assert.equal(look({health:closed}).overlay.note,'In the OBS scene Game');
  assert.equal(look({health:closed,pc:{...pc,obs:{ok:true,overlays:paths('/overlay/live')}}}).overlay.ok,true);
  // The link of a station only shows the match that this station has.
  assert.equal(look({health:closed,pc:{...pc,obs:{ok:true,overlays:paths('/overlay/station/1')}}}).overlay.ok,false);
  assert.equal(look({health:closed,pc:{...pc,obs:{ok:true,overlays:paths('/overlay/station/1')}},station:{id:1,app:null}}).overlay.ok,true);
});
test('a browser leaves out what only the app can see',()=>{
  assert.deepEqual(Object.keys(look({pc:undefined})),['cs2','config','overlay','data','network']);
});
test('CS2 on another PC without the app is fine once its data arrives',()=>{
  const setup={...ready.setup,cs2:false,config:null};
  assert.equal(look({setup}).cs2.ok,undefined);
  assert.equal(look({setup,health:{...ready.health,age:null}}).cs2.ok,false);
});
test('the way from other PCs is only sure once one came through',()=>{
  const net=(network,reachable)=>look({setup:{...ready.setup,network:{open:true,port:3000,reached:null,...network}},pc:{...ready.pc,reachable}}).network.ok;
  assert.deepEqual([net({reached:5},false),net({},false),net({},true),net({},undefined)],[true,false,true,undefined]);
});
test('a match on a paired station is checked there',()=>{
  const app={online:true,cs2:true,obs:false,restart:false,problem:''},station={id:1,name:'Station 1',match_id:'m',age:100,app};
  assert.deepEqual(Object.keys(look({station})),['network']);
  assert.deepEqual(open(stationChecks(station,match,ready.health)),['obs']);
  assert.deepEqual(open(stationChecks({...station,app:{...app,obs:true,restart:true}},match,ready.health)),['app']);
  // The app is gone, so what it said last about CS2 and OBS is left out.
  assert.deepEqual(stationChecks({...station,app:{...app,online:false}},match,ready.health).map(c=>c.key),['app','overlay','data']);
  assert.deepEqual(open(stationChecks({...station,match_id:null,app:{...app,obs:true}})),[]);
});
