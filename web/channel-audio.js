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
async function play(blob,env=globalThis,timeoutMs=2000){
 const context=getAudioContext(env);
 if(context){
  if(context.state!=='running'){
   let timer;
   try{await Promise.race([context.resume(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Audio playback timed out')),timeoutMs);})]);}
   finally{clearTimeout(timer);}
  }
  const buffer=await context.decodeAudioData(await blob.arrayBuffer());
  const source=context.createBufferSource();source.buffer=buffer;source.connect(context.destination);source.start();return;
 }
 const url=env.URL.createObjectURL(blob);let player,timer;
 try{
  player=new env.Audio(url);
  await Promise.race([Promise.resolve(player.play()),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Audio playback timed out')),timeoutMs);})]);
  clearTimeout(timer);player.addEventListener('ended',()=>env.URL.revokeObjectURL(url),{once:true});player.addEventListener('error',()=>env.URL.revokeObjectURL(url),{once:true});
 }catch(e){clearTimeout(timer);player?.pause?.();env.URL.revokeObjectURL(url);throw e;}
}
const MAX_FILE_BYTES=1024*1024,MAX_TOTAL_BYTES=10*MAX_FILE_BYTES;
function soundMode(mode,hasFile){return ['default','custom','silent'].includes(mode)?mode:(hasFile?'custom':'default');}
let defaultBlob;
function defaultSound(){
 if(defaultBlob)return defaultBlob;
 const rate=8000,count=Math.floor(rate*.16),bytes=new ArrayBuffer(44+count*2),v=new DataView(bytes);
 const text=(offset,s)=>{for(let i=0;i<s.length;i++)v.setUint8(offset+i,s.charCodeAt(i));};
 text(0,'RIFF');v.setUint32(4,36+count*2,true);text(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,count*2,true);
 for(let i=0;i<count;i++){const fade=Math.min(1,i/(rate*.01),(count-i)/(rate*.03));v.setInt16(44+i*2,Math.round(Math.sin(i*2*Math.PI*660/rate)*fade*7000),true);}
 return defaultBlob=new Blob([bytes],{type:'audio/wav'});
}
function validateKey(key){if(typeof key!=='string'||!key)throw new TypeError('Channel key must be a nonempty string');}
function validateSound(key,blob){validateKey(key);if(!(blob instanceof Blob)||!blob.type.startsWith('audio/'))throw new TypeError('Sound must be an audio Blob');if(blob.size===0||blob.size>MAX_FILE_BYTES)throw new RangeError('Sound size must be between 1 byte and 1 MiB');}
function createStore(options={}){
 const idb=Object.prototype.hasOwnProperty.call(options,'indexedDB')?options.indexedDB:globalThis.indexedDB;
 const name=options.name||'channel-audio';
 function open(){return new Promise((resolve,reject)=>{if(!idb){reject(new Error('IndexedDB unavailable'));return;}const req=idb.open(name,1);req.onupgradeneeded=()=>req.result.createObjectStore('sounds');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(new Error('IndexedDB open blocked'));});}
 async function run(mode,action){const db=await open();try{return await new Promise((resolve,reject)=>{let result,error;const tx=db.transaction('sounds',mode),store=tx.objectStore('sounds');tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(error||tx.error||new Error('IndexedDB transaction failed'));try{action(store,value=>{result=value;},e=>{error=e;tx.abort();});}catch(e){error=e;tx.abort();}});}finally{db.close();}}
 return {async get(key){validateKey(key);return run('readonly',(s,done)=>{const r=s.get(key);r.onsuccess=()=>done(r.result);});},async delete(key){validateKey(key);return run('readwrite',s=>{s.delete(key);});},async put(key,blob){validateSound(key,blob);return run('readwrite',(s,done,fail)=>{let total=blob.size;const r=s.openCursor();r.onsuccess=()=>{const c=r.result;if(c){if(c.key!==key)total+=c.value.size;c.continue();}else if(total>MAX_TOTAL_BYTES)fail(new RangeError('Total sound storage exceeds 10 MiB'));else s.put(blob,key);};});}};
}
return {createDetector,play,unlock,validateSound,createStore,soundMode,defaultSound,MAX_FILE_BYTES,MAX_TOTAL_BYTES};
});
