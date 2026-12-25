const test=require('node:test');
const assert=require('node:assert/strict');
const {matches,bank,reason}=require('./mixer-view');
const tracks=[
  {key:'a',name:'Local',group:'East',mode:'flute',kind:'channel'},
  {key:'b',name:'Local',group:'West',mode:'glass',kind:'room'},
  {key:'c',name:'Ann',group:'East',mode:'glass',kind:'dm'}
];
test('Mixer filters preserve timeline order and distinguish equal names',()=>{
  assert.deepEqual(matches(tracks,' local ','West'),[tracks[1]]);
  assert.deepEqual(matches(tracks,'GLASS',''),tracks.slice(1));
  assert.deepEqual(matches(tracks,'direct','East'),[tracks[2]]);
  assert.deepEqual(matches(tracks,'unknown',''),[]);
});
test('Mixer banks bound rendering and recover when tracks disappear',()=>{
  const many=Array.from({length:10001},(_,key)=>({key}));
  assert.deepEqual(bank(many,10000,8),{first:10000,items:[many[10000]]});
  assert.equal(bank(many,16,8).items.length,8);
  assert.deepEqual(bank([],64,8),{first:0,items:[]});
  assert.deepEqual(bank(tracks,16,2),{first:2,items:[tracks[2]]});
});
test('Mixer status distinguishes muted chat from mixer mute and solo',()=>{
  const state={tracks:[{solo:true}]};
  assert.equal(reason({muted:true,solo:true},state),'Chat muted');
  assert.equal(reason({mute:true,solo:true},state),'Mixer muted');
  assert.equal(reason({hidden:true,solo:true},state),'Hidden');
  assert.equal(reason({solo:true},state),'');
  assert.equal(reason({},state),'Outside solo');
  assert.equal(reason({solo:true},{...state,stopped:true}),'Audio stopped');
});
