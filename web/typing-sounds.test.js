// Typing sounds: a typewriter bell as the text being typed reaches the packet margin, and a carriage return as it
// moves on to its next packet; with their switches and volume in Settings → Sounds, which also controls the sound a
// message makes when it arrives.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const js=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
const ChannelAudio=require('./channel-audio.js');

function load(saved,sounds){
  const played=[],box={dataset:{},style:{},contains:el=>el===box.input},store={};
  if(saved)store['farscape.typing-sounds.v1']=JSON.stringify(saved);
  if(sounds)store['farscape.sounds.v1']=JSON.stringify(sounds);
  const ctx={TextEncoder,played,box,document:{activeElement:null},trackKind:()=>'channel',chatMuted:new Set(['pref:quiet']),hiddenTracks:new Set(['channel:5']),
    localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;}},
    window:{ChannelAudio:{playTyping:(kind,volume)=>{played.push([kind,volume]);return true;},builtInSound:mode=>`sound:${mode}`,defaultSound:()=>'sound:default'}}};
  box.input={};ctx.document.activeElement=box.input;
  vm.createContext(ctx);
  vm.runInContext(js.slice(js.indexOf('let byteLimits ='),js.indexOf('const appearanceThemes='))+
    ';byteLimits={dm:100,room:100,channel:100};packetMargin=20;showPacketDots=()=>{};this.api={markMessageLength,messageSoundWanted,messageSoundFor,get settings(){return typingSounds;},get sounds(){return soundSettings;}};',ctx);
  return ctx;
}
// Types `text` one character at a time into the box, the way input events arrive.
function type(ctx,text,from=''){for(let i=from.length+1;i<=text.length;i++)ctx.api.markMessageLength(ctx.box,0,text.slice(0,i));}
const sentence='abcdefghi '.repeat(25);

test('typing rings the bell at the margin and plays a carriage return at each new packet',()=>{
  const ctx=load();type(ctx,sentence);
  // 100-byte packets with a 20% margin: the bell rings at 77 of the 96 text bytes, the return as the next one starts.
  assert.deepEqual(ctx.played.map(([kind])=>kind),['bell','carriageReturn','bell','carriageReturn'],'4 bytes of metadata leave room for nine words per full multipart packet');
  assert.ok(ctx.played.every(([,volume])=>volume===.5),'at the default volume of 50%');
});
test('the carriage return follows the preview and does not repeat when markers become necessary',()=>{
  const ctx=load(),body='a'.repeat(101);
  type(ctx,body.slice(0,96));
  assert.deepEqual(ctx.played.map(([kind])=>kind),['bell']);
  type(ctx,body.slice(0,97),body.slice(0,96));
  assert.deepEqual(ctx.played.map(([kind])=>kind),['bell','carriageReturn']);
  type(ctx,body,body.slice(0,97));
  assert.equal(ctx.played.length,2);
});
test('deleting, opening a box with text in it, or typing elsewhere is quiet',()=>{
  const ctx=load();type(ctx,sentence.slice(0,95));ctx.played.length=0;
  for(let n=95;n>=1;n--)ctx.api.markMessageLength(ctx.box,0,sentence.slice(0,n));
  assert.deepEqual(ctx.played,[],'deleting back across the margin');
  const other=load();other.api.markMessageLength(other.box,0,sentence);
  assert.deepEqual(other.played,[],'text that arrives all at once in a box that had none (a draft being restored)');
  const unfocused=load();unfocused.document.activeElement=null;type(unfocused,sentence);
  assert.deepEqual(unfocused.played,[],'a box without focus');
});
test('pasting past several packets at once plays one carriage return',()=>{
  const ctx=load();type(ctx,'abc');ctx.api.markMessageLength(ctx.box,0,'abc'+sentence);
  assert.deepEqual(ctx.played.map(([kind])=>kind),['carriageReturn']);
});
test('each sound can be switched off, and the volume is saved',()=>{
  const ctx=load({bell:false,carriageReturn:true,volume:20});type(ctx,sentence.slice(0,120));
  assert.deepEqual(ctx.played,[['carriageReturn',.2]]);
  const quiet=load({volume:0});type(quiet,sentence);assert.deepEqual(quiet.played,[]);
  assert.deepEqual({...load({volume:'250',bell:'yes'}).api.settings},{bell:true,carriageReturn:true,volume:100});
});
test('the sounds are made in the browser, on the shared audio context',()=>{
  const nodes=[];
  const param=()=>({value:0,setValueAtTime(){},exponentialRampToValueAtTime(){}});
  const node=kind=>{const n={kind,connect(){},start(){},stop(){},gain:param(),frequency:param(),Q:param()};nodes.push(n);return n;};
  class FakeContext{constructor(){this.state='running';this.currentTime=1;this.sampleRate=8000;this.destination={};}
    createGain(){return node('gain');}createOscillator(){return node('oscillator');}createBiquadFilter(){return node('filter');}createBufferSource(){return node('source');}
    createBuffer(_c,length){return {getChannelData:()=>new Float32Array(length)};}}
  const env={AudioContext:FakeContext};
  assert.equal(ChannelAudio.playTyping('bell',.5,env),true);assert.ok(nodes.some(n=>n.kind==='oscillator'));
  nodes.length=0;assert.equal(ChannelAudio.playTyping('carriageReturn',.5,env),true);
  assert.equal(nodes.filter(n=>n.kind==='source').length,14,'twelve ratchet clicks, then the stop');
  assert.equal(ChannelAudio.playTyping('bell',0,env),false,'nothing at 0%');
  assert.equal(ChannelAudio.playTyping('bell',.5,{}),false,'nothing where there is no Web Audio');
});
test('Play sounds off silences the typing sounds too',()=>{
  const ctx=load(null,{enabled:false});type(ctx,sentence);assert.deepEqual(ctx.played,[]);
});
test('message sounds: on or off, quiet for muted chats and hidden channels if chosen, and the default sound can be changed',()=>{
  const ctx=load();
  assert.deepEqual({...ctx.api.sounds},{enabled:true,messages:true,skipMuted:true,defaultSound:'default',volume:100});
  assert.equal(ctx.api.messageSoundWanted('loud'),true);
  assert.equal(ctx.api.messageSoundWanted('quiet'),false,'a muted channel');
  assert.equal(ctx.api.messageSoundWanted('dm:quiet'),false,'a muted direct message (mutes are keyed without dm:)');
  assert.equal(ctx.api.messageSoundFor('default'),'sound:default');assert.equal(ctx.api.messageSoundFor('ping'),'sound:ping');
  const chosen=load(null,{defaultSound:'bell',skipMuted:false});
  assert.equal(chosen.api.messageSoundFor('default'),'sound:bell','conversations on the default play the chosen sound');
  assert.equal(chosen.api.messageSoundFor('double'),'sound:double','one with its own sound keeps it');
  assert.equal(chosen.api.messageSoundWanted('quiet'),true,'muted chats still sound when that is turned off');
  const state={channels:[{id:5,preferenceId:'hidden'},{id:6,preferenceId:'shown'}]};
  assert.equal(ctx.api.messageSoundWanted('hidden',state),false,'a channel hidden from the timeline');
  assert.equal(ctx.api.messageSoundWanted('shown',state),true);
  assert.equal(chosen.api.messageSoundWanted('hidden',state),true,'hidden channels sound too when that is turned off');
  for(const off of [{enabled:false},{messages:false},{volume:0}])assert.equal(load(null,off).api.messageSoundWanted('loud'),false,JSON.stringify(off));
  assert.deepEqual({...load(null,{defaultSound:'kazoo',volume:-4}).api.sounds},{enabled:true,messages:true,skipMuted:true,defaultSound:'default',volume:0});
});
test('a message sound plays at the chosen volume',async()=>{
  const gains=[];let connected=[];
  class FakeContext{constructor(){this.state='running';this.destination={name:'out'};}
    decodeAudioData(){return Promise.resolve({});}
    createBufferSource(){return {connect(to){connected.push(to.name||'gain');},start(){}};}
    createGain(){const g={name:'gain',gain:{value:1},connect(to){connected.push(to.name);}};gains.push(g);return g;}}
  const blob=new Blob(['x'],{type:'audio/wav'});
  await ChannelAudio.play(blob,{AudioContext:FakeContext},2000,.4);
  assert.equal(gains.length,1);assert.equal(gains[0].gain.value,.4);assert.deepEqual(connected,['gain','out']);
  connected=[];await ChannelAudio.play(blob,{AudioContext:FakeContext},2000);
  assert.deepEqual(connected,['out'],'full volume, as before, goes straight out');
});
test('Settings → Sounds is its own tab, with every sound control on it, and profiles keep them',()=>{
  assert.match(html,/data-settings-tab="sounds"[^>]*>.*?Sounds<\/button>/);
  const page=html.slice(html.indexOf('data-settings-page="sounds"'),html.indexOf('</section>',html.indexOf('data-settings-page="sounds"')));
  for(const id of ['soundsEnabled','messageSoundsEnabled','messageSoundDefault','messageSoundsSkipMuted','messageSoundVolume','messageSoundTest',
    'typingSoundBell','typingSoundReturn','typingSoundVolume','typingSoundTestBell','typingSoundTestReturn'])assert.match(page,new RegExp(`id="${id}"`),id);
  const messages=html.slice(html.indexOf('data-settings-page="messages"'),html.indexOf('</section>',html.indexOf('data-settings-page="messages"')));
  assert.doesNotMatch(messages,/typingSound/,'typing sounds moved off the Messages page');
  assert.match(js,/'packetRulerShown',TYPING_SOUNDS_STORAGE,SOUND_SETTINGS_STORAGE,/);
});
