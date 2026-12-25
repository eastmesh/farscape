const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPlayer}=require('./backing-track');
const MixEngine=require('./mix-engine');
const flush=()=>new Promise(setImmediate);
function fixture(track={}){
  const sources=[],workers=[],timers=new Map(),seen={aligned:[],walzer:0,strudel:0};
  let subscriber,id=0;
  const param=()=>({value:0,setTargetAtTime(v){this.value=v;},setValueAtTime(){},linearRampToValueAtTime(){},cancelScheduledValues(){}});
  const ctx={state:'running',currentTime:10,sampleRate:8000,destination:{},
    createGain(){return {context:ctx,gain:param(),connect(){},disconnect(){this.gone=true;}};},
    createBuffer:(_,length,rate)=>({length,rate,copyToChannel(){}}),
    createBufferSource(){const s={connect(){},disconnect(){},start(at){s.at=at;},stop(at=0){s.stopped=at;}};sources.push(s);return s;}};
  const config={bpm:120,track:MixEngine.recipe({style:'pulse',...track})};
  const env={MixEngine,performance:{now:()=>5000},
    setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},clearTimeout:n=>timers.delete(n),setInterval:()=>1,clearInterval(){},
    Worker:class{constructor(){workers.push(this);}postMessage(m){this.sent=m;}terminate(){this.dead=true;}},
    ChannelAudio:{getAudioContext:()=>ctx,unlock:async()=>ctx.state==='running'},
    MixerState:{settings:()=>config},MixerClock:{align:t=>seen.aligned.push(t)},
    MessageMusic:{paused:false,stopBacking(){seen.walzer++;}},TrackStudio:{hasBacking:false,stop(){seen.strudel++;}},
    MixerRouter:{stopped:false,gain:()=>.5,bind:(_,set)=>{set(.5);return ()=>{};},notify(){},subscribe(fn){subscriber=fn;}}};
  const player=createPlayer(env);
  const finish=(w=workers.at(-1))=>w.onmessage({data:{samples:new Float32Array(8),rate:8000,bars:8}});
  const run=ms=>{for(const [key,t] of [...timers])if(t.ms===ms){timers.delete(key);t.fn();}};
  return {player,env,ctx,config,sources,workers,seen,finish,run,arrive:(source='live')=>subscriber({kind:'activity',key:'a',source})};
}
test('play renders once, loops, puts the grid on its first beat and stops cleanly',async()=>{
  const f=fixture();
  assert.equal(f.player.playing,false);
  assert.ok(await f.player.play());
  await f.player.play();
  assert.equal(f.workers.length,1);
  assert.equal(f.workers[0].sent.loop.bpm,120);
  f.finish();
  assert.equal(f.sources[0].loop,true);
  assert.ok(Math.abs(f.seen.aligned[0]-5080)<1e-6);
  assert.equal(f.seen.walzer,1);
  assert.equal(f.player.status,'Playing');
  f.player.stop();
  assert.ok(f.sources[0].stopped>10);
  assert.equal(f.player.status,'Stopped');
});
test('it follows timeline playback only when asked, and a manual stop is respected',async()=>{
  const off=fixture();
  off.player.playback(true);await flush();
  assert.equal(off.workers.length,0);
  const f=fixture({withPlayback:true});
  f.player.playback(true);f.player.playback(true);await flush();
  assert.equal(f.workers.length,1);
  f.finish();
  f.player.stop();
  f.player.playback(true);await flush();
  assert.equal(f.player.active,false);
  f.player.playback(false);
  f.player.playback(true);await flush();
  assert.equal(f.player.active,true);
  f.finish();
  f.player.playback(false);
  assert.equal(f.player.playing,false);
});
test('pausing playback leaves a manually started track running',async()=>{
  const f=fixture({withPlayback:true});
  await f.player.play();f.finish();
  f.player.playback(true);await flush();
  f.player.playback(false);
  assert.ok(f.player.playing);
});
test('live messages start it and a quiet minute ends it; replay and previews do not',async()=>{
  const f=fixture({withLive:true});
  f.arrive('replay');f.arrive('preview');await flush();
  assert.equal(f.player.active,false);
  f.arrive();f.arrive();await flush();
  assert.equal(f.workers.length,1);
  f.finish();
  f.run(60000);
  assert.equal(f.player.active,false);
});
test('changes swap on the next bar, reuse nothing stale and ignore automatic options',async()=>{
  const f=fixture();
  await f.player.play();f.finish();
  f.config.track={...f.config.track,withLive:true};
  f.player.changed();f.run(180);
  assert.equal(f.workers.length,1);
  f.config.track={...f.config.track,key:5};
  f.ctx.currentTime=13;
  f.player.changed();f.run(180);
  assert.equal(f.workers.length,2);
  f.finish(f.workers[0]);
  assert.equal(f.sources.length,1,'an old worker is ignored');
  f.finish();
  // Bars are two seconds at 120 BPM and began at 10.08.
  assert.ok(Math.abs(f.sources[1].at-14.08)<1e-6);
  assert.ok(f.sources[0].stopped>=14.08);
  assert.equal(f.player.fit(60),MixEngine.fit(60,5));
});
test('stops, muted sound, paused music and an active Strudel loop keep it silent',async()=>{
  const f=fixture({withPlayback:true,withLive:true});
  f.env.TrackStudio.hasBacking=true;
  f.player.playback(true);f.arrive();await flush();
  assert.equal(f.player.active,false);
  await f.player.play();
  assert.equal(f.seen.strudel,1);
  f.player.silence();
  assert.ok(f.workers[0].dead);
  f.finish(f.workers[0]);
  assert.equal(f.sources.length,0);
  f.env.MixerRouter.stopped=true;
  assert.equal(await f.player.play(),false);
  f.env.MixerRouter.stopped=false;
  f.player.configure({enabled:true,messages:false,volume:50});
  assert.equal(await f.player.play(),false);
  assert.match(f.player.status,/message sounds/);
});
test('a blocked audio context explains itself',async()=>{
  const f=fixture();
  f.ctx.state='suspended';
  assert.equal(await f.player.play(),false);
  assert.match(f.player.status,/press play/);
  assert.equal(f.workers.length,0);
});
