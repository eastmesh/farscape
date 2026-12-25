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
    createOscillator:()=>({frequency:{},connect:n=>n,start(){notes.push(this);},stop(){}})
  };
  const window={ChannelAudio:{getAudioContext:()=>ctx}};
  vm.runInNewContext(fs.readFileSync(__dirname+'/message-music.js','utf8'),
    {window,document:{getElementById:()=>status},clearInterval,setTimeout:fn=>fn()});
  return {notes,status,ctx,music:window.MessageMusic};
}
test('LAN HTTP plays bounded sender notes without a worklet',()=>{
  const {music,notes,status}=fixture(), settings={defaultSound:'night',volume:40};
  const burst=Array(12).fill([1,2,'Alex']);
  for(let i=0;i<3;i++)assert.ok(music.play(settings,'a',burst));
  assert.equal(notes.length,8);
  assert.match(status.textContent,/HTTPS/);
  notes.forEach(n=>n.onended());
  music.play(settings,'dm:a',burst.slice(0,1));
  assert.equal(notes[8].frequency.value,notes[0].frequency.value*2);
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
  assert.equal(notes[2].frequency.value,notes[1].frequency.value*2);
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
