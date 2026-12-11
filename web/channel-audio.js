(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.ChannelAudio=api;})(typeof window!=='undefined'?window:null,function(){
'use strict';
function createDetector(){
 let session,seen=new Map(),present=new Set(),gaps=new Set(),initialized=false;
 return {reset(){session=undefined;seen=new Map();present=new Set();gaps=new Set();initialized=false;},update(identity,channels){
  if(!initialized||identity!==session){session=identity;seen=new Map();present=new Set();gaps=new Set();initialized=true;}
  const next=new Set(),result=[];
  for(const c of channels){
   if(next.has(c.id))continue;next.add(c.id);
   if(!present.has(c.id)||gaps.has(c.id)){if(c.messages.length||!present.has(c.id)){seen.set(c.id,new Set(c.messages.map(m=>m[4]).filter(id=>id!=null)));if(c.messages.length)gaps.delete(c.id);}continue;}
   const ids=seen.get(c.id);if(!c.messages.length&&ids.size){gaps.add(c.id);continue;}
   let notify=false;for(const m of c.messages){if(m[4]!=null&&!ids.has(m[4])&&m[7]===false)notify=true;if(m[4]!=null)ids.add(m[4]);}if(notify)result.push(c.id);
  }
  present=next;return result;
 }};
}
let sharedAudioContext,sharedAudioContextCtor;
function getAudioContext(env){const Ctor=env.AudioContext||env.webkitAudioContext;if(!Ctor)return null;if(!sharedAudioContext||sharedAudioContextCtor!==Ctor){sharedAudioContext=new Ctor();sharedAudioContextCtor=Ctor;}return sharedAudioContext;}
async function unlock(env=globalThis){const context=getAudioContext(env);if(!context)return false;if(context.state!=='running')await context.resume();return context.state==='running';}
function withTimeout(promise,timeoutMs){let timer;return Promise.race([Promise.resolve(promise),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Audio playback timed out')),timeoutMs);})]).finally(()=>clearTimeout(timer));}
async function playElement(blob,env,timeoutMs){
 const url=env.URL.createObjectURL(blob);let player;
 try{
  player=new env.Audio(url);
  await withTimeout(player.play(),timeoutMs);
  player.addEventListener('ended',()=>env.URL.revokeObjectURL(url),{once:true});player.addEventListener('error',()=>env.URL.revokeObjectURL(url),{once:true});
 }catch(e){player?.pause?.();env.URL.revokeObjectURL(url);throw e;}
}
// Web Audio is preferred because an unlocked context can play later notifications
// without a gesture. Some Linux audio stacks leave resume() pending or reject the
// file's codec in decodeAudioData, so fall back to an <audio> element when they do.
async function play(blob,env=globalThis,timeoutMs=2000){
 const context=getAudioContext(env);
 if(context){
  try{
   if(context.state!=='running')await withTimeout(context.resume(),timeoutMs);
   const buffer=await withTimeout(context.decodeAudioData(await blob.arrayBuffer()),timeoutMs);
   const source=context.createBufferSource();source.buffer=buffer;source.connect(context.destination);source.start();return;
  }catch(error){if(!env.Audio||!env.URL)throw error;}
 }
 await playElement(blob,env,timeoutMs);
}
const MAX_FILE_BYTES=1024*1024,MAX_TOTAL_BYTES=10*MAX_FILE_BYTES;
// Built-in sounds are made here rather than shipped as files: each is a recipe of voices, mixed into a 16-bit mono WAV
// when it is first played. A voice is one sound within it:
//  at, len      when it starts and how long it lasts, in seconds
//  wave         'sine', 'triangle', 'square', 'saw' or 'noise', or a list of harmonic levels ([1,.3] is a tone with a
//               quieter octave). Tones are band-limited: no harmonic reaches half the sample rate.
//  hz           its pitch, or [[t, hz], …] points (t in seconds from its start) glided between
//  vib, trem    [rate Hz, depth]: pitch wobble (depth a fraction of the pitch) and loudness wobble (0–1)
//  jitter       a slow random pitch wander, as a fraction of the pitch, for rough voices
//  drive        soft clipping, for buzz
//  formants     [[hz, q, gain], …] resonances it is played through, summed: what turns a buzz into a bark or a bleat
//  lowpass      Hz above which it is softened
//  peak, attack, release, decay   loudness, fades in and out (s) and exponential decay (per s);
//  env          optional [[t, level], …] points multiplied in, straight lines between them
// A recipe is {rate, level, voices}. Without a level the voices' peaks are sample values; with one, the mix is scaled
// so its loudest tenth of a second has that RMS, which makes a hiss and a hoot about as loud as each other.
const SOUND_GROUPS=[
 ['Chimes',[['default','Default chime'],['ping','Ping'],['double','Two-tone'],['bell','Bell']]],
 ['Bleeps',[['tone','Tone'],['bloop','Bloop'],['scifi','Sci-fi'],['arcade1','Arcade 1'],['arcade2','Arcade 2'],['arcade3','Arcade 3'],['arcade4','Arcade 4'],['arcade5','Arcade 5']]],
 ['Fun',[['owl','Owl'],['chicken','Chicken'],['dog','Dog'],['sheep','Sheep'],['horn','Car horn'],['gun','Gun'],['aaargh','Aaargh']]]
];
const BUILT_IN_SOUNDS=SOUND_GROUPS.flatMap(([,sounds])=>sounds.map(([mode])=>mode)),SOUND_MODES=[...BUILT_IN_SOUNDS,'custom','silent'];
const SOUND_NAMES=Object.fromEntries([...SOUND_GROUPS.flatMap(([,sounds])=>sounds),['custom','Custom sound'],['silent','Silent']]);
function soundMode(mode,hasFile){return SOUND_MODES.includes(mode)?mode:(hasFile?'custom':'default');}
const chime=(at,len,hz,peak,decay)=>({at,len,wave:'sine',hz,peak,decay,attack:.005,release:.03});
const SOUND_RECIPES={
 default:{rate:8000,voices:[chime(0,.16,660,7000,0)]},
 ping:{rate:8000,voices:[chime(0,.12,1320,6000,18)]},
 double:{rate:8000,voices:[chime(0,.11,587,6500,0),chime(.13,.15,880,6500,0)]},
 bell:{rate:8000,voices:[chime(0,.7,523,6500,5),chime(0,.7,1046,2500,7),chime(0,.7,1569,1200,9)]},
 tone:{level:5000,voices:[{len:.36,wave:[1,.06,.04],hz:400,attack:.01,release:.04}]},
 bloop:{level:5000,voices:[{len:.18,wave:[1,.12],hz:[[0,330],[.17,940]],env:[[0,.35],[.05,1],[.18,.06]],attack:.008,release:.02}]},
 scifi:{level:5000,voices:[
  {len:.32,wave:[1,0,.05],hz:590,vib:[22,.035],decay:4,attack:.01,release:.05},
  {len:.32,wave:'sine',hz:1770,vib:[22,.035],env:[[0,.05],[.32,.3]],peak:.12,attack:.01,release:.05}]},
 arcade1:{level:5000,voices:[{len:.05,wave:[1,.1,.05],hz:740,attack:.002,release:.012}]},
 arcade2:{level:5000,voices:[{len:.15,wave:[1,.1,.04],hz:[[0,720],[.02,690],[.12,55]],env:[[0,1],[.06,1],[.15,.05]],attack:.002,release:.02}]},
 arcade3:{level:5000,voices:[{len:.065,wave:[1,.06],hz:[[0,850],[.065,770]],attack:.002,release:.015}]},
 arcade4:{level:5000,voices:[{len:.095,wave:[1,.12,.05],hz:[[0,500],[.095,615]],env:[[0,.45],[.05,1],[.095,1]],attack:.002,release:.012}]},
 arcade5:{level:5000,voices:[
  {len:.16,wave:'noise',seed:5,decay:24,attack:.002,release:.03},
  {len:.34,wave:'sine',hz:[[0,1250],[.34,840]],peak:.1,decay:5,attack:.004,release:.05}]},
 owl:{level:5000,voices:[
  {at:.02,len:.12,wave:[1,.25,.08],hz:[[0,268],[.05,282],[.12,266]],peak:.7,attack:.03,release:.05},
  {at:.26,len:.44,wave:[1,.25,.08],hz:[[0,284],[.06,308],[.32,300],[.44,270]],vib:[5,.006],attack:.05,release:.12},
  {at:.26,len:.44,wave:'noise',seed:7,lowpass:900,peak:.08,attack:.05,release:.12}]},
 chicken:{level:5000,voices:[
  {len:.055,wave:'saw',hz:[[0,600],[.055,660]],formants:[[650,3,1],[1500,4,.5]],peak:.45,attack:.003,release:.015},
  {at:.12,len:.19,wave:'saw',hz:[[0,870],[.03,930],[.14,915],[.19,760]],jitter:.012,formants:[[950,3,.6],[1800,3,1],[2800,4,.3]],attack:.01,release:.04}]},
 dog:{level:5000,voices:[
  {len:.16,wave:'saw',hz:[[0,700],[.03,780],[.1,620],[.16,420]],jitter:.03,drive:1.5,formants:[[800,3,1],[1200,4,.8],[1800,5,.4]],decay:9,attack:.004,release:.03},
  {len:.16,wave:'noise',seed:3,formants:[[1200,3,1]],peak:.22,decay:12,attack:.004,release:.03}]},
 sheep:{level:5000,voices:[
  {len:.9,wave:'saw',hz:[[0,172],[.1,192],[.7,189],[.9,162]],vib:[7,.02],trem:[22,.45],jitter:.02,formants:[[720,5,.35],[1400,6,1],[2200,7,.9],[2550,8,.6]],attack:.15,release:.14},
  {len:.9,wave:'noise',seed:11,formants:[[2250,4,1]],trem:[22,.45],peak:.15,attack:.15,release:.14}]},
 horn:{level:5000,voices:[
  {len:.34,wave:'saw',hz:420,drive:4,formants:[[840,4,1],[2400,2,.9]],attack:.015,release:.08},
  {len:.34,wave:'saw',hz:525,drive:4,formants:[[840,4,1],[2400,2,.9]],peak:.5,attack:.015,release:.08},
  {len:.34,wave:'noise',seed:23,formants:[[2400,2,1]],peak:.06,attack:.015,release:.08}]},
 gun:{level:5000,voices:[
  {len:.5,wave:'noise',seed:13,lowpass:4500,decay:9,attack:.001,release:.05},
  {len:.3,wave:'sine',hz:[[0,140],[.25,45]],peak:.15,decay:9,attack:.001,release:.05},
  {at:.04,len:.9,wave:'noise',seed:17,lowpass:1800,peak:.5,decay:3,attack:.05,release:.2}]},
 aaargh:{level:5000,voices:[
  {len:.58,wave:'saw',hz:[[0,380],[.06,440],[.3,430],[.48,400],[.58,330]],jitter:.06,vib:[6,.02],drive:2,formants:[[880,4,1],[1500,5,.8],[2900,6,.9],[3800,8,.5]],env:[[0,.7],[.06,1],[.15,.75],[.3,.9],[.45,.7],[.58,.3]],attack:.03,release:.08},
  {len:.58,wave:'noise',seed:19,formants:[[880,4,1],[2900,5,.9]],env:[[0,.7],[.06,1],[.15,.75],[.3,.9],[.45,.7],[.58,.3]],peak:.5,attack:.03,release:.08}]}
};
const WAVES={sine:[1],triangle:k=>k%2?(((k-1)/2)%2?-1:1)/(k*k):0,square:k=>k%2?1/k:0,saw:k=>1/k};
// Mulberry32: noise that is the same every time, so a sound never changes between plays or browsers.
function random(seed){let s=seed>>>0;return ()=>{s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};}
// A value over time: a number, or [[t, value], …] points with straight (or, for pitch, exponential) lines between.
function curve(value,exponential){
 if(!Array.isArray(value))return ()=>value;
 return t=>{
  if(t<=value[0][0])return value[0][1];
  for(let i=1;i<value.length;i++){
   const [t1,v1]=value[i];if(t>t1)continue;
   const [t0,v0]=value[i-1],f=(t-t0)/(t1-t0||1);
   return exponential?v0*Math.pow(v1/v0,f):v0+(v1-v0)*f;
  }
  return value[value.length-1][1];
 };
}
// Filters one voice in place: a band-pass (constant 0 dB peak) or a low-pass biquad.
function biquad(samples,rate,hz,q,lowpass){
 const w=2*Math.PI*Math.min(hz,rate*.45)/rate,cos=Math.cos(w),alpha=Math.sin(w)/(2*q),a0=1+alpha;
 const b=lowpass?[(1-cos)/2,1-cos,(1-cos)/2]:[alpha,0,-alpha],a1=-2*cos/a0,a2=(1-alpha)/a0,out=new Float64Array(samples.length);
 let x1=0,x2=0,y1=0,y2=0;
 for(let i=0;i<samples.length;i++){const x=samples[i],y=(b[0]*x+b[1]*x1+b[2]*x2)/a0-a1*y1-a2*y2;x2=x1;x1=x;y2=y1;y1=y;out[i]=y;}
 return out;
}
function renderVoice(voice,rate){
 const n=Math.round(voice.len*rate),out=new Float64Array(n),pitch=curve(voice.hz||0,true),env=voice.env?curve(voice.env,false):null;
 const noise=voice.wave==='noise',harmonic=noise?null:Array.isArray(voice.wave)?voice.wave:WAVES[voice.wave||'sine'];
 const levels=Array.isArray(harmonic)?harmonic:null,limit=levels?levels.length:48;
 const rand=random(voice.seed||1),wander=random((voice.seed||1)+99),step=Math.round(rate*.015);
 let phase=0,from=0,to=wander()*2-1;
 for(let i=0;i<n;i++){
  const t=i/rate;
  if(noise){out[i]=rand()*2-1;continue;}
  if(voice.jitter && i%step===0){from=to;to=wander()*2-1;}
  const drift=voice.jitter?voice.jitter*(from+(to-from)*(i%step)/step):0;
  const hz=pitch(t)*(1+(voice.vib?voice.vib[1]*Math.sin(2*Math.PI*voice.vib[0]*t):0))*(1+drift);
  // sin(kx) by recurrence, so each harmonic costs a multiply rather than a sine.
  const x=2*Math.PI*phase,s1=Math.sin(x),c2=2*Math.cos(x),top=Math.min(limit,Math.floor(rate/2/Math.max(hz,1)));
  let value=0,prev=0,cur=s1;
  for(let k=1;k<=top;k++){const level=levels?levels[k-1]:harmonic(k);if(level)value+=level*cur;const next=c2*cur-prev;prev=cur;cur=next;}
  out[i]=value;
  phase+=hz/rate;phase-=Math.floor(phase);
 }
 if(voice.drive){const d=voice.drive,norm=Math.tanh(d);let max=0;for(const v of out)max=Math.max(max,Math.abs(v));for(let i=0;i<n;i++)out[i]=Math.tanh(d*out[i]/(max||1))/norm;}
 let shaped=out;
 if(voice.formants){shaped=new Float64Array(n);for(const [hz,q,gain] of voice.formants){const band=biquad(out,rate,hz,q,false);for(let i=0;i<n;i++)shaped[i]+=band[i]*gain;}}
 if(voice.lowpass)shaped=biquad(shaped,rate,voice.lowpass,Math.SQRT1_2,true);
 const peak=voice.peak??1,attack=voice.attack??.005,release=voice.release??.03;
 for(let i=0;i<n;i++){
  const t=i/rate,fade=Math.min(1,t/attack,(n-i)/rate/release);
  shaped[i]*=peak*fade*(voice.decay?Math.exp(-voice.decay*t):1)*(env?env(t):1)*(voice.trem?1-voice.trem[1]*(.5-.5*Math.cos(2*Math.PI*voice.trem[0]*t)):1);
 }
 return shaped;
}
function synthesize({rate=22050,level,voices}){
 const count=Math.ceil(rate*Math.max(...voices.map(v=>(v.at||0)+v.len))),bytes=new ArrayBuffer(44+count*2),v=new DataView(bytes),samples=new Float64Array(count);
 const text=(offset,s)=>{for(let i=0;i<s.length;i++)v.setUint8(offset+i,s.charCodeAt(i));};
 text(0,'RIFF');v.setUint32(4,36+count*2,true);text(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,count*2,true);
 for(const voice of voices){const first=Math.round((voice.at||0)*rate),out=renderVoice(voice,rate);for(let i=0;i<out.length&&first+i<count;i++)samples[first+i]+=out[i];}
 let scale=1;
 if(level){
  const span=Math.min(count,Math.round(rate*.1)),hop=Math.max(1,Math.round(span/4));let loudest=0,max=0;
  for(let start=0;start+span<=count;start+=hop){let sum=0;for(let i=start;i<start+span;i++)sum+=samples[i]*samples[i];loudest=Math.max(loudest,Math.sqrt(sum/span));}
  for(const s of samples)max=Math.max(max,Math.abs(s));
  // Never so loud that the peaks clip.
  scale=loudest?Math.min(level/loudest,30000/max):1;
 }
 for(let i=0;i<count;i++)v.setInt16(44+i*2,Math.max(-32767,Math.min(32767,Math.round(samples[i]*scale))),true);
 return new Blob([bytes],{type:'audio/wav'});
}
const builtInBlobs=new Map();
function builtInSound(mode){if(!BUILT_IN_SOUNDS.includes(mode))return null;if(!builtInBlobs.has(mode))builtInBlobs.set(mode,synthesize(SOUND_RECIPES[mode]));return builtInBlobs.get(mode);}
function defaultSound(){return builtInSound('default');}
function validateKey(key){if(typeof key!=='string'||!key)throw new TypeError('Channel key must be a nonempty string');}
function soundKey(key,reference){validateKey(key);if(reference===true)return key;if(typeof reference==='string' && reference.startsWith(key+':v:') && reference.length>key.length+3)return reference;throw new TypeError('Invalid sound reference');}
function validateSound(key,blob){validateKey(key);if(!(blob instanceof Blob)||!blob.type.startsWith('audio/'))throw new TypeError('Sound must be an audio Blob');if(blob.size===0||blob.size>MAX_FILE_BYTES)throw new RangeError('Sound size must be between 1 byte and 1 MiB');}
function createStore(options={}){
 const idb=Object.prototype.hasOwnProperty.call(options,'indexedDB')?options.indexedDB:globalThis.indexedDB;
 const name=options.name||'channel-audio';
 function open(){return new Promise((resolve,reject)=>{if(!idb){reject(new Error('IndexedDB unavailable'));return;}const req=idb.open(name,2);let blocked=false;req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('sounds'))req.result.createObjectStore('sounds');if(!req.result.objectStoreNames.contains('conversations'))req.result.createObjectStore('conversations');};req.onsuccess=()=>{if(blocked)req.result.close();else resolve(req.result);};req.onerror=()=>reject(req.error);req.onblocked=()=>{blocked=true;reject(new Error('IndexedDB open blocked'));};});}
 async function runRecords(mode,action){const db=await open();try{return await new Promise((resolve,reject)=>{let result,error;const tx=db.transaction(['sounds','conversations'],mode);tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(error||tx.error||new Error('IndexedDB transaction failed'));try{action(tx.objectStore('conversations'),tx.objectStore('sounds'),value=>{result=value;},e=>{error=e;tx.abort();});}catch(e){error=e;tx.abort();}});}finally{db.close();}}
 async function getRecord(key){validateKey(key);return runRecords('readonly',(records,_sounds,done)=>{const r=records.get(key);r.onsuccess=()=>done(r.result);});}
 async function readRecord(key,legacyKey){validateKey(key);if(legacyKey!=null)validateKey(legacyKey);return runRecords('readonly',(records,sounds,done)=>{const r=records.get(key);r.onsuccess=()=>{if(r.result||!legacyKey){done({record:r.result,blob:null});return;}const s=sounds.get(legacyKey);s.onsuccess=()=>done({record:undefined,blob:s.result});};});}
 async function getAllRecords(){return runRecords('readonly',(records,_sounds,done)=>{const r=records.getAllKeys(),v=records.getAll();v.onsuccess=()=>{if(r.readyState==='done')done(r.result.map((k,i)=>[k,v.result[i]]));};r.onsuccess=()=>{if(v.readyState==='done')done(r.result.map((k,i)=>[k,v.result[i]]));};});}
 async function saveRecord(key,revision,value,legacyKey){
  validateKey(key);if(!Number.isSafeInteger(revision)||revision<0)throw new TypeError('Invalid revision');
  if(!value||!SOUND_MODES.includes(value.mode)||typeof value.emoji!=='string')throw new TypeError('Invalid sound settings');
  if(value.blob!=null)validateSound(key,value.blob);if(value.mode==='custom'&&!value.blob)throw new Error('Choose an audio file for the custom sound.');
  return runRecords('readwrite',(records,sounds,done,fail)=>{
   const current=records.get(key);current.onsuccess=()=>{
    if((current.result?.revision||0)!==revision){fail(new Error('These settings changed in another tab. Close and reopen this dialog.'));return;}
    let total=value.blob?.size||0;const cursor=records.openCursor();cursor.onsuccess=()=>{const c=cursor.result;if(c){if(c.key!==key)total+=c.value.blob?.size||0;c.continue();}else {const legacy=sounds.openCursor();legacy.onsuccess=()=>{const item=legacy.result;if(item){if(item.key!==legacyKey)total+=item.value.size||0;item.continue();}else if(total>MAX_TOTAL_BYTES)fail(new RangeError('Total sound storage exceeds 10 MiB'));else{const next={blob:value.blob||null,mode:value.mode,emoji:value.emoji,revision:revision+1};records.put(next,key);if(legacyKey)sounds.delete(legacyKey);done(next);}};}};
   };
  });
 }
 async function run(mode,action){const db=await open();try{return await new Promise((resolve,reject)=>{let result,error;const tx=db.transaction('sounds',mode),store=tx.objectStore('sounds');tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(error||tx.error||new Error('IndexedDB transaction failed'));try{action(store,value=>{result=value;},e=>{error=e;tx.abort();});}catch(e){error=e;tx.abort();}});}finally{db.close();}}
 return {getRecord,readRecord,getAllRecords,saveRecord,async get(key){validateKey(key);return run('readonly',(s,done)=>{const r=s.get(key);r.onsuccess=()=>done(r.result);});},async delete(key){validateKey(key);return run('readwrite',s=>{s.delete(key);});},async put(key,blob){validateSound(key,blob);return runRecords('readwrite',(records,s,done,fail)=>{let total=blob.size;const r=s.openCursor();r.onsuccess=()=>{const c=r.result;if(c){if(c.key!==key)total+=c.value.size;c.continue();}else{const q=records.openCursor();q.onsuccess=()=>{const item=q.result;if(item){total+=item.value.blob?.size||0;item.continue();}else if(total>MAX_TOTAL_BYTES)fail(new RangeError('Total sound storage exceeds 10 MiB'));else s.put(blob,key);};}};});}};
}
return {createDetector,play,unlock,validateSound,createStore,soundMode,soundKey,defaultSound,builtInSound,BUILT_IN_SOUNDS,SOUND_MODES,SOUND_GROUPS,SOUND_NAMES,MAX_FILE_BYTES,MAX_TOTAL_BYTES};
});
