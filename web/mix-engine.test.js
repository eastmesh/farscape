const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const E=require('./mix-engine');
const audio=require('./channel-audio');
const event=(time,midi=60)=>({time,midi,level:1,voice:'pluck'});
const day=(events,settings,rest={})=>({events,from:0,to:86400,trim:true,settings,...rest});

test('dead air is squeezed beyond the limit while conversation rhythm is kept',()=>{
  // Two bursts four hours apart.
  const events=[0,60,14460,14520].map(t=>event(t));
  const plain=E.arrange(day(events,{length:'60'}));
  const half=E.arrange(day(events,{length:'60',deadAir:50,gapMinutes:10}));
  const tight=E.arrange(day(events,{length:'60',deadAir:100,gapMinutes:10}));
  assert.equal(plain.removed,0);
  assert.equal(half.removed,(14400-600)/2);
  assert.equal(tight.removed,14400-600);
  assert.ok(plain.notes[1].at<.5 && tight.notes[1].at>4);
  assert.deepEqual(tight.notes.map(n=>n.at),[...tight.notes.map(n=>n.at)].sort((a,b)=>a-b));
  // The playback cursor still names the original moment.
  assert.ok(Math.abs(tight.sourceAt(tight.notes[2].at)-14460)<1);
});
test('run length, whole bars and automatic length are exact and bounded',()=>{
  const events=[0,50,100].map(t=>event(t));
  const samples=settings=>(E.renderMix(day(events,settings)).buffer.byteLength-44)/2;
  assert.equal(samples({length:'37'}),37*22050);
  const bars=E.arrange(day(events,{length:'60',bpm:70,wholeBars:true}));
  assert.ok(Math.abs(bars.seconds/bars.bar-Math.round(bars.seconds/bars.bar))<1e-9);
  assert.equal(E.arrange(day(events,{length:'auto',bpm:60})).seconds,15);
  assert.equal(E.arrange(day(Array.from({length:5000},(_,i)=>event(i)),{length:'auto'})).seconds,600);
  assert.ok(E.arrange(day(events,{length:'600',bpm:77,wholeBars:true})).seconds<=600);
  assert.equal(E.mixSettings({length:'9999'}).length,'600');
});
test('snapped notes land on the grid, swing delays only odd sixteenths, and nothing leaves the track',()=>{
  const events=Array.from({length:90},(_,i)=>event(i*i*3));
  for(const snap of ['1/4','1/8','1/8T','1/16'])for(const intro of [0,2]){
    const mix=E.arrange(day(events,{length:'30',bpm:120,snap,intro,backing:'night'}));
    const step={'1/4':.5,'1/8':.25,'1/8T':1/6,'1/16':.125}[snap];
    for(const {at} of mix.notes){
      assert.ok(Math.abs(at/step-Math.round(at/step))<1e-6);
      assert.ok(at>=0 && at<=mix.seconds-1);
    }
    if(intro)assert.ok(mix.notes[0].at>=4);
  }
  const swung=E.arrange(day(events,{length:'30',bpm:120,snap:'1/16',swing:100})).notes.map(n=>n.at/.125%2);
  assert.ok(swung.every(n=>[0,4/3,2].some(m=>Math.abs(n-m)<1e-6)));
  assert.ok(swung.some(n=>Math.abs(n-4/3)<1e-6));
});
test('reverse plays the last message first and keeps its clock',()=>{
  const mix=E.arrange(day([event(100,60),event(500,72)],{length:'30',reverse:true}));
  assert.deepEqual(mix.notes.map(n=>n.midi),[72,60]);
  assert.ok(Math.abs(mix.sourceAt(0)-500)<1e-6);
});
test('keys and scales hold every message and backing pitch',()=>{
  const heard=[60,63,65,67,70,72,75,79];
  assert.deepEqual(heard.map(n=>E.fit(n)),heard);
  for(const [scale,{steps}] of Object.entries(E.SCALES))for(let key=0;key<12;key++)for(const note of heard){
    const midi=E.fit(note,key,scale);
    assert.ok(Math.abs(midi-note)<=9);
    if(steps)assert.ok(steps.includes((midi-key+120)%12));
  }
  const major=[0,2,4,5,7,9,11];
  for(const style of Object.keys(E.STYLES))for(let i=0;i<8;i++)
    for(const e of E.barEvents(E.recipe({style,key:2,scale:'major'}),i))if(e.midi)assert.ok(major.includes((e.midi-2+120)%12));
});
test('every style is well formed, repeatable, seamless and responds to its controls',()=>{
  for(const [id,style] of Object.entries(E.STYLES)){
    for(const part of ['kick','snare','hat','bass','keys'])assert.equal(style[part].length,16,id+' '+part);
    assert.ok(E.VOICES[style.voice]);
    const make=recipe=>E.renderLoop({recipe:{style:id,...recipe},bpm:style.bpm,rate:8000});
    const loop=make({}),{samples}=loop;
    assert.equal(samples.length,Math.round(8*240/style.bpm*8000));
    assert.ok(samples.every(Number.isFinite));
    assert.ok(samples.some(n=>Math.abs(n)>.1) && samples.every(n=>Math.abs(n)<=.96));
    assert.ok(Math.abs(samples[0]-samples[samples.length-1])<.12);
    assert.deepEqual(make({}).samples,samples);
    assert.notDeepEqual(make({variation:2}).samples,samples);
    const silent=Object.fromEntries(Object.keys(E.PARTS).map(part=>[part,0]));
    assert.ok(make({parts:silent}).samples.every(n=>n===0));
  }
  const parts=energy=>new Set(E.barEvents(E.recipe({style:'pulse'}),0,energy).map(e=>e.part));
  assert.deepEqual([...parts(0)],['pad']);
  assert.ok(parts(.6).has('drums') && !parts(.6).has('lead'));
});
test('all moods render finite, repeatable audio with their backing',()=>{
  const events=Array.from({length:60},(_,i)=>event(i*400,60+i%12));
  for(const [id,{set}] of Object.entries(E.MOODS)){
    const settings=E.mixSettings({...set,length:'20'});
    for(const [key,value] of Object.entries(set))assert.equal(settings[key],value,id+' '+key);
    const plan=day(events,settings,{backing:settings.backing==='none'?undefined:{style:settings.backing}});
    const one=E.renderMix(plan),two=E.renderMix(plan);
    assert.equal(one.played+one.skipped,60);
    assert.ok(Buffer.from(one.buffer).equals(Buffer.from(two.buffer)));
    const pcm=new Int16Array(one.buffer,44);
    assert.ok(pcm.some(n=>Math.abs(n)>1000),id);
  }
});
test('untrusted settings and recipes fall back to safe values',()=>{
  for(const raw of [null,5,[],{style:'constructor',scale:'__proto__',key:'x',parts:7,variation:1e9,energy:NaN}]){
    const value=E.recipe(raw);
    assert.equal(value.style,'night');assert.equal(value.scale,'original');assert.equal(value.key,0);
    assert.ok(value.variation<=999);assert.equal(value.withLive,false);assert.equal(value.withPlayback,false);
  }
  const mix=E.mixSettings({bpm:-1,snap:'toString',backing:'valueOf',length:{},voices:'900'});
  assert.deepEqual([mix.bpm,mix.snap,mix.backing,mix.length,mix.voices],[40,'off','none','240',24]);
});
test('exported Strudel code carries the tempo and every audible part, and nothing unsafe',()=>{
  for(const style of Object.keys(E.STYLES)){
    const code=E.toStrudel({style,swing:30},90);
    assert.match(code,/setcpm\(90\/4\)/);
    assert.match(code,/\/\/ Pad/);
    assert.doesNotMatch(code,/NaN|undefined|supersaw|shape|crush/);
  }
  assert.match(E.toStrudel({parts:Object.fromEntries(Object.keys(E.PARTS).map(p=>[p,0]))},90),/silence$/);
});
test('every instrument is accepted wherever sound modes are listed',()=>{
  const read=file=>fs.readFileSync(__dirname+'/'+file,'utf8'),app=read('app.js'),html=read('index.html'),view=read('mixer-view.js');
  const profile=vm.runInNewContext(app.match(/const PROFILE_SOUND_MODES=(\[.*?\])/)[1]);
  for(const [id,{label}] of Object.entries(E.VOICES)){
    assert.equal(audio.soundMode(id,false),id);
    assert.ok(profile.includes(id));
    assert.ok(html.includes(`<option value="${id}">${label}</option>`));
    assert.ok(view.includes(`${id}:'${label}'`));
  }
});
test('the engine is served, cached offline and loaded before what uses it',()=>{
  const html=fs.readFileSync(__dirname+'/index.html','utf8'),sw=fs.readFileSync(__dirname+'/sw.js','utf8'),server=fs.readFileSync(__dirname+'/../src/web.rs','utf8');
  for(const file of ['mix-engine.js','backing-track.js']){
    assert.ok(sw.includes("'/"+file+"'"));assert.ok(server.includes('"/'+file+'"'));
  }
  const at=file=>html.indexOf('src="'+file);
  assert.ok(at('mix-engine.js')<at('mixer-state.js') && at('backing-track.js')<at('app.js') && at('message-music.js')<at('backing-track.js'));
});
