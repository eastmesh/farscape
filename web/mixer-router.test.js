const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');

function fixture(){
  const window={MixEngine:require('./mix-engine')};
  const env={window,setTimeout,clearTimeout,clearInterval,console,performance};
  for(const file of ['channel-audio','mixer-router','message-music']){
    vm.runInNewContext(fs.readFileSync(__dirname+'/'+file+'.js','utf8'),env);
  }
  return window;
}

test('mute wins over multi-solo and gains are applied once',()=>{
  const router=fixture().MixerRouter;
  router.setMaster(50);
  router.setBacking(20);
  router.setTrack('a',{solo:true,level:40});
  router.setTrack('b',{solo:true});
  assert.equal(router.gain('a'),.2);
  assert.equal(router.gain('b'),.5);
  assert.equal(router.gain('c'),0);
  assert.equal(router.gain(null),.1);
  router.setTrack('a',{mute:true});
  assert.equal(router.gain('a'),0);
  router.setReplay(true,false);
  assert.equal(router.allowed('b','live'),false);
  assert.equal(router.allowed('b','replay'),true);
  router.setReplay(false);
  assert.ok(router.allowed('b','live'));
});

test('a cancelled replay keeps live work and a stop or radio swap invalidates stale callbacks',()=>{
  const w=fixture(), r=w.MixerRouter, queue=[], played=[];
  w.MixerClock={schedule:fn=>queue.push(fn),cancelReplay(){},cancelAll(){}};
  r.resetRadio('ann');
  const add=source=>r.schedule('a',source,()=>played.push(source));
  add('live');add('replay');
  r.cancelReplay();
  queue.splice(0).forEach(fn=>fn());
  assert.deepEqual(played,['live']);
  add('live');r.stopAll();add('replay');r.resume();
  add('live');r.resetRadio('ben');
  queue.forEach(fn=>fn());
  assert.deepEqual(played,['live']);
});

test('late decode and failed codec cannot restart playback after stop followed by resume',async()=>{
  for(const fail of [true,false]){
    const w=fixture();
    let resolve,attempts=0;
    w.AudioContext=class{
      state='running';
      decodeAudioData(){return new Promise(done=>{resolve=()=>done(fail?null:{});});}
      createBufferSource(){attempts++;}
    };
    w.URL={createObjectURL(){attempts++;}};
    const pending=w.ChannelAudio.play(new Blob(['a']),w,500,1,'key');
    await new Promise(setImmediate);
    w.MixerRouter.stopAll();
    w.MixerRouter.resume();
    resolve();
    await pending;
    assert.equal(attempts,0);
  }
});

test('media element gain follows the strip and master and emergency stop releases its URL',async()=>{
  const w=fixture(),r=w.MixerRouter;
  let player,revoked=0;
  w.Audio=class{constructor(){player=this;}play(){}pause(){this.paused=true;}};
  w.URL={createObjectURL:()=> 'blob:test',revokeObjectURL:()=>revoked++};
  await w.ChannelAudio.play(new Blob(['a']),w,500,.6,'a');
  await new Promise(setImmediate);
  r.setTrack('a',{level:50});
  assert.equal(player.volume,.3);
  w.ChannelAudio.setVolume(.8);
  assert.equal(player.volume,.4);
  r.setTrack('a',{mute:true});
  assert.equal(player.muted,true);
  r.stopAll();r.stopAll();
  assert.equal(player.paused,true);
  assert.equal(revoked,1);
  assert.ok(r.stopped);
});

test('replay forwards the cue cycle and numeric mappings without text or sender data',()=>{
  const w=fixture(),hits=[];
  w.TrackStudio={state:()=>'ready',trigger:(key,fields)=>{hits.push(fields);return true;}};
  w.MixerState={mapMessage:()=>({duration:.8,pitch:3})};
  const settings={defaultSound:'musical',volume:60};
  const events=[[0,0,'sender','message']];
  w.MessageMusic.play(settings,'track',events,{replay:true,replayCycle:17});
  w.MessageMusic.play(settings,'track',events);
  assert.deepEqual({...hits[0]},{replay:true,replayCycle:17,preview:false,delay:0,pitch:3,duration:.8});
  assert.equal(hits[1].replay,false);
});
