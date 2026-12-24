import test from 'node:test';
import assert from 'node:assert/strict';
import {board,clock,moment,roundHalves,seriesOf,topPlayer} from '../src/lib/board.ts';

const rules={reg:24,half:3};
const player=(team,health,kills,more={})=>({name:team+kills,team,state:{health,armor:0,equip_value:1000,money:500},match_stats:{kills,deaths:0,assists:0},...more});
const map=(more={})=>({name:'de_nuke',phase:'live',round:3,team_ct:{score:2},team_t:{score:1},...more});

test('team 1 comes first on either side and the dead count for nothing',()=>{
  const allplayers={a:player('CT',100,3),b:player('CT',0,9),c:player('T',50,1)};
  const [one,two]=board({map:map(),team1Side:'T',allplayers,stats:{c:{adr:80,kast:70,duels:[0,0]}}});
  assert.deepEqual([one.side,one.score,one.players[0].adr],['T',1,80]);
  assert.deepEqual([two.side,two.score,two.alive,two.equipment],['CT',2,1,1000]);
  assert.deepEqual(two.players.map(p=>p.id),['b','a']);
});
test('the gun is shown while a player holds a grenade, knife or bomb',()=>{
  const weapons={0:{name:'weapon_knife',type:'Knife',state:'holstered'},1:{name:'weapon_glock',type:'Pistol',state:'holstered'},2:{name:'weapon_ak47',type:'Rifle',state:'holstered'},3:{name:'weapon_c4',type:'C4',state:'active'}};
  const [,t]=board({map:map(),allplayers:{a:player('T',100,0,{weapons})}});
  assert.deepEqual([t.players[0].weapon,t.players[0].bomb],['weapon_ak47',true]);
  const zeus={0:{name:'weapon_taser',type:'Taser',state:'active'},1:{name:'weapon_axe',type:'Melee',state:'holstered'},2:{name:'weapon_usp_silencer',type:'Pistol',state:'holstered'}};
  assert.equal(board({map:map(),allplayers:{a:player('T',100,0,{weapons:zeus})}})[1].players[0].weapon,'weapon_usp_silencer');
});
test('rounds belong to the team that won them, across side changes and overtime',()=>{
  const round_wins={1:'ct_win_elimination',2:'t_win_bomb',13:'t_win_elimination',14:'ct_win_defuse',25:'t_win_elimination',28:'ct_win_time'};
  const halves=roundHalves(map({round:28,round_wins}),'CT',rules),all=halves.flat();
  assert.deepEqual(halves.map(h=>h.length),[12,12,3,3]);
  assert.deepEqual([1,2,13,14,25,28].map(n=>all[n-1].winner),[0,1,0,1,0,0]);
  assert.deepEqual([2,14,28,3].map(n=>all[n-1].ending),['bomb','defuse','time',undefined]);
  assert.equal(roundHalves(map({round:1,round_wins:{1:'t_win_bomb_elimination'}}),'CT',rules)[0][0].ending,'elimination');
  assert.equal(roundHalves(map({round:1,round_wins}),'T',rules)[0][0].winner,1);
  assert.equal(roundHalves(map({phase:'gameover',round:24,team_ct:{score:13},team_t:{score:11}}),'CT',rules).length,2);
});
test('the status line names the team and counts down',()=>{
  const now=(more,m)=>moment({map:map(m),team1Side:'T',...more},['One','Two'],rules);
  assert.deepEqual(now({phase_countdowns:{phase:'timeout_ct',phase_ends_in:'30'}}),{text:'Timeout, Two',left:30});
  assert.equal(now({round:{phase:'over',win_team:'T'}}).text,'One won the round');
  assert.deepEqual(now({round:{phase:'live',bomb:'planted'},bomb:{state:'defusing',countdown:'3.1'},phase_countdowns:{phase:'defuse',phase_ends_in:'12.4'}}),{text:'Defusing the bomb',left:12.4,bomb:true});
  // A late defuse: without the time from before it, the two countdowns cannot be told apart.
  const late={map:map(),round:{phase:'live',bomb:'planted'},bomb:{state:'defusing',countdown:'10'},phase_countdowns:{phase:'defuse',phase_ends_in:'3'}};
  assert.equal(now(late).left,undefined);
  assert.equal(moment(late,['One','Two'],rules,3).left,3);
  assert.equal(now({},{phase:'gameover'}).text,'Final');
  assert.equal(now({},{phase:'intermission'}).text,'Halftime');
  assert.equal(now({phase_countdowns:{phase:'paused'}}).text,'Technical pause');
});
test('the best player is picked by damage, or by kills while damage is unknown',()=>{
  const allplayers={a:player('CT',100,9),b:player('T',100,4)};
  assert.equal(topPlayer(board({map:map(),allplayers})).id,'a');
  assert.equal(topPlayer(board({map:map(),allplayers,stats:{a:{adr:60},b:{adr:95}}})).id,'b');
  assert.equal(topPlayer(board({map:map(),allplayers:{a:player('CT',100,0)}})),undefined);
});
test('a series counts finished maps only',()=>{
  const row=(id,status,winner_team,a,b)=>({id,status,winner_team,team1_score:a,team2_score:b,map_name:'de_nuke',map_display_name:'Nuke'});
  const series=seriesOf([row(1,'upcoming',null,0,0),row(2,'completed',2,9,13),row(3,'live',null,4,5)]);
  assert.deepEqual(series,{wins:[0,1],maps:[{id:2,name:'Nuke',score:'9 : 13'}]});
  assert.deepEqual([clock(64.2),clock(9)],['1:05','0:09']);
});
