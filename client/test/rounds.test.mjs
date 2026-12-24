import test from 'node:test';
import assert from 'node:assert/strict';
import {bombTimes,buyType,ending,lossBonus,swaps,winsAt,wonBy} from '../src/huds/pivotal-one/rounds.ts';
import {sideColors} from '../src/huds/pivotal-one/mint.ts';
import {streak} from '../src/huds/pivotal-one/callouts.ts';
import {nextHits} from '../src/huds/pivotal-one/hits.ts';
import {upcoming,vetoPlan} from '../src/huds/pivotal-one/series.ts';

test('the veto plan follows the format',()=>{
  const short=(format,count=7)=>vetoPlan(format,count).map(k=>k[0]).join('');
  assert.equal(short('BO1'),'bbbbbbd');
  assert.equal(short('BO3'),'bbppbbd');
  assert.equal(short('BO5'),'bbppppd');
  assert.equal(short('BO2'),'bbppbbb');
  assert.equal(short('BO3',3),'ppd');
  assert.equal(short(undefined,0),'');
});

test('maps that may not be played say so',()=>{
  assert.equal(upcoming(0,'BO3',[0,0],true),'Up next');
  assert.equal(upcoming(2,'BO3',[1,0],false,true),'Decider');
  assert.equal(upcoming(1,'BO3',[2,0],false,true),upcoming(1,'BO3',[2,0],false));
  assert.equal(upcoming(1,'BO3',[0,0],false),'Upcoming');
  assert.equal(upcoming(2,'BO3',[1,0],false),'If needed');
  assert.equal(upcoming(2,'BO3',[1,1],false),'Upcoming');
  assert.equal(upcoming(2,'BO3',[2,0],true),'Not played');
});

test('bomb time before a defuse',()=>{
  assert.deepEqual(bombTimes(false,'28.4','28.4'),{left:28.4,defuse:undefined});
  assert.deepEqual(bombTimes(false,undefined,'28'),{left:28,defuse:undefined});
  assert.deepEqual(bombTimes(false,'',''),{left:undefined,defuse:undefined});
});

test('defuse time is found whichever field carries it',()=>{
  assert.deepEqual(bombTimes(true,'3.1','12.4',12.3),{left:12.3,defuse:3.1});
  assert.deepEqual(bombTimes(true,'12.4','3.1',12.3),{left:12.3,defuse:3.1});
  // A defuse that is too late lasts longer than the bomb.
  assert.deepEqual(bombTimes(true,'9','4',4.1),{left:4.1,defuse:9});
  assert.deepEqual(bombTimes(true,'3.1','12.4'),{left:12.4,defuse:3.1});
  assert.deepEqual(bombTimes(true,'3.1',undefined),{left:undefined,defuse:3.1});
});

test('two countdowns of the defuse say nothing about the bomb',()=>{
  // Values from a recording. The second pair was not updated at the same moment.
  assert.deepEqual(bombTimes(true,'5.0','5.0',10.8),{left:10.8,defuse:5});
  assert.deepEqual(bombTimes(true,'5.0','5.0'),{left:undefined,defuse:5});
  assert.equal(bombTimes(true,'1.4','1.3').left,undefined);
});

test('sides change at half time and once per overtime',()=>{
  assert.deepEqual([0,11,12,23,24,26,27,29,30,32,33].map(n=>swaps(n,24,3)),[0,0,1,1,1,1,2,2,2,2,3]);
});

test('economy labels',()=>{
  assert.equal(buyType(4000,0,24),'Pistol round');
  assert.equal(buyType(4000,12,24),'Pistol round');
  assert.deepEqual([4000,9000,15000,24000].map(n=>buyType(n,5,24)),['Eco','Light buy','Half buy','Full buy']);
  assert.equal(buyType(1000,5,24),'Full eco');
  assert.deepEqual([4000,9000,15000,24000].map(n=>buyType(n,5,24,{left:1500})),['Eco','Force buy','Force buy','Full buy']);
  assert.equal(buyType(9000,5,24,{left:12000}),'Light buy');
  assert.deepEqual([1,13,2].map(r=>buyType(15000,r,24,{bonus:true})),['Bonus round','Bonus round','Half buy']);
  assert.equal(buyType(15000,1,24,{bonus:false,left:800}),'Force buy');
  assert.deepEqual([0,2,9].map(lossBonus),[1400,2400,3400]);
});

test('the winning score rises by one overtime half per period',()=>{
  assert.deepEqual([0,1,2,3].map(period=>winsAt(period,24,3)),[13,16,19,22]);
  assert.deepEqual([0,1,2].map(period=>winsAt(period,16,2)),[9,11,13]);
});

test('a hit is a rise of the damage, and only for the player being watched',()=>{
  const at=(round_totaldmg,round_kills=0)=>({round_totaldmg,round_kills});
  let hits=nextHits(undefined,'a',at(80));
  assert.equal(hits.hit,undefined);
  hits=nextHits(hits,'a',at(107),'Rifle');
  assert.deepEqual(hits.hit,{n:1,damage:27,kill:false});
  assert.equal(nextHits(hits,'a',at(107),'Rifle'),hits);
  hits=nextHits(hits,'a',at(180,1),'Rifle');
  assert.deepEqual(hits.hit,{n:2,damage:73,kill:true});
  // Another player, and a new round.
  assert.equal(nextHits(hits,'b',at(300,2)).hit,undefined);
  assert.equal(nextHits(hits,'a',at(0)).hit,undefined);
  // A grenade in hand says nothing about the crosshair, but its damage is not added to the next hit.
  const thrown=nextHits(hits,'a',at(220,1),'Grenade');
  assert.deepEqual(thrown.hit,hits.hit);
  assert.equal(nextHits(thrown,'a',at(230,1),'Pistol').hit.damage,10);
});

test('the winner line comes after a round and at the end of a map',()=>{
  const game=(phase,round,ct=9,t=13)=>({map:{phase,team_ct:{score:ct},team_t:{score:t}},round});
  assert.equal(wonBy(game('live',{phase:'over',win_team:'CT'})),'CT');
  assert.equal(wonBy(game('live',{phase:'live'})),undefined);
  assert.equal(wonBy(game('live',{phase:'freezetime',win_team:'CT'})),undefined);
  assert.equal(wonBy(game('warmup',{phase:'over',win_team:'CT'})),undefined);
  // As recorded from CS2: the map is over, the round is in the next buy time already.
  assert.equal(wonBy(game('gameover',{phase:'freezetime',win_team:'T'})),'T');
  // A result set by hand counts, not the round that was played last.
  assert.equal(wonBy(game('gameover',{phase:'live'},13,4)),'CT');
  assert.equal(wonBy({}),undefined);
});

test('the round won line says what decided the round',()=>{
  const p=(team,health)=>({team,state:{health}}),over=(win_team,bomb)=>({round:{phase:'over',win_team,bomb}});
  assert.equal(ending(over('CT','defused'),[p('T',100)]),'Bomb defused');
  assert.equal(ending(over('T','exploded'),[p('CT',100)]),'Bomb exploded');
  assert.equal(ending(over('T'),[p('T',9),p('CT',0)]),'Elimination');
  assert.equal(ending(over('CT'),[p('CT',9),p('T',5)]),'Time expired');
  assert.equal(ending(over('CT'),[]),'');
});

test('side colors get dark enough for text on the light panel',()=>{
  const light=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
  for(const color of ['#ffac55','#6daeff','#ffffff','#f2f200','#123456']){
    const {'--side':side,'--deep':deep}=sideColors(color);
    assert.equal(side,color);
    assert.ok((light('#cdf0e4')+.05)/(light(deep)+.05)>=4.5,color+' '+deep);
  }
});

test('a streak stays with its team through the half-time break',()=>{
  const map=(phase,ct,t,wins)=>({phase,team_ct:{score:ct},team_t:{score:t},round_wins:Object.fromEntries(wins.map((w,i)=>[i+1,w+'_win_elimination']))});
  const first=[...Array(6).fill('ct'),...Array(3).fill('t'),...Array(3).fill('t')];
  // In the break the winners still stand on the T side, after it on the CT side.
  assert.equal(streak(map('intermission',6,6,first),'T',24,3),6);
  assert.equal(streak(map('intermission',6,6,first),'CT',24,3),0);
  assert.equal(streak(map('live',6,6,first),'CT',24,3),6);
  assert.equal(streak(map('live',7,6,[...first,'ct']),'CT',24,3),7);
  assert.equal(streak(map('live',6,7,[...first,'t']),'CT',24,3),0);
});
