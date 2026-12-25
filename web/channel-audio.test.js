'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const audio=require('./channel-audio.js');
test('channels have a default notification sound and can be muted or customised',()=>{assert.equal(audio.soundMode(undefined,false),'default');assert.equal(audio.soundMode(undefined,true),'custom');assert.equal(audio.soundMode('silent',false),'silent');assert.equal(audio.soundMode('default',true),'default');assert.equal(audio.defaultSound().type,'audio/wav');assert.ok(audio.defaultSound().size>44);});
const msg=(id,incoming=false)=>[0,0,'sender','text',id,null,null,incoming];
test('baseline is silent and new incoming IDs notify once per channel',()=>{
 const d=audio.createDetector();
 assert.deepEqual(d.update('session',[{id:'a',messages:[msg(1)]}]),[]);
 assert.deepEqual(d.update('session',[{id:'a',messages:[msg(1),msg(2),msg(3),msg(4,true)]}]),['a']);
 assert.deepEqual(d.update('session',[{id:'a',messages:[msg(1),msg(2),msg(3)]}]),[]);
});

test('older messages coming back into view are not arrivals',()=>{
 // The state holds the newest messages only: with a sender blocked or a message removed, older ones take their place.
 const d=audio.createDetector(), c=(...ids)=>[{id:'a',messages:ids.map(id=>msg(id))}];
 d.update('s',c(9,8,7));
 assert.deepEqual(d.update('s',c(9,7,6)),[]);
 assert.deepEqual(d.update('s',c(10,9,6,5)),['a']);
 assert.deepEqual(d.update('s',c(10,9,8,7,4)),[]);
});

test('missing channels rebaseline on return; reset and identity changes suppress history',()=>{
 const d=audio.createDetector(), c=(...ms)=>[{id:'opaque',messages:ms}];
 d.update('s',c(msg(1))); d.update('s',[]);
 assert.deepEqual(d.update('s',c(msg(1),msg(2))),[]);
 assert.deepEqual(d.update('s',c(msg(2),msg(3))),['opaque']);
 assert.deepEqual(d.update('other',c(msg(4))),[]);
 d.reset(); assert.deepEqual(d.update('other',c(msg(5))),[]);
});
test('playback that never starts times out and releases the sound',async()=>{const revoked=[];let paused=false;const env={URL:{createObjectURL:()=> 'blob:test',revokeObjectURL:x=>revoked.push(x)},Audio:class{play(){return new Promise(()=>{})}pause(){paused=true}}};await assert.rejects(audio.play(new Blob(['a'],{type:'audio/wav'}),env,10),/timed out/i);assert.equal(paused,true);assert.deepEqual(revoked,['blob:test']);});
test('play rejects autoplay errors and always releases the object URL',async()=>{
 const revoked=[]; const error=new Error('blocked');
 const env={URL:{createObjectURL:()=> 'blob:test',revokeObjectURL:x=>revoked.push(x)},Audio:class{play(){return Promise.reject(error)}}};
 await assert.rejects(audio.play(new Blob(['a'],{type:'audio/wav'}),env),error);
 assert.deepEqual(revoked,['blob:test']);
});

test('sound validation enforces opaque key, audio MIME and size boundaries',()=>{
 const good=new Blob([new Uint8Array(1024*1024)],{type:'audio/wav'});
 assert.doesNotThrow(()=>audio.validateSound('opaque',good));
 assert.throws(()=>audio.validateSound('',good));
 assert.throws(()=>audio.validateSound(42,good));
 assert.throws(()=>audio.validateSound('x',new Blob(['x'],{type:'text/plain'})));
 assert.throws(()=>audio.validateSound('x',new Blob([],{type:'audio/wav'})));
 assert.throws(()=>audio.validateSound('x',new Blob([new Uint8Array(1024*1024+1)],{type:'audio/wav'})));
});

test('storage reports unavailable IndexedDB instead of silently losing sounds',async()=>{
 const store=audio.createStore({indexedDB:null});
 await assert.rejects(store.get('key'),/IndexedDB/);
 await assert.rejects(store.put('key',new Blob(['a'],{type:'audio/wav'})),/IndexedDB/);
 await assert.rejects(store.delete('key'),/IndexedDB/);
});

let idb; try { idb=require('fake-indexeddb').indexedDB; } catch {}
test('IndexedDB round trips, enforces total quota atomically, replaces and deletes', {skip:!idb}, async()=>{
 const s=audio.createStore({indexedDB:idb,name:'test-'+Date.now()});
 const b=new Blob([new Uint8Array(1048576)],{type:'audio/wav'});
 await Promise.all(Array.from({length:10},(_,i)=>s.put('channel-'+i,b)));
 const got=await s.get('channel-0'); assert.equal(got.size,b.size); assert.equal(got.type,b.type);
 await assert.rejects(s.put('extra',b),/10 MiB/); assert.equal(await s.get('extra'),undefined);
 await s.put('channel-0',new Blob(['a'],{type:'audio/wav'}));
 await s.put('extra',new Blob(['b'],{type:'audio/wav'}));
 await s.delete('channel-0'); assert.equal(await s.get('channel-0'),undefined);
});

test('empty transient message history rebaselines when it returns',()=>{
 const d=audio.createDetector();const c=messages=>[{id:'a',messages}];
 d.update('s',c([msg(1)])); d.update('s',c([]));
 assert.deepEqual(d.update('s',c([msg(1),msg(2)])),[]);
 assert.deepEqual(d.update('s',c([msg(1),msg(2),msg(3)])),['a']);
});
test('built-in sounds are distinct, valid WAVs and cached',async()=>{
 const seen=new Set();
 for(const mode of audio.BUILT_IN_SOUNDS){
  const blob=audio.builtInSound(mode);assert.equal(blob.type,'audio/wav');assert.equal(audio.builtInSound(mode),blob);
  const bytes=Buffer.from(await blob.arrayBuffer());assert.equal(bytes.toString('latin1',0,4),'RIFF');assert.equal(bytes.readUInt32LE(40),bytes.length-44);
  assert.ok(bytes.length<64*1024);seen.add(bytes.toString('base64'));
  assert.equal(audio.soundMode(mode,true),mode);
 }
 assert.equal(seen.size,audio.BUILT_IN_SOUNDS.length);
 assert.equal(audio.defaultSound(),audio.builtInSound('default'));
 assert.equal(audio.builtInSound('custom'),null);assert.equal(audio.builtInSound('silent'),null);
});
