(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.ChannelAudio=api;})(typeof window!=='undefined'?window:null,function(){
'use strict';
function createDetector(){
 let session,seen=new Map(),newest=new Map(),present=new Set(),gaps=new Set(),initialized=false;
 return {reset(){session=undefined;seen=new Map();newest=new Map();present=new Set();gaps=new Set();initialized=false;},update(identity,channels){
  if(!initialized||identity!==session){session=identity;seen=new Map();newest=new Map();present=new Set();gaps=new Set();initialized=true;}
  const next=new Set(),result=[],arrivals=new Map();
  for(const c of channels){
   if(next.has(c.id))continue;next.add(c.id);
   if(!present.has(c.id)||gaps.has(c.id)){if(c.messages.length||!present.has(c.id)){seen.set(c.id,new Set(c.messages.map(m=>m[4]).filter(id=>id!=null)));if(c.messages.length)gaps.delete(c.id);}continue;}
   const ids=seen.get(c.id);if(!c.messages.length&&ids.size){gaps.add(c.id);continue;}
   // Only the newest messages are sent, so blocking a sender or removing a message brings older ones back into view.
   // Message numbers only grow: one below the highest already seen is not an arrival.
   const last=newest.get(c.id)??-Infinity;
   const fresh=[];for(const m of c.messages){if(m[4]!=null&&!ids.has(m[4])&&m[7]===false&&!(m[4]<last))fresh.push(m);if(m[4]!=null)ids.add(m[4]);}if(fresh.length){result.push(c.id);arrivals.set(c.id,fresh);}
  }
  for(const c of channels)for(const m of c.messages)if(typeof m[4]==='number'&&!(m[4]<=newest.get(c.id)))newest.set(c.id,m[4]);
  // The new incoming messages of each conversation, for notifications; not enumerable, so the result is still a plain list of ids.
  Object.defineProperty(result,'messages',{value:arrivals});
  present=next;return result;
 }};
}
let sharedAudioContext,sharedAudioContextCtor;
function getAudioContext(env){const Ctor=env.AudioContext||env.webkitAudioContext;if(!Ctor)return null;if(!sharedAudioContext||sharedAudioContextCtor!==Ctor){sharedAudioContext=new Ctor({latencyHint:'playback'});sharedAudioContextCtor=Ctor;}return sharedAudioContext;}
// Everything on the shared context meets here. Without a limiter, notes and a backing together pass full scale and
// crackle. The trim undoes the compressor's own make-up gain. A larger buffer (latencyHint above) rides out busy moments.
let outputContext,outputNode;
function getOutput(context){
 if(!context.createDynamicsCompressor)return context.destination;
 if(outputContext!==context){
  const limiter=context.createDynamicsCompressor(),trim=context.createGain();
  limiter.threshold.value=-6;limiter.knee.value=6;limiter.ratio.value=12;limiter.attack.value=.002;limiter.release.value=.15;
  trim.gain.value=.75;
  limiter.connect(trim);trim.connect(context.destination);
  outputContext=context;outputNode=limiter;
 }
 return outputNode;
}
async function unlock(env=globalThis){const context=getAudioContext(env);if(!context)return false;if(context.state!=='running')await context.resume();return context.state==='running';}
function withTimeout(promise,timeoutMs){let timer;return Promise.race([Promise.resolve(promise),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Audio playback timed out')),timeoutMs);})]).finally(()=>clearTimeout(timer));}
const active=new Set(), gains=new Set();
function setVolume(value){
 if(!Number.isFinite(value))return;
 for(const change of gains)change(Math.min(1,Math.max(0,value)));
}
function bindGain(router,key,volume,apply){
 let gain=1;
 const change=value=>{volume=value;apply(volume*gain);};
 const release=router.bind(key,n=>{gain=n;change(volume);});
 gains.add(change);
 return ()=>{release();gains.delete(change);};
}
let epoch=0;
function stopAll(){
 epoch++;
 for(const finish of [...active])finish();
}
async function playElement(blob,env,timeoutMs,volume,key){
 const url=env.URL.createObjectURL(blob);let player,unbind;
 function finish(){
  if(!active.delete(finish))return;
  unbind?.();
  player?.pause?.();
  env.URL.revokeObjectURL(url);
 }
 active.add(finish);
 try{
  player=new env.Audio(url);player.volume=volume;
  if(env.MixerRouter)unbind=bindGain(env.MixerRouter,key,volume,gain=>{player.volume=gain;player.muted=!gain;});
  player.addEventListener?.('ended',finish,{once:true});
  player.addEventListener?.('error',finish,{once:true});
  await withTimeout(player.play(),timeoutMs);
 }catch(e){finish();throw e;}
}
// A stop during codec detection must invalidate both the buffer and its fallback.
async function play(blob,env=globalThis,timeoutMs=2000,volume=1,key,source=key===undefined?'preview':'live'){
 const router=env.MixerRouter;
 const current=epoch;
 const valid=()=>current===epoch && (!router || router.allowed(key,source));
 if(!valid())return;
 volume=Math.min(1,Math.max(0,Number.isFinite(volume)?volume:1));
 const context=getAudioContext(env);
 let buffer;
 if(context){
  try{
   if(context.state!=='running')await withTimeout(context.resume(),timeoutMs);
   if(!valid())return;
   buffer=await withTimeout(context.decodeAudioData(await blob.arrayBuffer()),timeoutMs);
  }catch(error){if(!valid())return;if(!env.Audio||!env.URL)throw error;}
 }
 if(!valid())return;
 const run=()=>{
  if(!valid())return;
  if(!buffer)return playElement(blob,env,timeoutMs,volume,key);
  const node=context.createBufferSource();node.buffer=buffer;
  let level,unbind;
  const finish=()=>{
   if(!active.delete(finish))return;
   node.onended=null;
   unbind?.();level?.disconnect?.();node.disconnect?.();node.stop?.();
  };
  if(volume<1||router){
   level=context.createGain();level.gain.value=volume;
   if(router){
     level.gain.value=volume*router.gain(key);
     unbind=bindGain(router,key,volume,gain=>level.gain.setTargetAtTime(gain,context.currentTime,.005));
   }
   node.connect(level);level.connect(getOutput(context));
  }else node.connect(getOutput(context));
  active.add(finish);node.onended=finish;
  try{node.start();}catch(error){finish();throw error;}
 };
 if(router && source==='live'){
  router.schedule(key,source,()=>{Promise.resolve().then(run).catch(()=>{});});
 }else await run();
}
const MAX_FILE_BYTES=1024*1024,MAX_TOTAL_BYTES=10*MAX_FILE_BYTES;
const BUILT_IN_SOUNDS=['default','ping','double','bell'],SOUND_MODES=[...BUILT_IN_SOUNDS,'pluck','flute','glass','marimba','organ','chip','bass','chime','strudel','custom','silent'];
function soundMode(mode,hasFile){return SOUND_MODES.includes(mode)?mode:(hasFile?'custom':'default');}
// Each built-in sound is a list of notes: [start s, length s, Hz, peak, decay per s (0 = flat with short fades)].
const SOUND_NOTES={
 default:[[0,.16,660,7000,0]],
 ping:[[0,.12,1320,6000,18]],
 double:[[0,.11,587,6500,0],[.13,.15,880,6500,0]],
 bell:[[0,.7,523,6500,5],[0,.7,1046,2500,7],[0,.7,1569,1200,9]]
};
const builtInBlobs=new Map();
function synthesize(notes){
 const rate=8000,count=Math.ceil(rate*Math.max(...notes.map(([start,length])=>start+length))),bytes=new ArrayBuffer(44+count*2),v=new DataView(bytes),samples=new Float64Array(count);
 const text=(offset,s)=>{for(let i=0;i<s.length;i++)v.setUint8(offset+i,s.charCodeAt(i));};
 text(0,'RIFF');v.setUint32(4,36+count*2,true);text(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,count*2,true);
 for(const [start,length,hz,peak,decay] of notes){
  const first=Math.round(start*rate),n=Math.round(length*rate);
  for(let i=0;i<n&&first+i<count;i++){const t=i/rate,fade=Math.min(1,i/(rate*.005),(n-i)/(rate*.03))*(decay?Math.exp(-decay*t):1);samples[first+i]+=Math.sin(2*Math.PI*hz*t)*peak*fade;}
 }
 for(let i=0;i<count;i++)v.setInt16(44+i*2,Math.max(-32767,Math.min(32767,Math.round(samples[i]))),true);
 return new Blob([bytes],{type:'audio/wav'});
}
function builtInSound(mode){if(!BUILT_IN_SOUNDS.includes(mode))return null;if(!builtInBlobs.has(mode))builtInBlobs.set(mode,synthesize(SOUND_NOTES[mode]));return builtInBlobs.get(mode);}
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
// Typing sounds, made on the shared (already unlocked) context so they need no file and start at once: a bell when a
// message reaches the packet margin, and a carriage return (the ratchet of the carriage sliding back, then the stop)
// when it moves on to its next packet. `volume` is 0 to 1. Only factory methods and AudioParam ramps, which Safari 15 has.
let noiseBuffer,noiseContext;
function noise(context){
 if(noiseContext!==context){const length=Math.round(context.sampleRate*.25),buffer=context.createBuffer(1,length,context.sampleRate),data=buffer.getChannelData(0);for(let i=0;i<length;i++)data[i]=Math.random()*2-1;noiseBuffer=buffer;noiseContext=context;}
 return noiseBuffer;
}
function burst(context,out,at,{gain,duration,type,frequency,q=1}){
 const source=context.createBufferSource(),filter=context.createBiquadFilter(),level=context.createGain();
 source.buffer=noise(context);filter.type=type;filter.frequency.value=frequency;filter.Q.value=q;
 level.gain.setValueAtTime(gain,at);level.gain.exponentialRampToValueAtTime(.0001,at+duration);
 source.connect(filter);filter.connect(level);level.connect(out);source.start(at,Math.random()*.15,duration+.02);
}
function tone(context,out,at,{frequency,gain,decay,attack=.002}){
 const oscillator=context.createOscillator(),level=context.createGain();
 oscillator.type='sine';oscillator.frequency.value=frequency;
 level.gain.setValueAtTime(.0001,at);level.gain.exponentialRampToValueAtTime(gain,at+attack);level.gain.exponentialRampToValueAtTime(.0001,at+decay);
 oscillator.connect(level);level.connect(out);oscillator.start(at);oscillator.stop(at+decay+.05);
}
const TYPING_SOUNDS={
 bell(context,out,at){
  // Half the level it first had, which was too loud beside the carriage return.
  burst(context,out,at,{gain:.175,duration:.012,type:'highpass',frequency:4000});
  for(const [frequency,gain,decay] of [[2093,.25,1.4],[4856,.09,.7],[8895,.03,.3]])tone(context,out,at,{frequency,gain,decay});
 },
 carriageReturn(context,out,at){
  // The ratchet clicks come closer together as the carriage speeds up, then the carriage hits its stop.
  let when=at,gap=.042;
  for(let i=0;i<12;i++){burst(context,out,when,{gain:.5,duration:.014,type:'bandpass',frequency:2600+Math.random()*600,q:3});when+=gap;gap*=.93;}
  burst(context,out,when+.02,{gain:1,duration:.09,type:'lowpass',frequency:700});
  burst(context,out,when+.02,{gain:.35,duration:.03,type:'bandpass',frequency:1500,q:2});
  tone(context,out,when+.02,{frequency:110,gain:.4,decay:.12,attack:.004});
 }
};
function playTyping(kind,volume=.5,env=globalThis){
 const make=TYPING_SOUNDS[kind],context=getAudioContext(env);
 if(env.MixerRouter?.stopped||!make||!context||!(volume>0))return false;
 if(context.state!=='running')context.resume?.().catch?.(()=>{});
 const out=context.createGain();out.gain.value=Math.min(1,volume);out.connect(getOutput(context));
 const finish=()=>{if(active.delete(finish))out.disconnect?.();};
 active.add(finish);
 make(context,out,context.currentTime+.01);
 setTimeout(finish,2000).unref?.();
 return true;
}
return {stopAll,setVolume,getAudioContext,getOutput,createDetector,play,unlock,playTyping,TYPING_SOUNDS:Object.keys(TYPING_SOUNDS),validateSound,createStore,soundMode,soundKey,defaultSound,builtInSound,BUILT_IN_SOUNDS,MAX_FILE_BYTES,MAX_TOTAL_BYTES};
});
