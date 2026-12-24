import test from 'node:test';
import assert from 'node:assert/strict';
import {hudState} from '../src/huds/state.ts';
import {defaults,shownNow,withHud} from '../src/director/program.ts';

const player=(steamid,team,slot)=>({steamid,name:steamid,team,observer_slot:slot,state:{health:100},match_stats:{}});
const source=(over={})=>({assets:'http://x',scene:'game',transition:'cut',now:0,kills:[],focus:null,program:defaults,settings:{ct_color:'#00f',t_color:'#f80'},
  config:{event:{logo:'/images/uploads/a.png',title:'Final'}},players:[{id:1,nickname:'A',steam_id:'a',picture_url:'/images/uploads/p.png'}],
  match:{id:'m',format:'BO3',team1_id:1,team2_id:2,team1_name:'One',team2_name:'Two',team1_logo_url:'/images/uploads/1.png',match_date:'2026-12-20 18:00:00',hud_settings:'{}'},
  maps:[{map_name:'de_nuke',map_display_name:'Nuke',winner_team:1,status:'completed'},{map_name:'de_mirage',status:'live',winner_team:0},{map_name:''}],
  game:{team1Side:'T',map:{name:'de_mirage',phase:'live',round:3,team_ct:{score:1},team_t:{score:2}},allplayers:{b:player('b','T',0),a:player('a','T',1),c:player('c','CT',6)}},...over});

test('a template gets team 1 first, whatever side it plays',()=>{
  const {teams,maps,match}=hudState(source());
  assert.deepEqual(teams.map(t=>[t.name,t.side,t.color,t.score,t.mapsWon]),[['One','T','#f80',2,1],['Two','CT','#00f',1,0]]);
  // Key 0 is the tenth.
  assert.deepEqual(teams[0].players.map(p=>p.steamid),['a','b']);
  assert.equal(teams[0].players[0].profile.picture,'http://x/images/uploads/p.png');
  assert.deepEqual(maps.map(m=>[m.displayName,m.current]),[['Nuke',false],['de_mirage',true]]);
  assert.equal(match.startsAt,'2026-12-20T18:00:00.000Z');
});
test('a HUD hides its elements in addition to those of the match',()=>{
  const program=withHud({...defaults,hidden:['feed','logos']},{hud_hidden:'["logos","money"]'});
  assert.deepEqual(program.hidden,['feed','logos','money']);
  // Shown for a moment beats both the match and the HUD.
  const lit=shownNow({...defaults,shown:{feed:2000,money:2000,logos:500}},1000);
  assert.deepEqual(withHud({...defaults,hidden:['feed','logos']},{hud_hidden:'["logos","money"]'},lit).hidden,['logos']);
  assert.equal(withHud(defaults,{}),defaults);
  assert.deepEqual(hudState(source({program})).teams.map(t=>t.logo),['','']);
});
test('a template gets full image addresses and works before the first game data',()=>{
  const state=hudState(source({game:null}));
  assert.deepEqual(state.config.event,{logo:'http://x/images/uploads/a.png',title:'Final'});
  assert.equal(state.teams[0].logo,'http://x/images/uploads/1.png');
  // Links, for example to a CDN, reach the template as they are.
  const link='https://cdn.example.com/a.webp',linked=hudState(source({match:{...source().match,team1_logo_url:link},config:{event:{logo:link}}}));
  assert.deepEqual([linked.teams[0].logo,linked.config.event.logo],[link,link]);
  assert.deepEqual(state.teams.map(t=>[t.score,t.players.length,t.callout]),[[0,0,''],[0,0,'']]);
  // It is sent to another window, so it must be plain data.
  assert.deepEqual(structuredClone(state),state);
});
test('a logo color replaces the filter of every team logo',()=>{
  const filters=team_logo_color=>hudState(source({settings:{team_logo_color}})).teams.map(t=>t.logoFilter);
  assert.deepEqual(filters(''),['','']);
  assert.deepEqual(filters('#FFFFFF'),Array(2).fill('brightness(0) invert(1)'));
  assert.match(decodeURIComponent(filters('#ff0080')[0]),/values="0 0 0 0 1\.000 0 0 0 0 0\.000 0 0 0 0 0\.502 0 0 0 1 0"/);
});
