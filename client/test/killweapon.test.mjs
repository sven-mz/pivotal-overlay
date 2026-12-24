import test from 'node:test';
import assert from 'node:assert/strict';
import {creditKills,killWeapon,observe,throughSmoke} from '../src/hooks/killWeapon.ts';

const gun=(name,clip,state='active',type='Rifle')=>({name,type,state,ammo_clip:clip,paintkit:''});
const nade=(name,count=1)=>({name,type:'Grenade',state:'holstered',ammo_reserve:count,paintkit:''});
const player=(weapons,health=100)=>({state:{health,burning:0},weapons:Object.fromEntries(weapons.map((w,i)=>['weapon_'+i,w]))});
const plain={headshot:false,burning:false};

test('without any trace the weapon in hand counts',()=>{
  assert.equal(killWeapon(undefined,player([gun('weapon_ak47',30),nade('weapon_molotov')]),plain,0),'weapon_ak47');
  assert.equal(killWeapon(undefined,player([gun('weapon_knife_karambit',undefined,'active','Knife')]),plain,0),'weapon_knife_karambit');
});

test('a grenade in hand that was not thrown names nothing',()=>{
  assert.equal(killWeapon(undefined,player([gun('weapon_ak47',30,'holstered'),{...nade('weapon_flashbang'),state:'active'}]),plain,0),'');
});

test('a fresh shot names the gun that fired, even after switching',()=>{
  const trace=observe(undefined,player([gun('weapon_awp',5)]),player([gun('weapon_awp',4)]),1000);
  const switched=player([gun('weapon_awp',4,'holstered'),gun('weapon_deagle',7,'active','Pistol')]);
  assert.equal(killWeapon(trace,switched,plain,1500),'weapon_awp');
  assert.equal(killWeapon(trace,switched,plain,4000),'weapon_deagle');
});

test('a recent HE names the grenade while the rifle is back in hand',()=>{
  const trace=observe(undefined,player([gun('weapon_m4a1',30,'holstered'),{...nade('weapon_hegrenade'),state:'active'}]),player([gun('weapon_m4a1',30)]),1000);
  assert.equal(killWeapon(trace,player([gun('weapon_m4a1',30)]),plain,3000),'hegrenade');
  assert.equal(killWeapon(trace,player([gun('weapon_m4a1',30)]),plain,9000),'weapon_m4a1');
});

test('fire names the molotov, a headshot or shot names the gun',()=>{
  const thrown=observe(undefined,player([gun('weapon_ak47',30),nade('weapon_molotov')]),player([gun('weapon_ak47',30)]),0);
  const hand=player([gun('weapon_ak47',30)]);
  assert.equal(killWeapon(thrown,hand,{headshot:false,burning:true},8000),'inferno');
  assert.equal(killWeapon(thrown,hand,{headshot:true,burning:true},8000),'weapon_ak47');
  const shot=observe(thrown,hand,player([gun('weapon_ak47',27)]),7900);
  assert.equal(killWeapon(shot,player([gun('weapon_ak47',27)]),{headshot:false,burning:true},8000),'weapon_ak47');
});

test('grenades lost by dying are no throw',()=>{
  const trace=observe(undefined,player([nade('weapon_hegrenade')]),player([],0),1000);
  assert.deepEqual(trace.thrown,{});
});

test('one of two flashbangs or HEs gone still counts as a throw',()=>{
  const trace=observe(undefined,player([gun('weapon_ak47',30),nade('weapon_hegrenade',2)]),player([gun('weapon_ak47',30),nade('weapon_hegrenade',1)]),1000);
  assert.equal(trace.thrown.hegrenade,1000);
});

test('a bullet through smoke counts for both sides, a grenade does not',()=>{
  const at=smoked=>({state:{smoked}});
  assert.equal(throughSmoke('weapon_ak47',at(81),at(0)),true);
  assert.equal(throughSmoke('weapon_ak47',at(0),at(203)),true);
  assert.equal(throughSmoke('weapon_ak47',at(20),at(0)),false);
  assert.equal(throughSmoke('hegrenade',at(0),at(121)),false);
  assert.equal(throughSmoke('weapon_ak47',at(0),undefined),false);
});

test('kills at the same moment count when only one player can have made them',()=>{
  const k=(name,team,killsGained=1)=>({name,team,killsGained}),v=(name,team)=>({name,team});
  const names=(...a)=>creditKills(...a).map(p=>p.killer.name+'>'+p.victim.name);
  assert.deepEqual(names([k('a','T',2)],[v('x','CT'),v('y','CT')]),['a>x','a>y']);
  assert.deepEqual(names([k('a','T'),k('x','CT')],[v('x','CT'),v('a','T')]),['a>x','x>a']);
  assert.deepEqual(names([k('a','T'),k('b','T')],[v('x','CT'),v('y','CT')]),[]);
  assert.deepEqual(names([k('a','T')],[v('x','CT'),v('y','CT')]),[]);
  // Somebody else of the killer's side fell to their death.
  assert.deepEqual(names([k('a','T')],[v('x','CT'),v('b','T')]),['a>x']);
});
