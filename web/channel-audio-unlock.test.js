const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const audio=require('./channel-audio.js');
const app=fs.readFileSync(__dirname+'/app.js','utf8');

test('page unlocks notifications on the first pointer or keyboard interaction',()=>{
 assert.match(app,/document\.addEventListener\('pointerdown',unlockChannelAudio,true\)/);
 assert.match(app,/document\.addEventListener\('keydown',unlockChannelAudio,true\)/);
});
test('an unlocked audio context plays a later notification sound',async()=>{
 let resumes=0,starts=0,decodes=0;
 const context={state:'suspended',async resume(){resumes++;this.state='running';},async decodeAudioData(bytes){decodes++;return {bytes};},createBufferSource(){return {connect(){},start(){starts++;}}},destination:{}};
 const env={AudioContext:class{constructor(){return context;}}};
 assert.equal(typeof audio.unlock,'function');
 assert.equal(await audio.unlock(env),true);
 await audio.play(new Blob(['notification'],{type:'audio/wav'}),env);
 assert.equal(resumes,1);
 assert.equal(decodes,1);
 assert.equal(starts,1);
});

test('notification playback resumes a suspended context only when browser policy allows it',async()=>{
 const failure=new Error('NotAllowedError');
 const context={state:'suspended',async resume(){throw failure;}};
 const env={AudioContext:class{constructor(){return context;}}};
 await assert.rejects(audio.play(new Blob(['notification'],{type:'audio/wav'}),env),failure);
});
test('a suspended context that never resumes times out without playing later',async()=>{
 let resume,starts=0;
 const context={state:'suspended',resume(){return new Promise(resolve=>{resume=resolve;});},async decodeAudioData(){return {};},createBufferSource(){return {connect(){},start(){starts++;}}},destination:{}};
 const env={AudioContext:class{constructor(){return context;}}};
 await assert.rejects(audio.play(new Blob(['sound'],{type:'audio/wav'}),env,20),/timed out/);
 context.state='running';resume();await new Promise(resolve=>setTimeout(resolve,5));assert.equal(starts,0);
});
test('a context that never resumes falls back to an audio element',async()=>{
 const played=[];
 const context={state:'suspended',resume(){return new Promise(()=>{});},createBufferSource(){throw Error('should not use web audio');}};
 const env={AudioContext:class{constructor(){return context;}},URL:{createObjectURL:()=> 'blob:x',revokeObjectURL(){}},Audio:class{constructor(u){this.u=u;}play(){played.push(this.u);return Promise.resolve();}addEventListener(){}}};
 await audio.play(new Blob(['sound'],{type:'audio/wav'}),env,20);
 assert.deepEqual(played,['blob:x']);
});
test('a codec Web Audio cannot decode falls back to an audio element',async()=>{
 let played=0;
 const context={state:'running',async decodeAudioData(){throw new Error('EncodingError');}};
 const env={AudioContext:class{constructor(){return context;}},URL:{createObjectURL:()=> 'blob:x',revokeObjectURL(){}},Audio:class{play(){played++;return Promise.resolve();}addEventListener(){}}};
 await audio.play(new Blob(['sound'],{type:'audio/ogg'}),env,20);
 assert.equal(played,1);
});
