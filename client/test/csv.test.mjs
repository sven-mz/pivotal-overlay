import test from 'node:test';
import assert from 'node:assert/strict';
import {decode,parseCsv,playerRows,teamRows,toCsv} from '../src/lib/csv.ts';
import {fillKeys,placeKey} from '../src/director/keys.ts';

const teams=[{id:1,name:'Alpha',short_name:'A'},{id:2,name:'Beta',short_name:'B'},{id:3,name:'Bravo',short_name:'B'}];
const steam='76561198012345678';
test('an export can be imported again without losing anything',()=>{
  const text=toCsv([['Nickname','Steam ID','Team','First name'],['=x;"y"',steam,'Alpha','Jörg'],['b','','','']]);
  assert.ok(text.includes('"=""'+steam+'"""'));
  const {rows,errors}=playerRows(parseCsv(text),teams);
  assert.deepEqual(errors,[]);
  assert.deepEqual(rows.map(r=>[r.nickname,r.steam_id,r.team_id,r.first_name]),[['=x;"y"',steam,1,'Jörg'],['b','',null,'']]);
});
test('commas, tabs, line breaks in cells and Windows encoding are understood',()=>{
  assert.deepEqual(parseCsv('a,b\r\n"1\n2",3\r\n\r\n'),[['a','b'],['1\n2','3']]);
  assert.deepEqual(parseCsv('a\tb\n1\t2'),[['a','b'],['1','2']]);
  assert.equal(decode(Uint8Array.from([74,246,114,103]).buffer),'Jörg');
});
test('bad entries are named and left out',()=>{
  const {rows,errors}=playerRows(parseCsv(['Nickname;Steam ID;Team;Coach','ok;'+steam+';beta;ja','twice;'+steam+';;','excel;7,65612E+16;;','who;;Nobody;','two;;B;',';;Alpha;'].join('\n')),teams);
  assert.deepEqual(rows.map(r=>[r.nickname,r.team_id,r.is_coach]),[['ok',2,true]]);
  assert.deepEqual(errors.map(e=>e.slice(0,7)),['Entry 2','Entry 3','Entry 4','Entry 5','Entry 6']);
  assert.match(errors[1],/shortened/);
  assert.equal(playerRows([['Foo'],['x']],teams).errors.length,1);
  assert.deepEqual(teamRows(parseCsv('Name,Short name,Region\nAlpha,A,EU\nBeta,,')).rows,[{name:'Alpha',short_name:'A'}]);
});
test('observer keys follow the teams and trade places',()=>{
  const allplayers=Object.fromEntries(Array.from({length:10},(_,i)=>['s'+i,{team:i<5?'CT':'T',observer_slot:(i+1)%10}]));
  assert.deepEqual(fillKeys({team1Side:'T',allplayers}),['s5','s6','s7','s8','s9','s0','s1','s2','s3','s4']);
  assert.deepEqual(placeKey(['a','b',''],0,'b'),['b','a','']);
  assert.deepEqual(placeKey(['a','b',''],0,''),['','b','']);
});
test('a name that is in the file twice is left out the second time',()=>{
  const list=playerRows(parseCsv('Nickname,Team\nAna,Alpha\nana,alpha\nAna,'),[{id:1,name:'Alpha',short_name:'A'}]);
  assert.deepEqual([list.rows.length,list.errors.length],[2,1]);
  const teams=teamRows(parseCsv('Name,Short name\nAlpha,A\nalpha,B'));
  assert.deepEqual([teams.rows.length,teams.errors.length],[1,1]);
});
