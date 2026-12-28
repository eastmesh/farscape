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

function codeFixture(track,source='s("bd")'){
  const f=fixture(track);
  let state='stopped';
  const loads=[];
  f.config.strudelBacking=true;
  Object.assign(f.env.MixerState,{draft:async()=>source,library:()=>false,configure:patch=>Object.assign(f.config,patch)});
  f.env.TrackStudio={get hasBacking(){return state==='playing';},state:()=>state,error:()=>state==='failed'?'Broken code.':'',
    load(key,program){loads.push(program);state='loading';return true;},
    stop(){state='stopped';f.player.strudelChanged();}};
  f.player.host={};
  return {...f,loads,ready(program=loads.at(-1)){state='playing';f.player.strudelStarted(program);},fail(){state='failed';f.player.strudelChanged();},
    write(text){source=text;}};
}
test('Strudel code plays as the backing track and stops with it',async()=>{
  const f=codeFixture();
  assert.ok(await f.player.play());
  assert.deepEqual(f.loads,['s("bd")']);
  assert.equal(f.workers.length,0);
  assert.equal(f.player.playing,false);
  f.ready();
  assert.equal(f.player.playing,true);assert.equal(f.player.status,'Playing');
  f.player.stop();
  assert.equal(f.env.TrackStudio.hasBacking,false);
  assert.equal(f.player.active,false);
  // Stopping it in its own editor, or a mistake in the code, is noticed too.
  await f.player.play();f.ready();f.env.TrackStudio.stop();
  assert.equal(f.player.active,false);
  await f.player.play();f.fail();
  assert.equal(f.player.status,'Broken code.');
});
test('Strudel code starts by itself only once a press has started the same code',async()=>{
  const f=codeFixture({withPlayback:true,withLive:true});
  f.player.playback(true);await flush();
  f.arrive();await flush();
  assert.equal(f.loads.length,0);
  await f.player.play();f.ready();f.player.stop();
  f.player.playback(false);f.player.playback(true);await flush();
  assert.equal(f.loads.length,2);
  f.ready();
  f.player.playback(false);
  assert.equal(f.player.active,false);
  f.arrive();f.arrive();await flush();
  assert.equal(f.loads.length,3);
  f.ready();f.arrive();f.run(60000);
  assert.equal(f.player.active,false);
  f.write('s("other")');
  f.arrive();await flush();
  assert.equal(f.loads.length,3);
});
test('code started in an editor becomes the backing track and replaces a built-in loop',async()=>{
  const f=codeFixture();
  f.config.strudelBacking=false;
  await f.player.play();f.finish();
  f.ready('s("hh")');
  assert.ok(f.sources[0].stopped>10);
  assert.equal(f.config.strudelBacking,true);
  assert.equal(f.player.playing,true);
  f.write('');f.player.stop();
  assert.equal(await f.player.play(),false);
  assert.match(f.player.status,/Choose a preset/);
});
