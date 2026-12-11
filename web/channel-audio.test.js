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
const crypto=require('node:crypto'),fs=require('node:fs'),vm=require('node:vm');
const samples=async blob=>{const b=Buffer.from(await blob.arrayBuffer());return {rate:b.readUInt32LE(24),values:Array.from({length:(b.length-44)/2},(_,i)=>b.readInt16LE(44+i*2))};};
test('the chimes sound exactly as they did before the sound effects were added',async()=>{
 const before={default:'df0c5fbfc15dd5e2f6333b6cbdbb1084d88f2f03e8b69e4e75874f44353b4ee8',ping:'3e6f4fda746ac65fafe6468183f3a8a43c8b87946e9689c2518a8c649b495540',
  double:'169ce3016b029d8dee6b679e025fc9e473d0c8ffd7c8350ef70c9c5f25c2a24e',bell:'bc4e59e3e2eb7e6628c1292f4e6e2ccb2f74657fcdb0dc5281822e195daf0f31'};
 for(const [mode,hash] of Object.entries(before))assert.equal(crypto.createHash('sha256').update(Buffer.from(await audio.builtInSound(mode).arrayBuffer())).digest('hex'),hash,mode);
});
test('every built-in sound is named, in one group, and offered with a sound file and silence',()=>{
 const grouped=audio.SOUND_GROUPS.flatMap(([,sounds])=>sounds.map(([mode])=>mode));
 assert.deepEqual(grouped,audio.BUILT_IN_SOUNDS);assert.equal(new Set(grouped).size,grouped.length);
 assert.deepEqual(audio.SOUND_GROUPS.map(([label])=>label),['Chimes','Bleeps','Fun']);
 assert.deepEqual(audio.SOUND_MODES,[...audio.BUILT_IN_SOUNDS,'custom','silent']);
 for(const mode of audio.SOUND_MODES)assert.ok(audio.SOUND_NAMES[mode],mode);
 assert.deepEqual(['tone','bloop','scifi','arcade1','arcade2','arcade3','arcade4','arcade5','owl','chicken','dog','sheep','horn','gun','aaargh'].map(m=>audio.SOUND_NAMES[m]),
  ['Tone','Bloop','Sci-fi','Arcade 1','Arcade 2','Arcade 3','Arcade 4','Arcade 5','Owl','Chicken','Dog','Sheep','Car horn','Gun','Aaargh']);
});
test('the sound effects are short, about as loud as each other, never clipped, and the same every time',async()=>{
 const effects=audio.BUILT_IN_SOUNDS.slice(4),loudness={};
 for(const mode of effects){
  const {rate,values}=await samples(audio.builtInSound(mode)),seconds=values.length/rate,span=Math.round(rate*.1);
  assert.equal(rate,22050,mode);assert.ok(seconds>=.04 && seconds<=1.2,`${mode} lasts ${seconds}s`);
  assert.ok(Math.max(...values.map(Math.abs))<=30000,`${mode} clips`);
  let loudest=0;for(let i=0;i+span<=values.length;i+=span>>2){let sum=0;for(let j=i;j<i+span;j++)sum+=values[j]*values[j];loudest=Math.max(loudest,Math.sqrt(sum/span));}
  if(values.length<span){let sum=0;for(const v of values)sum+=v*v;loudest=Math.sqrt(sum/span);}
  loudness[mode]=20*Math.log10(loudest/32768);
 }
 const long=Object.entries(loudness).filter(([mode])=>!['arcade1','arcade3','arcade4'].includes(mode)).map(([,db])=>db);
 assert.ok(Math.max(...long)-Math.min(...long)<1.5,`loudness varies: ${JSON.stringify(loudness)}`);
 // Noise comes from a seeded generator, so a fresh copy of the module makes the same bytes.
 const sandbox={Blob,module:{exports:{}}};vm.createContext(sandbox);vm.runInContext(fs.readFileSync(__dirname+'/channel-audio.js','utf8'),sandbox);
 for(const mode of ['gun','sheep','aaargh'])assert.deepEqual(Buffer.from(await sandbox.module.exports.builtInSound(mode).arrayBuffer()),Buffer.from(await audio.builtInSound(mode).arrayBuffer()),mode);
});
test('the conversation sound list is built from the groups',()=>{
 const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
 assert.match(html,/<select id="channelSettingsSoundMode"><\/select>/,'no list written out twice');
 assert.match(app,/const PROFILE_SOUND_MODES=window\.ChannelAudio\.SOUND_MODES;/,'profiles accept every sound');
 const node=tag=>({tag,children:[],append(...c){this.children.push(...c);},replaceChildren(...c){this.children=c;}});
 const select=node('select'),ctx={window:{ChannelAudio:audio},document:{createElement:node}};vm.createContext(ctx);
 vm.runInContext(app.slice(app.indexOf('function soundChoices('),app.indexOf("soundChoices($('channelSettingsSoundMode'));")),ctx);
 ctx.soundChoices(select);
 assert.deepEqual(select.children.map(c=>c.tag==='optgroup'?c.label:c.value),['Chimes','Bleeps','Fun','custom','silent']);
 assert.deepEqual(select.children[2].children.map(o=>[o.value,o.textContent]),[['owl','Owl'],['chicken','Chicken'],['dog','Dog'],['sheep','Sheep'],['horn','Car horn'],['gun','Gun'],['aaargh','Aaargh']]);
 assert.equal(select.children[3].textContent,'Custom sound');
});
