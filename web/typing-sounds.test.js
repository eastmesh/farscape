// Typing sounds: a typewriter bell as the text being typed reaches the packet margin, and a carriage return as it
// moves on to its next packet; with their switches and volume in Settings → Messages.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const js=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
const ChannelAudio=require('./channel-audio.js');

function load(saved){
  const played=[],box={dataset:{},style:{},contains:el=>el===box.input},store={};
  if(saved)store['farscape.typing-sounds.v1']=JSON.stringify(saved);
  const ctx={TextEncoder,played,box,document:{activeElement:null},trackKind:()=>'channel',
    localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v;}},
    window:{ChannelAudio:{playTyping:(kind,volume)=>{played.push([kind,volume]);return true;}}}};
  box.input={};ctx.document.activeElement=box.input;
  vm.createContext(ctx);
  vm.runInContext(js.slice(js.indexOf('let byteLimits ='),js.indexOf('const appearanceThemes='))+
    ';byteLimits={dm:100,room:100,channel:100};packetMargin=20;showPacketDots=()=>{};this.api={markMessageLength,get settings(){return typingSounds;}};',ctx);
  return ctx;
}
// Types `text` one character at a time into the box, the way input events arrive.
function type(ctx,text,from=''){for(let i=from.length+1;i<=text.length;i++)ctx.api.markMessageLength(ctx.box,0,text.slice(0,i));}
const sentence='abcdefghi '.repeat(25);

test('typing rings the bell at the margin and plays a carriage return at each new packet',()=>{
  const ctx=load();type(ctx,sentence);
  // 100-byte packets with a 20% margin: the bell rings at 80 bytes of each packet, the return as the next one starts.
  assert.deepEqual(ctx.played.map(([kind])=>kind),['bell','carriageReturn','bell','carriageReturn'],'the third packet holds about 50 bytes, short of its margin');
  assert.ok(ctx.played.every(([,volume])=>volume===.5),'at the default volume of 50%');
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
test('Settings → Messages has the switches, the volume and a button to try each sound, and profiles keep them',()=>{
  for(const id of ['typingSoundBell','typingSoundReturn','typingSoundVolume','typingSoundTestBell','typingSoundTestReturn'])assert.match(html,new RegExp(`id="${id}"`));
  assert.match(js,/'packetRulerShown',TYPING_SOUNDS_STORAGE,/);
});
