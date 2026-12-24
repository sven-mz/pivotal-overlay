import test from 'node:test';
import assert from 'node:assert/strict';
import {countdown,lengthOf,matchesOf,placeOf,sortStreams,span} from '../src/lib/streams.ts';

const now=Date.UTC(2026,0,2,12);
const stream=(id,status,times={})=>({id,name:'S'+id,status,start_at:null,started_at:null,ended_at:null,matches:[],recorded:0,obs:null,...times});

test('streams are sorted into on air, planned and over',()=>{
  const {live,planned,over}=sortStreams([
    stream(1,'planned'),stream(2,'planned',{start_at:'2026-01-03 10:00:00'}),stream(3,'planned',{start_at:'2026-01-02 18:00:00'}),
    stream(4,'over',{ended_at:'2026-01-01 10:00:00'}),stream(5,'over',{ended_at:'2026-01-01 20:00:00'}),stream(6,'live',{started_at:'2026-01-02 11:00:00'})]);
  assert.deepEqual([live,planned,over].map(l=>l.map(s=>s.id)),[[6],[3,2,1],[5,4]]);
});
test('matches keep the order of the stream, and a deleted one is left out',()=>{
  assert.deepEqual(matchesOf({...stream(1,'live'),matches:['b','gone','a']},[{id:'a'},{id:'b'}]).map(m=>m.id),['b','a']);
});
test('a stream knows its place between two matches and after the last one',()=>{
  const m=(id,status)=>({id,status});
  const between=placeOf([m('a','completed'),m('b','completed'),m('c','upcoming')]);
  assert.deepEqual([between.live,between.last.id,between.next.id,between.done],[undefined,'b','c',false]);
  assert.equal(placeOf([m('a','completed')]).done,true);
  assert.equal(placeOf([]).done,false);
});
test('lengths and countdowns are told in words',()=>{
  assert.deepEqual([0,3600000,7500000,3*86400000].map(span),['0 min','1 h','2 h 5 min','3 days']);
  assert.equal(lengthOf(stream(1,'live',{started_at:'2026-01-02 11:15:00'}),now),'45 min');
  assert.equal(lengthOf(stream(1,'over',{ended_at:'2026-01-02 11:15:00'}),now),undefined);
  assert.deepEqual(countdown(stream(1,'planned',{start_at:'2026-01-02 14:05:00'}),now),{text:'Starts in 2 h 5 min',late:false});
  assert.deepEqual(countdown(stream(1,'planned',{start_at:'2026-01-02 11:50:00'}),now),{text:'10 min past its start',late:true});
});
