const test=require('node:test');
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const {createState,exportPreset,importPreset}=require('./mixer-state');
const {createClock,normalizeGrid}=require('./mixer-clock');

// A MixerStore without the network. host holds what was saved.
function fakeStore(host=new Map(),waiting=false){
  const listeners=new Set();
  let announce;
  const store={host,loaded:!waiting,warning:'',set(key,value){
    if(value===null)host.delete(key);else host.set(key,JSON.parse(JSON.stringify(value)));
  },get:key=>host.get(key),keys:prefix=>[...host.keys()].filter(key=>key.startsWith(prefix)),
  async flush(){},async refresh(){},subscribe(fn){listeners.add(fn);},
  ready:waiting?new Promise(resolve=>{announce=resolve;}):Promise.resolve(),
  remote(changes){
    for(const [key,value] of Object.entries(changes))store.set(key,value);
    for(const fn of listeners)fn(Object.keys(changes));
  },
  async arrive(changes={}){store.loaded=true;announce();store.remote(changes);await store.ready;await null;}};
  return store;
}
function fixture(waiting=false){
  const data=new Map(),tracks=new Map(),store=fakeStore(data,waiting);
  const env={crypto:webcrypto,MixerStore:store,MixerClock:{...createClock(),normalizeGrid},
    BackingTrack:{changes:0,changed(){this.changes++;}},
    MixerRouter:{setBacking:v=>env.backing=v,setTrack:(key,patch)=>tracks.set(key,patch),
      setLiveDuringReplay:v=>env.allowLive=v}};
  return {env,data,tracks,store,state:createState(env)};
}
test('scope persists per-radio values but never solo, executable text or armed state',()=>{
  const {state,env,data,tracks}=fixture();
  state.scope('A');
  state.setTrack('__proto__',{level:28,solo:true,mute:true,source:'secret',armed:true});
  state.configure({grid:'1/8',bpm:120,allowLive:false,backingLevel:30});
  assert.equal(tracks.get('__proto__').solo,true);
  assert.equal(env.MixerClock.status().grid,'1/8');
  assert.equal(env.allowLive,false);
  assert.equal(env.backing,30);
  assert.doesNotMatch(JSON.stringify([...data]),/secret|armed|"solo":true/);
  state.scope('B');
  assert.equal(state.track('__proto__').level,100);
  state.scope('A');
  assert.equal(state.track('__proto__').level,28);
  assert.equal(state.track('__proto__').solo,false);
  assert.equal(state.track('__proto__').mute,true);
  state.scope(null);
  assert.equal(state.settings().grid,'immediate');
});
test('a host that cannot save keeps controls operational and warns',()=>{
  const {state,store}=fixture();
  store.warning='Mixer changes are not saved yet.';
  state.configure({backingLevel:10});
  assert.equal(state.settings().backingLevel,10);
  assert.match(state.storageWarning(),/not saved/);
});
test('metadata effects are opt in, stable, finite and bounded; no text escapes',()=>{
  const {state}=fixture();
  const message=[1,2,'Alex','test'.repeat(100)];
  assert.deepEqual(state.mapMessage('a',message),{pitch:0,duration:1});
  state.setTrack('a',{pitchBySender:true,durationByLength:true});
  const mapped=state.mapMessage('a',message);
  assert.deepEqual(mapped,state.mapMessage('a',message));
  assert.equal(mapped.duration,1.8);
  assert.ok(mapped.pitch>=-9 && mapped.pitch<=12);
  assert.deepEqual(state.mapMessage('a',null),{pitch:0,duration:1});
});
test('note lengths and sender notes are adjustable, bounded and saved without names',()=>{
  const {state,data}=fixture(),code=state.senderCode('Alex');
  state.scope('A');
  state.setTrack('a',{durationByLength:true,shortNote:20,longNote:9999,senderNotes:{[code]:67,'<b>':60,zz:5}});
  assert.equal(state.track('a').longNote,400);
  assert.deepEqual(state.track('a').senderNotes,{[code]:67});
  assert.equal(state.mapMessage('a',[1,2,'Alex','']).duration,.2);
  assert.equal(state.mapMessage('a',[1,2,'Alex','x'.repeat(130)]).duration,4);
  assert.equal(state.mapMessage('a',[1,2,'Alex','']).note,67);
  assert.equal('note' in state.mapMessage('a',[1,2,'Sam','']),false);
  assert.doesNotMatch(JSON.stringify([...data]),/Alex/);
  state.scope('B');state.scope('A');
  assert.deepEqual(state.track('a').senderNotes,{[code]:67});
});
const sample={kind:'track',name:'Test',source:'/* preserve whitespace */\n  throw new Error("Never evaluate me")\n'};
test('presets round-trip inert source and reject bad sizes, schemas and unsafe fields',()=>{
  assert.equal(importPreset(exportPreset(sample)).source,sample.source);
  assert.equal(importPreset(sample.source,'backing','js').source,sample.source);
  const imported=importPreset(JSON.stringify({...sample,schemaVersion:1,armed:true,id:'bad',url:'x'}));
  assert.deepEqual(Object.keys(imported),['name','kind','source','runtime']);
  assert.throws(()=>importPreset('malformed'),/Invalid/);
  assert.throws(()=>importPreset('{}'),/Unsupported/);
  assert.throws(()=>importPreset('x'.repeat(262145)),/256/);
  assert.throws(()=>importPreset('🍏'.repeat(16385),'track','js'),/64/);
});
test('preset operations are atomic across revisions, import collisions and radio switches',async()=>{
  const {state,env,data}=fixture();
  state.scope('A');
  const first=await state.save(sample);
  const copy=await state.duplicate(first.id,'Second');
  assert.notEqual(copy.id,first.id);
  const renamed=await state.rename(first.id,'Renamed');
  assert.equal(renamed.revision,2);
  await assert.rejects(state.save({...first,source:'stale'}),/changed/);
  await assert.rejects(state.save({...renamed,source:''}),/Enter/);
  await state.remove(copy.id);
  assert.deepEqual(await state.list(),[renamed]);
  await state.saveDraft('abc',sample.source);
  await state.saveDraft(null,'backing');
  const old=state.draft('abc');
  state.scope('B');
  await assert.rejects(old,/radio changed/);
  assert.equal(await state.draft('abc'),'');
  assert.deepEqual(await state.list(),[]);
  const next=createState({...env,MixerStore:fakeStore(data)});
  next.scope('A');
  assert.equal(await next.draft(null),'backing');
  assert.equal(await next.draft('abc'),sample.source);
  await next.saveDraft('abc','');
  assert.equal(await next.draft('abc'),'');
});
test('a preset saved by another browser is noticed before it is replaced',async()=>{
  const {state,store}=fixture();
  state.scope('A');
  const first=await state.save(sample);
  store.refresh=async()=>store.remote({['preset:radio:A:'+first.id]:{...sample,source:'theirs',revision:2}});
  await assert.rejects(state.save({...first,source:'mine'}),/changed/);
  assert.equal((await state.list())[0].source,'theirs');
  store.refresh=async()=>{throw Error('away');};
  await assert.rejects(state.remove(first.id),/away/);
  assert.equal((await state.list()).length,1);
});
test('a preset that cannot be read does not hide the others',async()=>{
  const {state,store}=fixture();
  state.scope('A');
  await state.save(sample);
  store.set('preset:radio:A:bad',{name:''});
  store.set('preset:radio:B:other',sample);
  assert.deepEqual((await state.list()).map(row=>row.name),['Test']);
});
test('edits made before the host answers are added to its settings',async()=>{
  const {state,store,env,data,tracks}=fixture(true);
  state.scope('A');
  state.configure({bpm:140});
  state.setTrack('x',{level:20,solo:true});
  await state.saveDraft('x','typed');
  const listed=state.list();
  assert.equal(state.settings().bpm,140);
  assert.equal(tracks.get('x').level,20);
  assert.deepEqual([...data.keys()],['draft:radio:A:x']);
  await store.arrive({'mix:radio:A':{grid:'1/8',bpm:90,backingLevel:30},'track:radio:A:x':{level:70,mute:true},'track:radio:A:y':{level:60}});
  const {grid,bpm,backingLevel}=state.settings();
  assert.deepEqual({grid,bpm,backingLevel},{grid:'1/8',bpm:140,backingLevel:30});
  assert.equal(data.get('mix:radio:A').bpm,140);
  assert.equal(data.get('mix:radio:A').backingLevel,30);
  assert.equal(data.get('track:radio:A:x').level,20);
  assert.equal(data.get('track:radio:A:x').mute,true);
  assert.equal(data.get('track:radio:A:x').solo,false);
  assert.equal(state.track('x').solo,true);
  assert.equal(tracks.get('y').level,60);
  assert.ok(env.BackingTrack.changes);
  assert.deepEqual(await listed,[]);
});
test('changes from another browser are applied, for this radio only, and keep solo',()=>{
  const {state,store,env,tracks}=fixture();
  state.scope('A');
  state.setTrack('x',{solo:true});
  store.remote({'track:radio:A:x':{level:15,solo:false},'track:radio:B:y':{level:1},'mix:radio:B':{backingLevel:1}});
  assert.equal(tracks.get('x').level,15);
  assert.equal(state.track('x').solo,true);
  assert.equal(tracks.has('y'),false);
  assert.equal(env.BackingTrack.changes,0);
  store.remote({'mix:radio:A':{backingLevel:25,allowLive:false}});
  assert.equal(env.backing,25);
  assert.equal(env.allowLive,false);
  assert.equal(env.BackingTrack.changes,1);
});
test('library choice and the pasted song are kept per radio',()=>{
  const {state,data}=fixture();
  state.scope('A');
  assert.equal(state.library('x'),false);
  state.setLibrary('x',true);
  state.setLibrary(null,true);
  assert.deepEqual(state.song(),{source:'',library:false,parts:{}});
  state.saveSong({source:'sub: s("bd")',library:true,parts:{sub:'channel:1'}});
  assert.throws(()=>state.saveSong({source:'x'.repeat(65537)}),/64/);
  state.scope('B');
  assert.equal(state.library('x'),false);
  assert.equal(state.song().source,'');
  state.scope('A');
  assert.equal(state.library('x'),true);
  assert.equal(state.library(null),true);
  assert.deepEqual(state.song(),{source:'sub: s("bd")',library:true,parts:{sub:'channel:1'}});
  state.song().parts.sub='changed';
  assert.equal(state.song().parts.sub,'channel:1');
  state.setLibrary('x',false);
  state.setLibrary(null,false);
  state.saveSong({source:'',parts:{}});
  assert.deepEqual([...data.keys()],[]);
});
