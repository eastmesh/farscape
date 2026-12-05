'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
let indexedDB;try{({indexedDB}=require('fake-indexeddb'));}catch{}
const audio=require('./channel-audio');
test('concurrent writers atomically compare revision and replace one complete record',{skip:!indexedDB},async()=>{
 const name='atomic-'+Date.now(), a=audio.createStore({indexedDB,name}),b=audio.createStore({indexedDB,name});
 const first={blob:new Blob(['first'],{type:'audio/wav'}),mode:'custom',emoji:'🔔'};
 const results=await Promise.allSettled([a.saveRecord('dm:alice',0,first),b.saveRecord('dm:alice',0,{blob:null,mode:'silent',emoji:'🔕'})]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.match(results.find(r=>r.status==='rejected').reason.message,/changed/i);
 const record=await a.getRecord('dm:alice'); assert.equal(record.revision,1);
 if(record.mode==='custom'){assert.equal(await record.blob.text(),'first');assert.equal(record.emoji,'🔔')}else{assert.equal(record.blob,null);assert.equal(record.emoji,'🔕')}
 assert.equal(await b.getRecord('room:alice'),undefined);
});
test('a built-in sound choice is saved without a file',{skip:!indexedDB},async()=>{
 const store=audio.createStore({indexedDB,name:'builtin-'+Date.now()});
 await store.saveRecord('chan',0,{blob:null,mode:'bell',emoji:''});
 assert.equal((await store.getRecord('chan')).mode,'bell');
 await assert.rejects(store.saveRecord('chan',1,{blob:null,mode:'kazoo',emoji:''}),/Invalid sound settings/);
});
