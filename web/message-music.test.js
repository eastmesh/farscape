const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const audio = require('./channel-audio.js');
const app = fs.readFileSync(__dirname+'/app.js','utf8');

function fixture(){
  const notes=[],status={};
  const ctx={state:'running',currentTime:0,
    createGain:()=>({context:ctx,connect(){},disconnect(){},gain:{
      setTargetAtTime(){},setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}
    }}),
    createOscillator:()=>({frequency:{},connect:n=>n,start(){notes.push(this);},stop(t){this.end=t;}})
  };
  const window={ChannelAudio:{getAudioContext:()=>ctx},MixEngine:require('./mix-engine')};
  vm.runInNewContext(fs.readFileSync(__dirname+'/message-music.js','utf8'),
    {window,document:{getElementById:()=>status},clearInterval,setTimeout:fn=>fn()});
  return {notes,status,ctx,window,music:window.MessageMusic};
}
// Engines round 2**x differently in the last digit.
const octaveAbove=(high,low)=>assert.ok(Math.abs(high.frequency.value/low.frequency.value-2)<1e-9);
test('Browsers without either renderer play bounded sender notes',()=>{
  const {music,notes,status}=fixture(), settings={defaultSound:'night',musicBacking:true,volume:40};
  const burst=Array(12).fill([1,2,'Alex']);
  for(let i=0;i<3;i++)assert.ok(music.play(settings,'a',burst));
  assert.equal(notes.length,8);
  assert.match(status.textContent,/workers/);
  notes.forEach(n=>n.onended());
  music.play(settings,'dm:a',burst.slice(0,1));
  octaveAbove(notes[8],notes[0]);
  music.stop();
});
test('instrument overrides work with classic defaults and preserve file, silent and bell routing',()=>{
  const {music,notes}=fixture(),settings={defaultSound:'default',volume:40};
  for(const mode of ['default','custom','silent','bell','ping','double'])
    assert.equal(music.play(settings,'a',[[1,2,'Alex']],{mode}),false);
  for(const mode of ['pluck','flute','glass']){
    assert.equal(audio.soundMode(mode,false),mode);
    assert.ok(music.play(settings,'a',[[1,2,'Alex']],{mode}));
  }
  assert.equal(notes.length,3);
  assert.equal(notes[0].type,'triangle');
  octaveAbove(notes[2],notes[1]);
});
test('only fresh incoming messages reach music once, with muted and silent tracks excluded',async()=>{
  const calls=[],ctx={channelAudioDetector:audio.createDetector(),soundSettings:{defaultSound:'pulse'},
    messageSoundWanted:key=>key!=='muted',readConversationRecord:async key=>({mode:key==='quiet'?'silent':'default'}),
    window:{MessageMusic:{play:(_,key,rows)=>{calls.push([key,rows.map(m=>m[4])]);return true;}}}};
  vm.runInNewContext(app.slice(app.indexOf('function processChannelNotifications('),app.indexOf('function syncCollapseControlPlacement(')),ctx);
  const msg=(id,out=false)=>[1,2,'Alex','',id,null,null,out];
  const state={connection:'Connected',radioIdentity:'a',preferenceSession:'b',channelSyncReady:true,
    channels:['public','muted','quiet'].map(preferenceId=>({preferenceId,messages:[msg(1)]}))};
  ctx.processChannelNotifications(state);
  for(const c of state.channels)c.messages.push(msg(2),msg(3,true),msg(4));
  ctx.processChannelNotifications(state);
  ctx.processChannelNotifications(state);
  await new Promise(setImmediate);
  assert.deepEqual(calls,[['public',[2,4]]]);
});

test('profile imports bound mixer settings and ignore unknown properties',()=>{
  const ctx={};
  vm.runInNewContext(app.slice(app.indexOf('const SOUND_SETTINGS_STORAGE='),app.indexOf('let soundSettings=')),ctx);
  const saved=ctx.sanitizeSoundSettings({walzer:{tempo:999,volume:0,pad:-5,lead:70,bass:'loud',unknown:1}});
  assert.deepEqual({...saved.walzer},{tempo:160,volume:0,pad:0,lead:70});
  assert.equal(ctx.sanitizeSoundSettings({}).walzer,undefined);
});

test('worker renders successive quarter-second stereo blocks using the bundled engine',async()=>{
  const api=await import('./walzer/index.js');
  const {score}=api.compileProgram(api.song({bars:1,bpm:86},{pad:api.note('c3').sound('sine').gain(.1)}));
  const wasm=fs.readFileSync(__dirname+'/walzer/engine/music-engine.wasm');
  const responses=[],self={};
  vm.runInNewContext(fs.readFileSync(__dirname+'/walzer-buffer.js','utf8'),{
    self,TextEncoder,postMessage:data=>responses.push(data),fetch:async()=>({ok:true,arrayBuffer:async()=>wasm})
  });
  await self.onmessage({data:{score,rate:44100}});
  assert.equal(responses.shift().ready,true);
  for(const intensity of [0,.9]){
    await self.onmessage({data:{intensity}});
    const {left,right,error}=responses.shift();
    assert.equal(error,undefined);
    for(const samples of [left,right]){
      assert.equal(samples.length,11025);
      assert.ok(samples.every(Number.isFinite));
      assert.ok(samples.some(n=>Math.abs(n)>.001));
    }
  }
});
test('Stop music consumes arrivals and replay until resumed, allowing explicit previews',()=>{
  const {music,notes}=fixture(), settings={defaultSound:'night',volume:40,enabled:true,messages:true};
  const play=options=>music.play(settings,'a',[[1,2,'Alex']],options);
  play();
  music.setPaused(true);
  music.configure(settings);
  assert.ok(play());
  assert.ok(play({replay:true}));
  assert.ok(play({mode:'glass'}));
  assert.equal(play({mode:'custom'}),false);
  assert.equal(notes.length,1);
  play({preview:true});
  play();
  assert.equal(notes.length,2);
  music.setPaused(false);
  play();
  assert.equal(notes.length,3);
});
test('saved ambient presets play only finite track notes until backing is enabled',()=>{
  const {music,notes,ctx,status}=fixture();
  ctx.audioWorklet={}; // A backing session would try to start a timer.
  for(const defaultSound of ['night','pulse','lofi']){
    const settings={defaultSound,volume:60};
    const rows=[[1,2,'Alex']];
    music.play(settings,'a',rows,{mode:'pluck'});
    music.play(settings,'b',rows,{mode:'flute',replay:true});
  }
  assert.deepEqual(notes.map(n=>n.type),Array(3).fill(['triangle','sine']).flat());
  assert.ok(notes.every(n=>n.end>=1 && n.end<1.01));
  assert.equal(status.textContent,undefined);
});
test('timed replay sounds all tracks crossed together in either direction',()=>{
  for(const direction of [1,-1]){
    const played=[],rows=[[1,5],[2,5]];
    const ctx={playbackRunning:true,playbackSpeed:String(direction),playbackClockTime:5,playbackClockAt:0,
      playbackDirection:()=>direction,playbackQueue:rows,playbackIndex:direction===1?-1:1,span:10,
      playTimelineNote:m=>played.push(m[0]),timeline(){},read(){},updatePlaybackMarkers(){},playbackEndNotice(){}};
    vm.runInNewContext(app.slice(app.indexOf('function tickTimedPlayback('),app.indexOf('function adjustPlaybackSpeed(')),ctx);
    ctx.tickTimedPlayback(0);
    assert.deepEqual(played,direction===1?[1,2]:[2,1]);
  }
});
test('armed Strudel instruments handle arrivals and replay while preserving other routes',()=>{
  const {music,notes,window}=fixture(),settings={defaultSound:'musical',volume:40};
  const hits=[];
  window.TrackStudio={trigger:key=>{hits.push(key);return true;}};
  const rows=[[1,2,'Alex'],[1,3,'Sam']];
  music.play(settings,'a',rows);
  music.play(settings,'b',rows.slice(0,1),{replay:true,mode:'glass'});
  for(const mode of ['silent','custom','bell'])assert.equal(music.play(settings,'c',rows,{mode}),false);
  music.setPaused(true);
  music.play(settings,'a',rows);
  assert.deepEqual(hits,['a','a','b']);
  assert.equal(notes.length,0);
});
