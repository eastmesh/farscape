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
test('dipping under messages is gradual, so it never clicks',()=>{
  // Compare a steady pad with and without dips: the difference must change slowly from sample to sample.
  const events=Array.from({length:30},(_,i)=>({...event(i*10),level:1e-6}));
  const parts=Object.fromEntries(Object.keys(E.PARTS).map(p=>[p,p==='pad'?100:0]));
  const pcm=duck=>new Int16Array(E.renderMix(day(events,{length:'20',backing:'drift',backingLevel:100,duck,build:false},{backing:{style:'drift',parts}})).buffer,44);
  const on=pcm(true),off=pcm(false);
  let change=0,dipped=0;
  for(let i=1;i<on.length;i++){
    change=Math.max(change,Math.abs((on[i]-off[i])-(on[i-1]-off[i-1])));
    dipped=Math.max(dipped,Math.abs(on[i]-off[i]));
  }
  assert.ok(dipped>800);
  assert.ok(change<dipped*.2,change+' '+dipped);
});
test('Strudel sounds play a new cycle per message and share the level control',()=>{
  const cycles=[new Float32Array(400).fill(.02),new Float32Array(400).fill(.01)];
  const events=[0,50,100].map(time=>({...event(time),sound:0}));
  const {buffer,played}=E.renderMix(day(events,{length:'30'},{sounds:[cycles]}));
  const pcm=new Int16Array(buffer,44),at=seconds=>pcm[Math.round(seconds*22050)+50]/32767;
  assert.equal(played,3);
  assert.ok(Math.abs(at(0)-.18)<.001 && Math.abs(at(13.75)-.09)<.001 && Math.abs(at(27.5)-.18)<.001);
  // An octave up lasts half as long.
  const high=new Int16Array(E.renderMix(day(events.map(e=>({...e,bend:12})),{length:'30'},{sounds:[cycles]})).buffer,44);
  assert.ok(high[150]&&!high[250]&&pcm[250]);
});
test('a Strudel backing repeats every eight bars under the messages',()=>{
  const bpm=120,loop=new Float32Array(8*2*22050);
  loop.fill(.1,0,2000);
  const {buffer}=E.renderMix(day([{...event(0),level:1e-6}],{length:'40',bpm,backing:'strudel',backingLevel:100,build:false,duck:false},{backingLoop:loop}));
  const pcm=new Int16Array(buffer,44);
  for(const start of [0,16,32])assert.ok(pcm[start*22050+500]>1000);
  assert.ok(Math.abs(pcm[8*22050])<5);
});
test('message length changes how long a note lasts',()=>{
  assert.equal(E.lengthFactor(0,0),1);assert.equal(E.lengthFactor(500,0),1);
  assert.ok(E.lengthFactor(2,100)<.5 && E.lengthFactor(130,100)===2.5);
  const last=duration=>{
    const pcm=new Int16Array(E.renderMix(day([{...event(0),duration}],{length:'20'})).buffer,44);
    let i=pcm.length-1;while(!pcm[i])i--;return i/22050;
  };
  assert.ok(last(.4)<.41 && last(2.5)>last(.4)*3);
});
test('high notes leave out overtones the sample rate cannot hold',()=>{
  // MIDI 108 is 4186 Hz: a square wave's third harmonic would fold back to 9,492 Hz.
  const pcm=new Int16Array(E.renderMix(day([{...event(0,108),voice:'chip'}],{length:'10'})).buffer,44);
  const power=hz=>{let c=0,s=0;for(let i=300;i<2300;i++){c+=pcm[i]*Math.cos(2*Math.PI*hz*i/22050);s+=pcm[i]*Math.sin(2*Math.PI*hz*i/22050);}return Math.hypot(c,s);};
  assert.ok(power(9492)<power(4186)*.01);
});
