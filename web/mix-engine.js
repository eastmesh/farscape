// The shared, sample-free music engine: message voices, backing styles, Day Mix arrangement and rendering.
// It runs in the page, in the /day-mix.js worker and in Node. It never sees names or message text.
// Workers don't load compat.js, so keep this file to what Safari 15.0 has natively.
(function(root){
'use strict';
const clamp=(n,low,high,fallback)=>{
  const value=typeof n==='number'||(typeof n==='string'&&n.trim())?Number(n):NaN;
  return Number.isFinite(value)?Math.max(low,Math.min(high,value)):fallback;
};
const pick=(value,choices,fallback)=>Object.prototype.hasOwnProperty.call(choices,value)?value:fallback;

// tail: share of a live note's length before it has died away. decay: the same idea for offline rendering.
const VOICES={
  pluck:{label:'Pluck',wave:'triangle',attack:.012,decay:16,tail:.42,shift:0,gain:1},
  flute:{label:'Flute',wave:'sine',attack:.07,decay:7,tail:.95,shift:0,gain:1},
  glass:{label:'Glass',wave:'sine',attack:.012,decay:7,tail:.95,shift:12,gain:1},
  marimba:{label:'Marimba',partials:[1,0,0,.35,0,0,0,0,0,.08],attack:.004,decay:13,tail:.4,shift:0,gain:1},
  organ:{label:'Organ',partials:[1,.6,.35,.25,0,.12],attack:.02,decay:2.5,tail:.9,shift:0,gain:.7},
  chip:{label:'Chip',wave:'square',attack:.003,decay:11,tail:.35,shift:0,gain:.45},
  bass:{label:'Bass',partials:[1,.45,.2,.08],attack:.008,decay:6,tail:.7,shift:-24,gain:1.25},
  chime:{label:'Chime',partials:[1,0,.3,0,.18,0,0,.1],attack:.004,decay:5,tail:.98,shift:12,gain:.75}
};
const KEYS=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
// Message notes start in C minor pentatonic. "original" only moves them to the key.
const SCALES={
  original:{label:'As played (minor pentatonic)',steps:null,parent:'minor'},
  major5:{label:'Major pentatonic',steps:[0,2,4,7,9],parent:'major'},
  minor:{label:'Natural minor',steps:[0,2,3,5,7,8,10],parent:'minor'},
  major:{label:'Major',steps:[0,2,4,5,7,9,11],parent:'major'},
  dorian:{label:'Dorian',steps:[0,2,3,5,7,9,10],parent:'dorian'},
  blues:{label:'Blues',steps:[0,3,5,6,7,10],parent:'minor'}
};
const PARENT={minor:[0,2,3,5,7,8,10],major:[0,2,4,5,7,9,11],dorian:[0,2,3,5,7,9,10]};
const keyShift=key=>key>6?key-12:key;
function fit(midi,key=0,scale='original'){
  const moved=midi+keyShift(key),steps=(SCALES[scale]||SCALES.original).steps;
  if(!steps)return moved;
  let best=moved,distance=Infinity;
  for(let note=moved-6;note<=moved+6;note++){
    if(!steps.includes((((note-key)%12)+12)%12))continue;
    if(Math.abs(note-moved)<distance){best=note;distance=Math.abs(note-moved);}
  }
  return best;
}

// Sixteen steps per bar. Drums: x loud, o medium, - ghost. Pitches: a digit is a chord tone, c the whole chord.
const PARTS={pad:'Pad',keys:'Keys',bass:'Bass',drums:'Drums',hats:'Hats',lead:'Lead'};
const STYLES={
  night:{label:'Night Relay',about:'Slow, glassy and warm',bpm:72,swing:20,progs:[[0,5,2,6],[0,3,5,4],[0,2,3,5]],
    kick:'x.......x.......',snare:'....-.......o...',hat:'..-...-...-...-.',bass:'0.......2.....0.',keys:'2...3...1.....2.',voice:'glass',lead:.14},
  lofi:{label:'Lo-Fi Desk',about:'Dusty swing and soft chords',bpm:82,swing:60,progs:[[3,4,0,5],[0,5,3,4],[5,3,0,4]],
    kick:'x.....-.x.x.....',snare:'....x..-....x...',hat:'o.-.o.-.o.-.o.--',bass:'0.....0.2..0....',keys:'c.....c...c.....',voice:'marimba',lead:.12},
  pulse:{label:'Packet Pulse',about:'Four on the floor',bpm:118,swing:0,progs:[[0,5,2,6],[0,0,3,4],[0,6,5,4]],
    kick:'x...x...x...x...',snare:'....o.......o...',hat:'..x...x...x...x.',bass:'..0...0...0..00.',keys:'0..1..2..1..2...',voice:'pluck',lead:.16},
  drive:{label:'Night Drive',about:'Rolling synth bass and arpeggios',bpm:100,swing:0,progs:[[0,5,2,6],[5,6,0,0],[0,2,6,3]],
    kick:'x.......x.......',snare:'....x.......x...',hat:'x.-.x.-.x.-.x.-.',bass:'0.0.0.0.0.0.0.3.',keys:'0123210301232101',voice:'chip',lead:.12},
  dub:{label:'Dub Repeater',about:'Heavy bass, off-beat chords',bpm:70,swing:35,progs:[[0,0,3,3],[0,3,0,4],[0,0,5,4]],
    kick:'........x.......',snare:'........x......-',hat:'o-..o-..o-..o-o.',bass:'0..02...0.1.2...',keys:'....c.......c...',voice:'organ',lead:.07},
  drift:{label:'Ionosphere',about:'Beatless, wide and quiet',bpm:60,swing:0,progs:[[0,3,5,2],[0,5,3,0],[0,2,5,3]],
    kick:'................',snare:'................',hat:'-.......-.......',bass:'0...............',keys:'0.....2.....3...',voice:'chime',lead:.09},
  island:{label:'Island Hop',about:'Bright, syncopated marimba',bpm:108,swing:15,progs:[[0,3,4,3],[0,5,3,4],[0,4,3,4]],
    kick:'x...x...x...x...',snare:'...o..o....o..o.',hat:'x.-.x.-.x.-.x.-.',bass:'0.....2.3.....2.',keys:'0.2.3..2..3.2.1.',voice:'marimba',lead:.13},
  chip:{label:'8-Bit Beacon',about:'Quick arcade arpeggios',bpm:132,swing:0,progs:[[0,5,6,0],[0,3,5,4],[0,6,5,6]],
    kick:'x.....x.x.......',snare:'....x.......x..o',hat:'x.x.x.x.x.x.x.x.',bass:'0.0.3.0.0.0.3.2.',keys:'0123012301230123',voice:'chip',lead:.2},
  storm:{label:'Storm Front',about:'Fast broken beats over long chords',bpm:164,swing:0,progs:[[0,0,5,5],[0,0,3,5],[0,0,6,5]],
    kick:'x.x.......x.....',snare:'....x..-.-..x..-',hat:'x.x.x.x.x.x.x.x.',bass:'0.........0..2..',keys:'0.......2...3...',voice:'glass',lead:.08}
};
function recipe(raw){
  const value=raw&&typeof raw==='object'?raw:{},style=pick(value.style,STYLES,'night'),parts={};
  for(const part of Object.keys(PARTS))parts[part]=Math.round(clamp(value.parts?.[part],0,100,80));
  return {style,key:Math.round(clamp(value.key,0,11,0)),scale:pick(value.scale,SCALES,'original'),
    swing:Math.round(clamp(value.swing,0,100,STYLES[style].swing)),energy:Math.round(clamp(value.energy,0,100,100)),
    variation:Math.round(clamp(value.variation,1,999,1)),parts,
    withPlayback:value.withPlayback===true,withLive:value.withLive===true,fitNotes:value.fitNotes!==false};
}
function random(seed){
  let a=seed>>>0;
  return ()=>{
    a=(a+0x6D2B79F5)>>>0;
    let t=Math.imul(a^(a>>>15),1|a);
    t=(t+Math.imul(t^(t>>>7),61|t))^t;
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}
// Odd sixteenths arrive late. At 100% they land on the last third of the eighth note.
function swung(beat,swing){
  const step=beat*4,index=Math.round(step);
  return Math.abs(step-index)<1e-6 && Math.abs(index)%2===1?beat+swing/100/12:beat;
}
const LOOP_BARS=8;
// Parts join one by one as energy rises from 0 to 1.
const ENTRY={pad:0,keys:.15,bass:.3,drums:.45,hats:.55,lead:.7};
const VELOCITY={x:1,o:.65,'-':.35};
function barEvents(plan,index,energy=plan.energy/100){
  const style=STYLES[plan.style],at=index%LOOP_BARS,events=[];
  const parent=PARENT[SCALES[plan.scale].parent],major=SCALES[plan.scale].parent==='major';
  const rnd=random(plan.variation*7919+at*104729);
  let degree=style.progs[plan.variation%style.progs.length][at%4];
  // Swap the diminished chord of each mode for a steadier neighbour.
  if(major && degree===6)degree=4;
  if(SCALES[plan.scale].parent==='dorian' && degree===5)degree=3;
  const pitch=(base,step)=>base+keyShift(plan.key)+parent[step%7]+12*Math.floor(step/7);
  const chord=[degree,degree+2,degree+4,degree+7];
  const push=(part,beat,fields)=>{
    // Enter smoothly over a small span of energy instead of clicking in.
    const level=(plan.parts[part]/100)*Math.max(0,Math.min(1,(energy-ENTRY[part])/.12+(part==='pad'?1:0)))*(fields.level??1);
    if(level>0)events.push({part,beat:swung(beat,plan.swing),beats:.25,...fields,level});
  };
  function melodic(part,pattern,base,voice){
    for(let i=0;i<16;i++){
      const mark=pattern[i];
      // Every random draw happens whatever the settings, so one part's level never changes another part.
      const skip=rnd(),swap=rnd();
      if(mark==='.')continue;
      if(part==='keys' && i%4 && skip<.18)continue;
      let next=i+1;
      while(next<16 && pattern[next]==='.')next++;
      const beats=Math.min(part==='bass'?1.5:2,(next-i)/4);
      const tones=mark==='c'?chord.slice(0,3):[chord[(Number(mark)+(part==='keys'&&swap<.15?1:0))%4]];
      for(const step of tones)push(part,i/4,{midi:pitch(base,step),voice,beats,level:mark==='c'?.6:1});
    }
  }
  for(const step of chord.slice(0,3))push('pad',0,{midi:pitch(48,step),voice:'pad',beats:4});
  melodic('keys',style.keys,60,style.voice);
  melodic('bass',style.bass,36,'low');
  const fill=at===LOOP_BARS-1;
  for(let i=0;i<16;i++){
    const ghost=rnd(),hat=rnd();
    if(style.kick[i]!=='.')push('drums',i/4,{voice:'kick',level:VELOCITY[style.kick[i]]});
    if(style.snare[i]!=='.')push('drums',i/4,{voice:'snare',level:VELOCITY[style.snare[i]]});
    else if(fill && i>11 && ghost<.6 && /x/.test(style.kick))push('drums',i/4,{voice:'snare',level:.45});
    if(style.hat[i]!=='.')push('hats',i/4,{voice:'hat',level:VELOCITY[style.hat[i]]*(.8+.2*hat)});
  }
  const five=major?[0,1,2,4,5]:[0,2,3,4,6];
  for(let i=0;i<16;i+=2){
    const play=rnd(),note=rnd(),length=rnd();
    if(play<style.lead)push('lead',i/4,{midi:pitch(72,five[Math.floor(note*5)]),voice:'flute',beats:length<.5?.5:1});
  }
  return events;
}

const SIZE=4096,tables=new Map();
// Leave out harmonics above what the sample rate can hold. They fold back as a harsh buzz.
function wave(voice,{wave:type,partials},step){
  const limit=Math.min(12,Math.max(1,Math.floor(SIZE*.45/step))),name=voice+':'+limit;
  if(tables.has(name))return tables.get(name);
  const harmonics=(partials||(type==='triangle'?Array.from({length:12},(_,i)=>i%2?0:(i%4?-1:1)*.81/((i+1)*(i+1))):
    type==='square'?Array.from({length:9},(_,i)=>i%2?0:1/(i+1)):[1])).slice(0,limit);
  const table=new Float32Array(SIZE+1);
  let peak=0;
  for(let i=0;i<=SIZE;i++){
    let value=0;
    for(let h=0;h<harmonics.length;h++)if(harmonics[h])value+=harmonics[h]*Math.sin(2*Math.PI*(h+1)*i/SIZE);
    table[i]=value;peak=Math.max(peak,Math.abs(value));
  }
  for(let i=0;i<=SIZE;i++)table[i]/=peak;
  tables.set(name,table);
  return table;
}
const BACKING_VOICES={
  pad:{partials:[1,.32,.18,.06],attack:.35,decay:.25,release:.6,gain:.075},
  low:{partials:[1,.4,.14],attack:.01,decay:1.6,release:.08,gain:.26}
};
// Add one pitched note. Loops wrap their tails round to the start, so the seam is silent.
function addNote(out,start,midi,voice,seconds,level,rate,wrap){
  const own=BACKING_VOICES[voice],shape=own||VOICES[voice];
  const release=own?own.release:.12,length=Math.floor((seconds+release)*rate);
  const step=SIZE*440*Math.pow(2,(midi-69)/12)/rate,table=wave(own?'backing-'+voice:voice,shape,step);
  let phase=0;
  for(let j=0;j<length;j++){
    let i=start+j;
    if(i>=out.length){if(!wrap)break;i%=out.length;}
    const t=j/rate,whole=phase|0,value=table[whole]+(table[whole+1]-table[whole])*(phase-whole);
    out[i]+=value*level*shape.gain*Math.min(1,t/shape.attack,(length-j)/(release*rate))*Math.exp(-t*(own?shape.decay:shape.decay*.6));
    phase+=step;
    while(phase>=SIZE)phase-=SIZE;
  }
}
function addDrum(out,start,voice,level,rate,wrap,noise){
  const length=Math.floor(rate*(voice==='kick'?.34:voice==='snare'?.22:.07));
  let phase=0,last=0;
  for(let j=0;j<length;j++){
    let i=start+j;
    if(i>=out.length){if(!wrap)break;i%=out.length;}
    const t=j/rate,end=Math.min(1,(length-j)/(rate*.01));
    let value;
    if(voice==='kick'){
      phase+=2*Math.PI*(46+115*Math.exp(-t*32))/rate;
      value=Math.sin(phase)*Math.exp(-t*10)*Math.min(1,t/.002)*.5;
    }else{
      const white=noise()*2-1,high=white-last;last=white;
      value=voice==='snare'?(high*.09+Math.sin(2*Math.PI*185*t)*.13*Math.exp(-t*18))*Math.exp(-t*17):high*.055*Math.exp(-t*55);
    }
    out[i]+=value*level*end;
  }
}
function addBar(out,at,bpm,events,rate,wrap,seed){
  const beat=60/bpm,noise=random(seed);
  for(const event of events){
    const start=Math.round((at+event.beat*beat)*rate);
    if(event.midi===undefined)addDrum(out,start,event.voice,event.level,rate,wrap,noise);
    else addNote(out,start,event.midi,event.voice,event.beats*beat*.95,event.level*(BACKING_VOICES[event.voice]?1:.075),rate,wrap);
  }
}
// The live and playback backing: a seamless eight-bar loop.
function renderLoop({recipe:raw,bpm,rate}){
  const plan=recipe(raw),speed=clamp(bpm,40,240,96),hz=clamp(rate,8000,48000,44100),bar=240/speed;
  const samples=new Float32Array(Math.round(LOOP_BARS*bar*hz));
  for(let i=0;i<LOOP_BARS;i++)addBar(samples,i*bar,speed,barEvents(plan,i),hz,true,plan.variation*31+i);
  soften(samples);
  return {samples,rate:hz,bars:LOOP_BARS};
}
function soften(samples){
  let peak=0;
  for(let i=0;i<samples.length;i++)peak=Math.max(peak,Math.abs(samples[i]));
  if(peak>.95)for(let i=0;i<samples.length;i++)samples[i]*=.95/peak;
}

const SNAPS={off:0,'1/4':1,'1/8':.5,'1/8T':1/3,'1/16':.25};
const MIX_DEFAULTS={length:'240',bpm:96,wholeBars:false,snap:'off',swing:0,deadAir:0,gapMinutes:10,reverse:false,
  key:0,scale:'original',noteLength:1,lengthEffect:0,voices:8,echo:0,space:0,warmth:0,crackle:0,loud:false,
  backing:'none',backingLevel:60,build:true,duck:true,intro:0};
const MOODS={
  field:{label:'Field recording',about:'Untouched timing, nothing added',set:{}},
  night:{label:'Night Relay',about:'Slow glow after dark',set:{bpm:72,wholeBars:true,snap:'1/8',swing:20,deadAir:85,echo:35,space:45,warmth:35,noteLength:1.5,lengthEffect:50,loud:true,backing:'night',backingLevel:60,intro:2}},
  lofi:{label:'Lo-Fi Desk',about:'Swung, soft and warm',set:{bpm:82,wholeBars:true,snap:'1/16',swing:60,deadAir:90,echo:15,space:20,warmth:60,loud:true,backing:'lofi',backingLevel:65,intro:2}},
  rave:{label:'Packet Rave',about:'Locked to the kick',set:{bpm:128,wholeBars:true,snap:'1/16',deadAir:100,gapMinutes:5,echo:30,space:10,noteLength:.6,voices:12,loud:true,backing:'pulse',backingLevel:75,intro:4}},
  drive:{label:'Night Drive',about:'Neon arpeggios',set:{bpm:100,wholeBars:true,snap:'1/8',deadAir:95,key:9,echo:40,space:30,loud:true,backing:'drive',backingLevel:60,intro:4}},
  dub:{label:'Dub Repeater',about:'Every packet echoes',set:{bpm:70,wholeBars:true,snap:'1/8',swing:35,deadAir:90,key:7,echo:80,space:45,warmth:30,noteLength:.7,loud:true,backing:'dub',backingLevel:70,intro:2}},
  drift:{label:'Ionosphere',about:'Long, weightless tones',set:{bpm:60,deadAir:60,gapMinutes:30,noteLength:2,lengthEffect:80,voices:16,space:85,echo:25,warmth:25,loud:true,backing:'drift',backingLevel:70,intro:1}},
  island:{label:'Sunny Mesh',about:'Major key and marimba',set:{bpm:108,wholeBars:true,snap:'1/16',swing:15,deadAir:95,key:5,scale:'major5',echo:15,space:20,noteLength:.7,loud:true,backing:'island',backingLevel:65,intro:2}},
  arcade:{label:'8-Bit Beacon',about:'Arcade speed run',set:{bpm:132,wholeBars:true,snap:'1/16',deadAir:100,gapMinutes:2,key:4,noteLength:.35,voices:12,loud:true,backing:'chip',backingLevel:60,intro:2}},
  rewind:{label:'Rewind',about:'The day, backwards',set:{bpm:80,snap:'1/8T',deadAir:80,reverse:true,scale:'dorian',echo:55,space:60,noteLength:1.5,loud:true,backing:'night',backingLevel:45,intro:1}}
};
const LENGTHS={'30':'30 seconds','60':'1 minute','120':'2 minutes','180':'3 minutes','240':'4 minutes','360':'6 minutes','480':'8 minutes','600':'10 minutes'};
function mixSettings(raw){
  const v=raw&&typeof raw==='object'?raw:{},d=MIX_DEFAULTS,n=(name,low,high)=>Math.round(clamp(v[name],low,high,d[name]));
  const bool=name=>typeof v[name]==='boolean'?v[name]:d[name];
  const length=v.length==='auto'?'auto':String(Math.round(clamp(v.length,10,600,240)));
  return {length,bpm:n('bpm',40,200),wholeBars:bool('wholeBars'),snap:pick(v.snap,SNAPS,d.snap),swing:n('swing',0,100),
    deadAir:n('deadAir',0,100),gapMinutes:n('gapMinutes',1,120),reverse:bool('reverse'),key:n('key',0,11),
    scale:pick(v.scale,SCALES,d.scale),noteLength:clamp(v.noteLength,.2,4,d.noteLength),lengthEffect:n('lengthEffect',0,100),voices:n('voices',1,24),
    echo:n('echo',0,100),space:n('space',0,100),warmth:n('warmth',0,100),crackle:n('crackle',0,100),loud:bool('loud'),
    backing:v.backing==='mixer'||v.backing==='strudel'?v.backing:pick(v.backing,STYLES,'none'),backingLevel:n('backingLevel',0,100),
    build:bool('build'),duck:bool('duck'),intro:n('intro',0,8)};
}
// Places a day's messages in the finished track. The dialog draws from this; the worker renders from it.
function arrange({events,from,to,trim,settings}){
  if(!(to>from))throw Error('Invalid time range.');
  const s=mixSettings(settings),beat=60/s.bpm,bar=4*beat;
  const list=events.filter(e=>e.time>=from && e.time<to && e.level>0).sort((a,b)=>a.time-b.time);
  if(!list.length)throw Error('No eligible incoming messages for this date.');
  if(trim){from=list[0].time;to=list[list.length-1].time;}
  // Squeeze only the part of each gap beyond the limit, so the rhythm of a conversation survives.
  const limit=s.gapMinutes*60,squeeze=1-s.deadAir/100;
  const source=[from],warped=[0];
  for(const time of [...list.map(e=>e.time),to]){
    const gap=time-source[source.length-1];
    source.push(time);
    warped.push(warped[warped.length-1]+(gap>limit?limit+(gap-limit)*squeeze:gap));
  }
  const span=warped[warped.length-1];
  let seconds=s.length==='auto'?Math.max(15,Math.min(600,list.length*beat+2*s.intro*bar)):Number(s.length);
  if(s.wholeBars)seconds=Math.max(1,Math.min(Math.floor(600/bar),Math.round(seconds/bar)))*bar;
  // Leave the last note room to finish. Strudel sounds bring their own release.
  const longest=list.reduce((most,e)=>Math.max(most,e.sound!==undefined||e.part!==undefined?2.5:Math.min(6,s.noteLength*(e.duration||1))),1);
  const tail=Math.min(seconds/2,longest);
  // Leave room for messages even when a short track has a long intro.
  const intro=Math.min(s.backing==='none'?0:s.intro*bar,seconds/4);
  const start=s.snap==='off'?intro:Math.ceil(intro/beat-1e-6)*beat,room=Math.max(0,seconds-tail-start-(intro?intro/2:0));
  const place=at=>start+(span?(s.reverse?span-at:at)/span:0)*room;
  const step=SNAPS[s.snap]*beat;
  let notes=list.map((event,i)=>{
    let at=place(warped[i+1]);
    if(step){
      let index=Math.round(at/step);
      while(index>0 && index*step>seconds-tail)index--;
      at=swung(index*SNAPS[s.snap],s.swing)*beat;
    }
    return {...event,at:Math.min(at,seconds-tail),midi:event.fixed?event.midi:fit(event.midi,s.key,s.scale)};
  });
  if(s.reverse)notes=notes.reverse();
  notes.sort((a,b)=>a.at-b.at);
  return {settings:s,seconds,bar,beat,start,notes,removed:to-from-span,span:to-from,
    // Which moment of the day is playing at this second of the track.
    sourceAt(second){
      let at=room?Math.max(0,Math.min(1,(second-start)/room))*span:0;
      if(s.reverse)at=span-at;
      let i=1;
      while(i<warped.length-1 && warped[i]<at)i++;
      const width=warped[i]-warped[i-1];
      return source[i-1]+(width?(at-warped[i-1])/width:0)*(source[i]-source[i-1]);
    }};
}
// How full each bar is, from 0 to 1, smoothed so the backing swells rather than flickers.
function barEnergy(mix){
  const bars=Math.ceil(mix.seconds/mix.bar-1e-6),counts=new Array(bars).fill(0),s=mix.settings;
  for(const note of mix.notes)counts[Math.min(bars-1,Math.floor(note.at/mix.bar))]++;
  const smooth=counts.map((_,i)=>((counts[i-1]||0)+2*counts[i]+(counts[i+1]||0))/4),top=Math.max(...smooth);
  return smooth.map((n,i)=>{
    const edge=Math.min(1,(i+1)/(s.intro+1),(bars-i)/(s.intro/2+1));
    return (s.build?.3+.7*Math.sqrt(n/top):1)*edge;
  });
}
function renderMix(plan){
  const mix=arrange(plan),s=mix.settings,rate=22050,count=Math.round(mix.seconds*rate);
  const samples=new Float32Array(count),hits=[];
  let active=[];
  let played=0;
  const turns=new Map(),lifts=(plan.sounds||[]).map(cycles=>peakOf(cycles,.18));
  for(const {at:time,midi,voice,level,sound,part=sound,bend=0,duration=1} of mix.notes){
    const at=Math.floor(time*rate);
    const length=Math.max(.05,Math.min(mix.seconds/2,6,s.noteLength*duration)),hold=Math.floor(length*rate);
    active=active.filter(end=>end>at);
    if(active.length>=s.voices)continue;
    active.push(at+hold);
    hits.push(at);
    played++;
    if(plan.sounds?.[sound]?.length){
      // A Strudel sound: like a live track, each message plays the next cycle.
      const cycles=plan.sounds[sound],turn=turns.get(part)||0,cycle=cycles[turn%cycles.length],rise=Math.pow(2,bend/12);
      turns.set(part,turn+1);
      for(let j=0,from=0;from<cycle.length-1 && at+j<count;j++,from+=rise){
        const whole=from|0;
        samples[at+j]+=(cycle[whole]+(cycle[whole+1]-cycle[whole])*(from-whole))*level*lifts[sound];
      }
      continue;
    }
    const shape=VOICES[voice]||VOICES.pluck;
    const step=SIZE*440*Math.pow(2,(midi-69)/12)/rate,table=wave(VOICES[voice]?voice:'pluck',shape,step),loud=level*.18*shape.gain;
    let phase=0;
    for(let j=0;j<hold && at+j<count;j++){
      const t=j/rate,whole=phase|0;
      samples[at+j]+=(table[whole]+(table[whole+1]-table[whole])*(phase-whole))*loud*
        Math.min(1,t/shape.attack,(hold-j)/rate*40)*Math.exp(-t*shape.decay/length);
      phase+=step;
      while(phase>=SIZE)phase-=SIZE;
    }
  }
  if(s.echo){
    const delay=Math.round(mix.beat*.75*rate),feedback=s.echo/100*.62;
    for(let i=delay;i<count;i++)samples[i]+=samples[i-delay]*feedback;
  }
  if(s.space)reverb(samples,s.space/100,rate);
  const hasBacking=s.backing==='strudel'?!!plan.backingLoop?.length:!!plan.backing && s.backing!=='none';
  if(hasBacking && s.backingLevel){
    const bed=new Float32Array(count),energy=barEnergy(mix);
    if(s.backing==='strudel'){
      const size=LOOP_BARS*mix.bar*rate,bar=mix.bar*rate,lift=peakOf([plan.backingLoop],.6);
      for(let i=0;i<count;i++){
        const place=Math.max(0,Math.min(energy.length-1,i/bar-.5)),low=Math.floor(place),high=Math.min(energy.length-1,low+1);
        bed[i]=(plan.backingLoop[Math.floor(i-Math.floor(i/size)*size)]||0)*lift*(energy[low]+(energy[high]-energy[low])*(place-low));
      }
    }
    const style=recipe({...plan.backing,key:s.key,scale:s.scale,swing:s.swing});
    if(s.backing!=='strudel')energy.forEach((amount,i)=>addBar(bed,i*mix.bar,s.bpm,barEvents(style,i,amount*style.energy/100),rate,false,style.variation*31+i));
    const level=s.backingLevel/100;
    let target=1,dip=1,next=0;
    const recover=1-Math.exp(-1/(rate*.18)),glide=1-Math.exp(-1/(rate*.012));
    // Ease into each dip a little before the note. An instant change of level is heard as a click.
    const ahead=Math.round(rate*.025);
    for(let i=0;i<count;i++){
      if(next<hits.length && hits[next]-ahead<=i){while(next<hits.length && hits[next]-ahead<=i)next++;if(s.duck)target=.55;}
      target+=(1-target)*recover;
      dip+=(target-dip)*glide;
      samples[i]+=bed[i]*level*dip;
    }
  }
  if(s.crackle){
    const rnd=random(9001);
    let dust=0;
    for(let i=0;i<count;i++){
      if(rnd()<9/rate)dust=(rnd()-.5)*.3;
      samples[i]+=(dust+(rnd()-.5)*.008)*s.crackle/100;
      dust*=.72;
    }
  }
  if(s.warmth){
    const cut=1-Math.exp(-2*Math.PI*(9000*Math.pow(.13,s.warmth/100))/rate);
    let low=0;
    for(let i=0;i<count;i++){low+=(samples[i]-low)*cut;samples[i]=low;}
  }
  // Effects can still be ringing at the end.
  if(s.echo||s.space||s.crackle||hasBacking||plan.sounds){
    const fade=Math.min(count,Math.round(rate*1.2));
    for(let i=0;i<fade;i++)samples[count-1-i]*=i/fade;
  }
  return {buffer:wav(samples,rate,s.loud),played,skipped:mix.notes.length-played,seconds:mix.seconds};
}
// Programs differ widely in gain. Bring each one's loudest moment to the same level, keeping its own dynamics.
function peakOf(cycles,wanted){
  let peak=0;
  for(const cycle of cycles)for(let i=0;i<cycle.length;i++)peak=Math.max(peak,Math.abs(cycle[i]));
  return peak>1e-4?wanted/peak:0;
}
function reverb(samples,amount,rate){
  const count=samples.length,wet=new Float32Array(count);
  for(const time of [.0297,.0371,.0411,.0437]){
    const size=Math.round(time*rate),line=new Float32Array(size),gain=.72+.17*amount;
    let low=0;
    for(let i=0,p=0;i<count;i++){
      const old=line[p];
      low+=(old-low)*.6;
      line[p]=samples[i]+low*gain;
      wet[i]+=old*.25;
      if(++p===size)p=0;
    }
  }
  for(const time of [.005,.0017]){
    const size=Math.round(time*rate),line=new Float32Array(size);
    for(let i=0,p=0;i<count;i++){
      const old=line[p],input=wet[i];
      line[p]=input+old*.7;
      wet[i]=old-input*.7;
      if(++p===size)p=0;
    }
  }
  for(let i=0;i<count;i++)samples[i]+=wet[i]*amount*.8;
}
function wav(samples,rate,loud=false){
  const count=samples.length,buffer=new ArrayBuffer(44+count*2),view=new DataView(buffer);
  function text(at,s){for(let i=0;i<s.length;i++)view.setUint8(at+i,s.charCodeAt(i));}
  function u32(at,v){view.setUint32(at,v,true);}
  text(0,'RIFF');u32(4,buffer.byteLength-8);text(8,'WAVEfmt ');u32(16,16);
  view.setUint16(20,1,true);view.setUint16(22,1,true);
  u32(24,rate);u32(28,rate*2);view.setUint16(32,2,true);view.setUint16(34,16,true);
  text(36,'data');u32(40,count*2);
  let peak=0;
  for(let i=0;i<count;i++)peak=Math.max(peak,Math.abs(samples[i]));
  const scale=32767/(loud?Math.max(.05,peak)/.94:Math.max(1,peak));
  for(let i=0;i<count;i++)view.setInt16(44+i*2,Math.round(samples[i]*scale),true);
  return buffer;
}

// The same eight bars written as plain Strudel code, for editing or for strudel.cc.
function toStrudel(raw,bpm){
  const plan=recipe(raw),bars=Array.from({length:LOOP_BARS},(_,i)=>barEvents({...plan,swing:0},i));
  const sound={pad:'.s("triangle").lpf(900).attack(.35).release(.6)',low:'.s("triangle").lpf(420).release(.08)',
    glass:'.s("sine").decay(.5).sustain(0)',flute:'.s("sine").attack(.05).release(.2)',pluck:'.s("triangle").decay(.2).sustain(0)',
    marimba:'.s("sine").fm(.6).fmh(4).decay(.25).sustain(0)',organ:'.s("sine").fm(.5).fmh(2).release(.1)',
    chip:'.s("square").lpf(2600).decay(.12).sustain(0)',chime:'.s("sine").fm(1).fmh(3).decay(.9).sustain(0)',
    kick:'.decay(.3).sustain(0)',snare:'.hpf(1200).decay(.12).sustain(0)',hat:'.hpf(7000).decay(.04).sustain(0)'};
  const base={pad:.12,low:.3,kick:.6,snare:.16,hat:.08};
  const lines=[];
  const swing=plan.swing?'.swingBy('+(plan.swing/300).toFixed(3)+', 8)':'';
  for(const voice of ['pad','low',STYLES[plan.style].voice,'flute','kick','snare','hat']){
    const drum=['kick','snare','hat'].includes(voice);
    let part,level=0;
    const cycles=bars.map(events=>{
      const slots=new Map();
      for(const event of events)if(event.voice===voice){
        const at=Math.round(event.beat*4);
        if(!slots.has(at))slots.set(at,{notes:[],length:Math.max(1,Math.round(event.beats*4))});
        slots.get(at).notes.push(event.midi);
        part=event.part;level=Math.max(level,event.level);
      }
      const words=[];
      for(let i=0;i<16;){
        const slot=slots.get(i);
        let next=i+1;
        while(next<16 && !slots.has(next))next++;
        const length=slot?(drum?1:Math.min(slot.length,next-i)):next-i;
        const word=!slot?'~':drum?(voice==='kick'?'sbd':'white'):slot.notes.length>1?'['+slot.notes.join(',')+']':String(slot.notes[0]);
        words.push(word+(length>1?'@'+length:''));
        i+=length;
      }
      return words.join(' ');
    });
    if(!part)continue;
    const same=cycles.every(cycle=>cycle===cycles[0]);
    const code='"'+(same?cycles[0]:'<\n    '+cycles.map(cycle=>'['+cycle+']').join('\n    ')+'\n  >').replace(/\n/g,same?' ':'\n')+'"';
    lines.push('  // '+PARTS[part]+(drum?' · '+voice:'')+'\n  '+(drum?'s':'note')+'('+(same?code:'`'+code.slice(1,-1)+'`')+')'+
      sound[voice]+'.gain('+((base[voice]||.13)*level).toFixed(3)+')'+swing);
  }
  return '// '+STYLES[plan.style].label+' · variation '+plan.variation+' · made with Farscape\nsetcpm('+clamp(bpm,40,240,96)+'/4)\n'+
    (lines.length?'stack(\n'+lines.join(',\n')+'\n)':'silence');
}
// How long a note plays for a message of this many characters. At full effect a word is brief and a full packet rings on.
const lengthFactor=(characters,effect)=>1+((.35+2.15*Math.min(1,Math.max(0,characters)/130))-1)*effect/100;
const api={lengthFactor,VOICES,KEYS,SCALES,STYLES,PARTS,SNAPS,MOODS,LENGTHS,MIX_DEFAULTS,LOOP_BARS,
  fit,recipe,barEvents,renderLoop,mixSettings,arrange,barEnergy,renderMix,wav,toStrudel};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
if(root)root.MixEngine=api;
})(typeof self!=='undefined'?self:typeof window!=='undefined'?window:null);
