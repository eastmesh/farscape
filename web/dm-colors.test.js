const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(__dirname+'/app.js','utf8');
test('DM default track colours use the normal slot palette',()=>{
 const code=app.slice(app.indexOf('function trackKey('),app.indexOf('function applyTrackColor('));
 const ctx={colors:['#79bdf2','#7cdbc2','#f2b776'],channelPreferenceIds:new Map(),contactPreferenceIds:new Map([[1,'alice'],[2,'bob'],[9,'alice']]),trackColorOverrides:{}};vm.createContext(ctx);vm.runInContext(code,ctx);
 assert.equal(ctx.trackColor('dm',1),'#7cdbc2');assert.equal(ctx.trackColor('dm',9),'#79bdf2');
});
test('DM palette opens shared dialog and hides channel-only controls',()=>{
 assert.match(app,/openChannelSettings\(i,label,kind\)/);
 const html=fs.readFileSync(__dirname+'/index.html','utf8');assert.match(html,/data-channel-only/);
});
test('legacy numeric DM colors never follow a reused contact slot',()=>{
 const code=app.slice(app.indexOf('function trackKey('),app.indexOf('function applyTrackColor('));
 const ctx={colors:['#123456'],channelPreferenceIds:new Map(),contactPreferenceIds:new Map([[1,'alice']]),trackColorOverrides:{'dm:1':'#ff0000'}};vm.createContext(ctx);vm.runInContext(code,ctx);
 const alice=ctx.trackColor('dm',1);assert.notEqual(alice,'#ff0000');ctx.contactPreferenceIds.set(1,'bob');assert.notEqual(ctx.trackColor('dm',1),'#ff0000');ctx.contactPreferenceIds.clear();assert.notEqual(ctx.trackColor('dm',1),'#ff0000');
});
test('room defaults use palette and ignore legacy numeric colors',()=>{
 const code=app.slice(app.indexOf('function trackKey('),app.indexOf('function applyTrackColor('));
 const ctx={colors:['#123456'],channelPreferenceIds:new Map(),contactPreferenceIds:new Map([[1,'alice'],[9,'alice'],[2,'bob']]),trackColorOverrides:{'room:1':'#ff0000','dm-stable:alice':'#abcdef'}};vm.createContext(ctx);vm.runInContext(code,ctx);
 assert.equal(ctx.trackColor('room',1),'#123456');assert.equal(ctx.trackColor('room',9),'#123456');assert.notEqual(ctx.trackColor('room',1),'#ff0000');assert.notEqual(ctx.trackColor('room',1),'#abcdef');
});
test('DM and room writes require a current stable identity and survive remapping',()=>{
 const code=app.slice(app.indexOf('function trackKey('),app.indexOf('let data = ['));
 const saved=[];const ctx={colors:['#123456'],channelPreferenceIds:new Map(),contactPreferenceIds:new Map(),trackColorOverrides:{},TRACK_COLOR_STORAGE:'colors',localStorage:{setItem:(...args)=>saved.push(args)},$:()=>({querySelectorAll:()=>[]}),contacts:new Map(),channel:()=>0,syncComposer(){},trackInk:()=>''};vm.createContext(ctx);vm.runInContext(code,ctx);
 ctx.applyTrackColor('dm',1,'#abcdef',true);ctx.applyTrackColor('room',1,'#abcdef',true);assert.deepEqual(ctx.trackColorOverrides,{});assert.equal(saved.length,0);
 ctx.contactPreferenceIds.set(1,'alice');ctx.applyTrackColor('dm',1,'#abcdef',true);ctx.applyTrackColor('room',1,'#fedcba',true);ctx.contactPreferenceIds.clear();ctx.contactPreferenceIds.set(7,'alice');ctx.contactPreferenceIds.set(1,'bob');assert.equal(ctx.trackColor('dm',7),'#abcdef');assert.equal(ctx.trackColor('room',7),'#fedcba');assert.notEqual(ctx.trackColor('dm',1),'#abcdef');
});
test('room dialog disables unverified identity and rejects a changed identity',async()=>{
 const code=app.slice(app.indexOf('let channelSettingsTarget=null'),app.indexOf('function processChannelNotifications('));
 const els={};function $(id){return els[id]||(els[id]={value:'#abcdef',textContent:'',disabled:false,files:[],handlers:{},addEventListener(n,fn){this.handlers[n]=fn},querySelectorAll(){return []},showModal(){this.open=true},close(){this.open=false;this.closed=true}})}
 const writes=[],ctx={$,radioReady:false,channelSlots:new Map(),contacts:new Map(),contactPreferenceIds:new Map(),channelPreferenceIds:new Map(),channelEmojis:{},channelSoundModes:{},channelSoundKeys:{},trackColor:()=> '#123456',applyTrackColor:(...a)=>writes.push(a),window:{ChannelAudio:{soundMode:()=> 'default'},addEventListener(){}},channelAudioStore:{getAllRecords:async()=>[],getRecord:async()=>null,readRecord:async()=>({record:null,blob:null})},mode:'timeline',timeline(){}};vm.createContext(ctx);vm.runInContext(code,ctx);
 ctx.openChannelSettings(1,'Room','room');assert.equal($('channelSettingsColor').disabled,true);assert.match($('channelSettingsStatus').textContent,/identit/i);await $('channelSettingsSave').onclick();assert.equal(writes.length,0);
 ctx.contactPreferenceIds.set(1,'alice');await ctx.openChannelSettings(1,'Room','room');assert.equal($('channelSettingsColor').disabled,false);ctx.contactPreferenceIds.set(1,'bob');$('channelSettingsColor').handlers.input();await $('channelSettingsSave').onclick();assert.equal(writes.length,0);
});

test('stale contact kind or missing contact blocks palette input and save',async()=>{
 const code=app.slice(app.indexOf('let channelSettingsTarget=null'),app.indexOf('function processChannelNotifications('));
 const els={};function $(id){return els[id]||(els[id]={value:'#abcdef',textContent:'',disabled:false,files:[],handlers:{},addEventListener(n,fn){this.handlers[n]=fn},querySelectorAll(){return []},showModal(){this.open=true},close(){this.open=false;this.closed=true}})}
 const writes=[],contacts=new Map([[1,{kind:'dm'}]]),ctx={$,radioReady:false,channelSlots:new Map(),contacts,contactPreferenceIds:new Map([[1,'alice']]),channelPreferenceIds:new Map(),channelEmojis:{},channelSoundModes:{},channelSoundKeys:{},trackColor:()=> '#123456',applyTrackColor:(...a)=>writes.push(a),window:{ChannelAudio:{soundMode:()=> 'default'},addEventListener(){}},channelAudioStore:{getAllRecords:async()=>[],getRecord:async()=>null,readRecord:async()=>({record:null,blob:null})},mode:'timeline',timeline(){}};vm.createContext(ctx);vm.runInContext(code,ctx);
 for(const [original,replacement] of [['dm','room'],['room','dm'],['dm',null]]){
  contacts.set(1,{kind:original});await ctx.openChannelSettings(1,'Contact',original);
  if(replacement)contacts.set(1,{kind:replacement});else contacts.delete(1);
  $('channelSettingsColor').handlers.input();await $('channelSettingsSave').onclick();
  assert.equal(writes.length,0,`${original} to ${replacement} must not write`);assert.notEqual($('channelSettingsDialog').closed,true);
 }
});
