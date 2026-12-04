'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const audio=require('./channel-audio');
let indexedDB;try{({indexedDB}=require('fake-indexeddb'));}catch{}
function request(req){return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}

test('a blocked open closes its connection if it later succeeds',{skip:!indexedDB},async()=>{
 const name='blocked-'+Math.random(),first=indexedDB.open(name,1);
 first.onupgradeneeded=()=>first.result.createObjectStore('sounds');
 const blocker=await request(first),store=audio.createStore({indexedDB,name});
 await assert.rejects(store.getRecord('dm:alice'),/blocked/);
 blocker.close();
 // Queue a further upgrade after the abandoned v2 request: a leaked v2 handle blocks it.
 const upgrade=indexedDB.open(name,3);
 const db=await new Promise((resolve,reject)=>{upgrade.onsuccess=()=>resolve(upgrade.result);upgrade.onerror=()=>reject(upgrade.error);upgrade.onblocked=()=>reject(new Error('late connection leaked'));});
 db.close();
});
