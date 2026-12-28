// User programs run only in opaque-origin frames. Never send chat text or identifiers.
window.TrackStudio=(()=>{
  'use strict';
  const sessions=new Map(), drafts=new Map();
  let settings={}, trackKey;
  // Portable synth-only examples. No radio data, samples or initialization code.
  // Every pattern sits in C minor, so any of them can play together. Avoid effects that need an
  // AudioWorklet (shape, crush, supersaw): browsers withhold it on plain LAN HTTP. Add new ones at the end.
  const presets=[
    ['track','Channels','Dewdrop','note("<76 83 79 74>").s("sine").attack(.004).decay(.14).sustain(0).release(.1).gain(.34)'],
    ['track','Channels','Copper wire','note("<50 57 55 62>").s("triangle").lpf(850).decay(.22).sustain(0).gain(.24)'],
    ['track','Direct messages','Twin sparks','note("<[72 79] [74 81] [69 76]> ~ ~ ~").s("sine").decay(.08).sustain(0).gain(.27)'],
    ['track','Direct messages','Soft beacon','note("<[60,67] [62,69] [55,64]> ~ ~ ~").s("triangle").attack(.05).release(.3).gain(.13)'],
    ['backing','Calm','Night ferry','note("<[48,55,64] [45,52,60] [41,48,57] [43,50,62]>").s("sine").attack(.35).release(.65).gain(.09)'],
    ['backing','Groove','Relay lights','note("<60 57 62 55> ~ 67 [~ 71] ~ 64 ~ 69").s("triangle").decay(.13).sustain(0).gain(.14)'],
    ['backing','Calm','Low tide','note("<36 41 38 43> ~ [~ 43] ~").s("triangle").lpf(330).attack(.02).release(.25).gain(.23)'],
    ['backing','Groove','Switchyard','stack(\n  note("36 ~ 36 [~ 43]").s("sine").decay(.16).sustain(0).gain(.24),\n  note("~ 78 ~ [81 74]").s("triangle").decay(.04).sustain(0).gain(.08)\n)'],
    ['track','Channels','Wooden steps','note("<[60 ~ 67 ~] [63 ~ 70 ~] [65 67 ~ ~] [58 ~ 65 ~]>").s("sine").fm(.7).fmh(4).decay(.16).sustain(0).gain(.3)'],
    ['track','Channels','Harbour bell','note("<67 70 72 65>").s("sine").fm(1.4).fmh(3.5).decay(1.1).sustain(0).release(.3).gain(.2)'],
    ['track','Channels','Pixel hop','note("<[60 67 72 ~] [63 70 75 ~] [58 65 70 ~]>").fast(2).mask("1 0").s("square").lpf(2400).decay(.06).sustain(0).gain(.13)'],
    ['track','Channels','Sub post','note("<36 39 34 41>").s("triangle").lpf(280).attack(.01).decay(.5).sustain(0).gain(.42)'],
    ['track','Channels','Glass ladder','note("<[72 75 79 84] [84 79 75 72] [70 74 77 82]>").s("sine").decay(.22).sustain(0).delay(.3).delaytime(.19).delayfeedback(.35).gain(.17)'],
    ['track','Channels','Tape organ','note("<[48,60,67] [46,58,65] [44,56,63]>").s("sine").fm(.4).fmh(2).attack(.03).decay(.7).sustain(.2).release(.2).gain(.13)'],
    ['track','Direct messages','Knock knock','note("60 60 ~ ~ ~ ~ ~ ~").s("triangle").lpf(700).decay(.09).sustain(0).gain(.4)'],
    ['track','Direct messages','Paper plane','note("<[67 72 75 79] [70 74 77 82]> ~").s("sine").attack(.01).decay(.12).sustain(0).gain(.24)'],
    ['track','Direct messages','Whisper','note("<79 84 82 77>").s("sine").vib(5).vibmod(.15).attack(.12).release(.5).gain(.14)'],
    ['track','Rooms','Campfire','note("<[60 63 67 63] [58 62 65 62] [56 60 63 60]>").s("triangle").lpf(1300).decay(.3).sustain(0).room(.3).gain(.2)'],
    ['track','Rooms','Long hall','note("<[60,67] [58,65] [63,70]>").s("sine").decay(.5).sustain(0).room(.7).roomsize(4).gain(.18)'],
    ['track','Rooms','Roundtable','note("<60 63 65 67 70 72 75>").s("sine").fm(.6).fmh(2).decay(.35).sustain(0).gain(.26)'],
    ['track','Alerts','Sonar','note("84 ~ ~ ~").s("sine").decay(.5).sustain(0).delay(.5).delaytime(.33).delayfeedback(.5).gain(.22)'],
    ['track','Alerts','Watchtower','note("[72 79]*2 ~").s("square").lpf(1500).decay(.08).sustain(0).gain(.13)'],
    ['track','Alerts','Radio static','stack(\n  s("pink ~ ~ ~").decay(.12).sustain(0).hpf(1800).gain(.16),\n  note("~ <67 72> ~ ~").s("sine").decay(.16).sustain(0).gain(.26)\n)'],
    ['track','Alerts','Lone drum','s("sbd ~ <~ sbd> ~").decay(.3).sustain(0).gain(.6)'],
    ['backing','Calm','Northern lights','setcpm(15)\nstack(\n  note("<[48,55,63,70] [44,56,60,67] [41,53,60,68] [43,55,62,70]>").s("triangle").lpf(sine.range(400,1200).slow(8)).attack(.8).release(1.5).gain(.09),\n  note("~ <84 79 87 82> ~ <75 ~ 72 77>").s("sine").decay(.8).sustain(0).delay(.5).delaytime(.75).delayfeedback(.5).gain(.07)\n)'],
    ['backing','Calm','Solar wind','setcpm(12)\nstack(\n  s("pink").lpf(sine.range(300,1400).slow(6)).attack(.8).release(.8).gain(.07),\n  note("<[36,43] [34,41] [32,39] [34,41]>").s("sine").attack(.6).release(1).gain(.2)\n)'],
    ['backing','Calm','Music box','setcpm(20)\nnote("<[72 79 75 79] [72 80 75 80] [77 84 80 84] [74 82 79 82]>").s("sine").fm(.8).fmh(4).decay(.7).sustain(0).room(.4).gain(.14)'],
    ['backing','Groove','Late desk','setcpm(82/4)\nstack(\n  note("<[53,60,63,68] [55,62,65,70] [48,55,58,63] [48,55,58,63]>").struct("x ~ ~ x ~ ~ x ~").s("triangle").lpf(900).decay(.4).sustain(0).gain(.12),\n  note("<41 43 36 36> ~ ~ <~ 43 ~ 39>").s("triangle").lpf(320).release(.1).gain(.3),\n  s("sbd ~ [~ sbd] ~").gain(.5),\n  s("~ white ~ white").hpf(1500).decay(.1).sustain(0).gain(.12),\n  s("white*8").hpf(7000).decay(.03).sustain(0).gain("[.05 .03]*4").swingBy(1/3,4)\n)'],
    ['backing','Groove','Dub mast','setcpm(70/4)\nstack(\n  note("<[36 ~ ~ 36 39 ~ ~ ~] [41 ~ ~ 41 43 ~ 39 ~]>").s("sine").release(.1).gain(.36),\n  note("~ <[60,63,67] [60,65,68]> ~ <[60,63,67] [60,65,68]>").s("square").lpf(1100).decay(.09).sustain(0).delay(.6).delaytime(.32).delayfeedback(.55).gain(.1),\n  s("~ ~ sbd ~").gain(.6),\n  s("~ white ~ white").hpf(6000).decay(.05).sustain(0).gain(.06)\n)'],
    ['backing','Groove','Kalimba walk','setcpm(26)\nstack(\n  note("<[60 67 63 70 60 72 67 63] [56 63 60 68 56 72 63 60]>").s("sine").fm(.7).fmh(4).decay(.25).sustain(0).gain(.18),\n  note("<36 32> ~ <43 39> ~").s("triangle").lpf(350).decay(.4).sustain(0).gain(.3)\n)'],
    ['backing','Groove','Three on eight','setcpm(28)\nstack(\n  note("<36 34 32 34>(3,8)").s("triangle").lpf(400).decay(.2).sustain(0).gain(.32),\n  note("<67 70 72 75>(5,8,2)").s("triangle").decay(.1).sustain(0).gain(.12),\n  s("white(7,16)").hpf(7000).decay(.03).sustain(0).gain(.05)\n)'],
    ['backing','Driving','Night express','setcpm(100/4)\nstack(\n  note("<36 32 34 39>*8").s("sawtooth").lpf(sine.range(300,900).slow(4)).decay(.13).sustain(0).gain(.17),\n  note("<[60 63 67 72]*2 [56 60 63 68]*2 [58 62 65 70]*2 [63 67 70 75]*2>").s("square").lpf(1800).decay(.08).sustain(0).delay(.3).delaytime(.225).gain(.06),\n  s("sbd*4").gain(.5),\n  s("~ white ~ white").hpf(1200).decay(.12).sustain(0).gain(.12)\n)'],
    ['backing','Driving','Packet storm','setcpm(120/4)\nstack(\n  s("sbd*4").gain(.55),\n  s("[~ white]*4").hpf(7000).decay(.04).sustain(0).gain(.09),\n  note("[~ 36 36 <36 39 34 43>]*4").s("sawtooth").lpf(500).decay(.1).sustain(0).gain(.16),\n  note("<[60,63,67] [60,63,68] [58,62,65] [58,63,67]>(3,8)").s("sawtooth").lpf(1300).decay(.15).sustain(0).gain(.05)\n)'],
    ['backing','Driving','Arcade relay','setcpm(132/4)\nstack(\n  note("<[60 63 67 72]*4 [56 60 63 68]*4 [58 62 65 70]*4 [55 59 62 67]*4>").s("square").lpf(3000).decay(.05).sustain(0).gain(.06),\n  note("<36 32 34 31>*4").s("triangle").decay(.15).sustain(0).gain(.28),\n  s("sbd ~ sbd ~").gain(.45)\n)'],
    ['backing','Driving','Broken antenna','setcpm(160/4)\nstack(\n  s("sbd ~ ~ ~ ~ sbd ~ ~").gain(.55),\n  s("~ ~ white ~ ~ [~ white] white ~").hpf(1300).decay(.09).sustain(0).gain(.12),\n  s("white*8").hpf(8000).decay(.02).sustain(0).gain(.05),\n  note("<[48,55,63] [44,51,60]>/2").s("triangle").lpf(1000).attack(.3).release(.6).gain(.1),\n  note("<36 ~ 32 ~>").s("sine").decay(1).sustain(0).gain(.35)\n)']
  ].map(([kind,group,name,source],i)=>({id:'builtin:'+i,kind,group,name,source}));
  // Fetch in the parent so opaque frames need no CORS access to the radio host.
  // Only the sandbox evaluates the runtime. Share one verified download per tab.
  let runtime;
  function localPlayer(){
    if(!runtime)runtime=Promise.all([
      dataUrl('/vendor/strudel/web-1.4.0.js',integrity),
      dataUrl('/vendor/strudel/soundfonts-1.4.0.js',fontIntegrity)
    ]).then(([main,fonts])=>page.replace('LOCAL_RUNTIME',()=>main).replace('LOCAL_SOUNDFONTS',()=>fonts))
      .catch(error=>{runtime=null;throw error;});
    return runtime;
  }
  async function dataUrl(path,integrity){
    const response=await fetch(path,{integrity});
    if(!response.ok)throw Error('Missing runtime');
    const blob=await response.blob();
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=()=>reject(reader.error);
      reader.onload=()=>resolve(reader.result);
      reader.readAsDataURL(blob);
    });
  }
  function runner(){
    const button=document.querySelector('button');
    const report=(kind,text)=>parent.postMessage({kind,text},'*');
    let program,loop,level,repl,pattern,cycle=0,ctx,playingReplay=false;
    // Each opaque player owns its graph. The pinned runtime exposes its final gain,
    // allowing faders and mute to affect long releases without altering pattern code.
    // The limiter keeps stacked notes below full scale, where they would crackle.
    let limiter,limited;
    function updateLevel(initial=false){
      const final=strudel.getSuperdoughAudioController().output.destinationGain;
      if(limited!==final){
        if(!limiter){
          const trim=ctx.createGain();
          trim.gain.value=.75;
          limiter=ctx.createDynamicsCompressor();
          limiter.threshold.value=-6;limiter.knee.value=6;limiter.ratio.value=12;limiter.attack.value=.002;limiter.release.value=.15;
          limiter.connect(trim);trim.connect(ctx.destination);
        }
        final.disconnect();final.connect(limiter);limited=final;
      }
      const gain=strudel.getSuperdoughAudioController().output.destinationGain.gain;
      if(initial)gain.value=level;
      else gain.setTargetAtTime(level,ctx.currentTime,.005);
    }
    // The scheduler swallows output errors, which left a silent loop marked as playing.
    const unavailable='A sound could not be downloaded.';
    let warned='',ready=false,library=false;
    function explain(error){
      const text=String(error?.message||error).slice(0,300);
      if(/failed to fetch|load failed|networkerror|decod/i.test(text))return unavailable;
      return /AudioWorklet/i.test(text)?'This pattern uses an effect that needs HTTPS (such as shape, crush, distort or supersaw). Open Farscape over HTTPS or remove the effect.':
        !library && /Is it loaded\?/.test(text)?text+' Tick the sample library option and load the code again.':text;
    }
    // The same sounds as strudel.cc. Only the lists load here. Each sound downloads when a pattern uses it.
    async function loadSamples(){
      library=true;
      const github='https://raw.githubusercontent.com/',dough=github+'felixroos/dough-samples/main/';
      // Later lists replace sounds of the same name, so the full Dirt-Samples folder comes before the standard kit.
      const lists=[
        ['Dirt-Samples',github+'tidalcycles/Dirt-Samples/master/strudel.json'],
        ['drum machines',dough+'tidal-drum-machines.json'],
        ['piano',dough+'piano.json'],
        ['orchestral (VCSL)',dough+'vcsl.json'],
        ['mridangam',dough+'mridangam.json'],
        ['drum kit',github+'tidalcycles/uzu-drumkit/main/strudel.json'],
        ['wavetables',github+'tidalcycles/uzu-wavetables/main/strudel.json'],
        ['drum machine short names',github+'todepond/samples/main/tidal-drum-machines-alias.json']
      ];
      const maps=await Promise.all(lists.map(async([,url])=>{
        try{
          const response=await fetch(url);
          return response.ok?await response.json():null;
        }catch{return null;}
      }));
      const aliases=maps.pop(),waves=maps[maps.length-1],vcsl=maps[3];
      if(vcsl){
        // Browsers reject GitHub's reply for paths with a comma, so take these from the host strudel.cc uses.
        vcsl._base='https://strudel.b-cdn.net/VCSL/';
        // Upstream left the first folder out of these paths.
        if(Array.isArray(vcsl.tom_mallet))vcsl.tom_mallet=vcsl.tom_mallet.map(file=>file.replace(/^Struck/,'Membranophones/Struck'));
      }
      // strudel.cc also names each digital wavetable on its own, such as wt_digital_echoes.
      for(const file of waves?.wt_digital||[])waves[file.replace(/^.*\/wt_(.*)\.wav$/,'wt_digital_$1')]=[file];
      // It writes mridangam_ta where this list has ta. Keep both.
      const drum=maps[4];
      for(const [name,files] of Object.entries(drum||{}))if(name!=='_base')drum['mridangam_'+name]=files;
      for(const map of maps)if(map)await strudel.samples(map);
      if(aliases)await strudel.aliasBank(aliases);
      strudelSoundfonts.registerSoundfonts();
      const missing=lists.filter((_,i)=>!(i<maps.length?maps[i]:aliases)).map(([name])=>name);
      if(missing.length)warn('Some sample lists could not be downloaded: '+missing.join(', ')+'. Check your connection and load the code again.');
    }
    // The runtime skips a sound that is still downloading when its turn comes. Fetch what the first cycles use beforehand.
    async function preload(pattern,cycles,pitch=0){
      const jobs=new Map();
      try{
        for(const hap of pattern.queryArc(0,cycles).filter(h=>h.hasOnset()).slice(0,1024)){
          hap.ensureObjectValue();
          const value={...hap.value};
          if(pitch)bend(value,pitch);
          if(typeof value.s!=='string')continue;
          if(value.bank)value.s=value.bank+'_'+value.s;
          const {type,samples,tables,fonts}=strudel.getSound(value.s)?.data||{};
          if(type==='sample'||type==='wavetable'){
            const {url}=strudel.getSampleInfo(value,samples||tables);
            // Wavetables have a private cache, so fill the browser's.
            if(url)jobs.set(url,[value.s,()=>samples?strudel.getSampleBuffer(value,samples)
              :fetch(url).then(response=>{if(!response.ok)throw Error();return response.arrayBuffer();})]);
          }else if(type==='soundfont'){
            const font=fonts[strudel.getSoundIndex(value.n,fonts.length)],midi=strudel.valueToMidi(value,48);
            jobs.set(font+midi,[value.s,()=>strudelSoundfonts.getFontPitch(font,midi,strudel.getAudioContext())]);
          }
        }
      }catch{return;} // Playing the pattern reports its own errors.
      if(!jobs.size)return;
      button.textContent='Loading sounds…';
      report('busy','');
      const failed=new Set();
      const downloads=Promise.all([...jobs.values()].map(([name,start])=>start().catch(()=>failed.add(name))));
      // Start anyway on a slow link. The rest join in as they arrive.
      await Promise.race([downloads,new Promise(resolve=>setTimeout(resolve,20000))]);
      if(failed.size)warn('Could not download: '+[...failed].join(', ')+'.');
    }
    function warn(error){
      const text=explain(error);
      // An earlier message may name the sound, so a general one must not replace it.
      if(text===warned||(warned&&text===unavailable))return;
      warned=text;
      if(ready)report('warning',text);
    }
    async function output(hap,time,cps){
      try{return await strudel.webaudioOutput(hap,time,cps);}catch(error){warn(error);}
    }
    // Patterns name notes as numbers or, after scale(), as text such as "Eb4".
    function bend(value,pitch){
      const note=typeof value.note==='string'?strudel.noteToMidi(value.note):value.note;
      if(typeof note==='number' && Number.isFinite(note))value.note=note+pitch;
      else if(typeof value.freq==='number')value.freq*=2**(pitch/12);
    }
    // Most instruments fade by decay or release, so a longer note has to stretch those as well.
    function stretch(value,amount){
      for(const field of ['decay','release'])if(typeof value[field]==='number')value[field]*=amount;
    }
    let clearing;
    function clearReplay(){
      if(!clearing)return;
      clearTimeout(clearing);clearing=0;
      strudel.getSuperdoughAudioController().reset();
      updateLevel(true);
    }
    // Render without a player button or a sound: separate cycles for an instrument, or one seamless loop.
    // With seconds, render just the start: a loop at its own tempo, or an instrument as if messages kept arriving.
    async function offline({program,samples,cycles,cps:tempo,pitch=0,duration=1,rate,seconds=0,loop=false}){
      const wrap=tempo>0;
      const repl=await initStrudel({audioContext:new OfflineAudioContext(2,128,rate)});
      strudel.registerZZFXSounds();
      if(samples)await loadSamples();
      const pattern=await repl.evaluate(program,false);
      if(!pattern)throw repl.state.evalError||Error('No pattern returned.');
      const own=Number(repl.scheduler.cps)||.5;
      const cps=wrap?tempo:loop?own:Math.max(.5,own),tail=wrap?3:2*Math.max(1,duration);
      const slot=wrap||seconds?1/cps:1/cps+tail;
      const total=Math.round((seconds?seconds+.02:cycles*slot+(wrap?tail:0))*rate);
      if(seconds)cycles=Math.ceil(seconds*cps);
      const out=new OfflineAudioContext(2,total,rate);
      strudel.setAudioContext(out);
      strudel.setSuperdoughAudioController(null);
      await strudel.initAudio();
      await preload(pattern,cycles,pitch);
      let problem='',count=0;
      for(let cycle=0;cycle<cycles;cycle++){
        for(const hap of pattern.queryArc(cycle,cycle+1).filter(h=>h.hasOnset()).slice(0,wrap||seconds?128:32)){
          hap.ensureObjectValue();
          const value={...hap.value};
          if(pitch)bend(value,pitch);
          if(duration!==1)stretch(value,duration);
          // Offline time starts at zero, and a few effects reach slightly back.
          const at=.02+cycle*slot+(Number(hap.whole.begin)-cycle)/cps;
          if(at*rate>=total)continue;
          try{await strudel.superdough(value,at,Number(hap.duration)*duration/cps,cps,Number(hap.whole.begin));count++;}
          catch(error){problem=explain(error);}
        }
      }
      if(!count)throw Error(problem||'This pattern has no notes in its first '+cycles+' cycles.');
      const audio=await out.startRendering(),left=audio.getChannelData(0),right=audio.getChannelData(1);
      const lead=Math.round(.02*rate),mono=new Float32Array(total-lead);
      for(let i=0;i<mono.length;i++)mono[i]=(left[i+lead]+right[i+lead])/2;
      const list=[];
      if(wrap){
        const size=Math.round(cycles*slot*rate),loop=mono.slice(0,size);
        for(let i=size;i<mono.length;i++)loop[i-size]+=mono[i]*Math.min(1,(mono.length-i)/rate);
        list.push(loop);
      }else if(seconds)list.push(mono);
      else for(let cycle=0;cycle<cycles;cycle++){
        let from=Math.round(cycle*slot*rate),to=Math.min(mono.length,Math.round((cycle+1)*slot*rate)-lead);
        const cut=to;
        while(to>from && Math.abs(mono[to-1])<.0002)to--;
        const part=mono.slice(from,to),fade=to===cut?Math.min(part.length,rate>>3):0;
        for(let i=0;i<fade;i++)part[part.length-1-i]*=i/fade;
        list.push(part);
      }
      parent.postMessage({kind:'rendered',list,problem},'*',list.map(part=>part.buffer));
    }
    function hit({preview=false,replay=false,replayCycle=0,delay=0,pitch=0,duration=1}={}){
      const cps=Math.max(0.5,Number(repl.scheduler.cps)||0.5);
      const now=ctx.currentTime+(preview ? .24 : Math.max(.04,delay||.08));
      const position=preview?0:replay?Math.max(0,Math.trunc(replayCycle)||0):cycle++;
      const events=pattern.queryArc(position,position+1).filter(h=>h.hasOnset()).slice(0,32);
      clearReplay();
      playingReplay=replay;
      for(const hap of events){
        const start=now+(Number(hap.whole.begin)-position)/cps;
        if(!pitch && duration===1)output(hap,start,cps);
        else {
          hap.ensureObjectValue();
          const value={...hap.value};
          if(pitch)bend(value,pitch);
          if(duration!==1)stretch(value,duration);
          Promise.resolve(strudel.superdough(value,start,hap.duration*duration/cps,cps,Number(hap.whole.begin))).catch(warn);
        }
      }
    }
    function fail(error){
      report('error',String(error?.message||error).slice(0,300));
    }
    window.addEventListener('unhandledrejection',event=>fail(event.reason));
    window.addEventListener('error',event=>fail(event.message));
    window.onmessage=async event=>{
      if(event.source!==parent)return;
      const data=event.data;
      if(data.kind==='render'){
        if(!window.initStrudel)return fail('Could not start the local Strudel runtime.');
        try{await offline(data);}catch(error){fail(error);}
        return;
      }
      level=data.level;
      if(data.kind==='hit' && pattern && !loop)return hit(data);
      if(data.kind==='volume' && pattern)return updateLevel();
      if(data.kind==='cancelReplay' && playingReplay){
        playingReplay=false;
        // Fade before the reset. Cutting notes off mid-wave clicks.
        strudel.getSuperdoughAudioController().output.destinationGain.gain.setTargetAtTime(0,ctx.currentTime,.008);
        clearTimeout(clearing);
        clearing=setTimeout(clearReplay,50);
        return;
      }
      if(data.kind!=='setup')return;
      program=data.program;
      loop=data.loop;
      if(!window.initStrudel)return fail('Could not start the local Strudel runtime.');
      ctx=new AudioContext({latencyHint:'playback'});
      repl=await initStrudel({audioContext:ctx,onSchedule:output});
      strudel.registerZZFXSounds();
      if(data.samples)await loadSamples();
      button.textContent=loop?'Play loop':'Enable track and preview';
      button.disabled=false;
      if(!data.auto)return;
      // Start at once where the browser lets the page's click count here. Elsewhere the button waits.
      await Promise.race([ctx.resume(),new Promise(resolve=>setTimeout(resolve,300))]).catch(()=>{});
      if(ctx.state==='running'&&!button.disabled)start(true);
    };
    const start=async auto=>{
      try{
        button.disabled=true;
        await (auto?strudel.initAudio():strudel.initAudioOnFirstClick());
        await strudel.getAudioContext().resume();
        updateLevel(true);
        const evaluated=await repl.evaluate(program,false);
        if(!evaluated)throw repl.state.evalError||Error('No pattern returned.');
        await preload(evaluated,16);
        pattern=evaluated;
        updateLevel(true);
        if(loop)repl.start();
        else hit({preview:true});
        report('ready',loop?'Playing':'Enabled');
        ready=true;
        if(warned)report('warning',warned);
      }catch(err){fail(err);}
    };
    button.onclick=()=>start();
    report('loaded','');
  }
  const integrity='sha384-r7G7LY2jBxNYD8w66e+mddohGtN2TUPDfHE6YyuuEjQuf6tXzQ1W2h+RNRJBobFr';
  const fontIntegrity='sha384-CATwD09ZxuzkBWPe5iavlQCENUh6v1jtEuAMoroQK4OcIPaVdq9WSMXvDXKudd/i';
  const page=`<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; connect-src https://raw.githubusercontent.com https://cdn.jsdelivr.net https://felixroos.github.io https://strudel.b-cdn.net; worker-src data: blob:; style-src 'unsafe-inline'">
    <style>body{margin:0}button{padding:6px 12px}</style>
    <button disabled>Loading Strudel…</button>
    <script src="LOCAL_RUNTIME" integrity="${integrity}"></script>
    <script src="LOCAL_SOUNDFONTS" integrity="${fontIntegrity}"></script>
    <script>(${runner.toString()})()</script>`;
  const pending=new Map(),previews=new Map(),errors=new Map();
  const router=()=>window.MixerRouter;
  function dispose(map,key){
    const session=map.get(key);
    if(!session)return;
    map.delete(key);
    clearTimeout(session.timeout);
    session.frame?.remove();
    session.end?.();
  }
  function stop(key){
    window.MixerClock?.cancelKey(key);
    dispose(pending,key);
    dispose(sessions,key);
    dispose(previews,key);
    errors.delete(key);
    refresh();
  }
  function stopAll(){
    for(const map of [pending,sessions,previews])for(const key of map.keys()){
      window.MixerClock?.cancelKey(key);
      dispose(map,key);
    }
    errors.clear();
    refresh();
  }
  const levelOf=key=>settings.volume/100*(router()?.gain(key)??1);
  function post(session,kind,fields={}){
    const level=levelOf(session.key);
    session.frame.contentWindow?.postMessage({kind,level,...fields,
      ...(kind==='setup'?{samples:session.samples,program:session.program,loop:session.loop,auto:session.auto}:{})},'*');
  }
  function fail(session,message){
    errors.set(session.key,String(message).slice(0,300));
    dispose(session.ready?sessions:pending,session.key);
    refresh();
  }
  function state(key){
    if(pending.has(key))return 'loading';
    if(previews.has(key))return 'preview';
    const active=sessions.get(key);
    if(active)return active.loop?'playing':'ready';
    return errors.has(key)?'failed':'stopped';
  }
  function expire(session){
    clearTimeout(session.timeout);
    session.timeout=setTimeout(()=>fail(session,'Strudel timed out. Check your connection and reload the pattern.'),60000);
  }
  // Play the first three seconds from one click. A player frame would need a second click of its own, so render the
  // program there and play the result through the page's audio, which this click unlocks.
  async function audition(key,program,samples){
    const job=render(program,{seconds:3,loop:key===null,samples,rate:44100});
    const session={key,end:job.cancel};
    pending.set(key,session);
    refresh();
    try{
      const [{list,problem}]=await Promise.all([job.promise,window.ChannelAudio.unlock()]);
      if(pending.get(key)!==session)return;
      const ctx=window.ChannelAudio.getAudioContext(window);
      if(!ctx||!list[0].length)throw Error('This pattern makes no sound in its preview.');
      const part=list[0],fade=Math.min(part.length,4410);
      for(let i=0;i<fade;i++)part[part.length-1-i]*=i/fade;
      const buffer=ctx.createBuffer(1,part.length,44100),source=ctx.createBufferSource(),gain=ctx.createGain();
      buffer.copyToChannel(part,0);
      source.buffer=buffer;
      gain.gain.value=levelOf(key);
      source.connect(gain);gain.connect(window.ChannelAudio.getOutput(ctx));
      session.setLevel=()=>gain.gain.setTargetAtTime(levelOf(key),ctx.currentTime,.005);
      session.end=()=>{
        source.onended=null;
        // Fade first. Cutting a note off mid-wave clicks.
        gain.gain.setTargetAtTime(0,ctx.currentTime,.008);
        source.stop(ctx.currentTime+.05);
        setTimeout(()=>gain.disconnect(),200);
      };
      source.onended=()=>{if(previews.get(key)===session){dispose(previews,key);refresh();}};
      pending.delete(key);
      previews.set(key,session);
      if(problem)errors.set(key,problem);
      if(key===null&&!sessions.has(null))window.BackingTrack?.stop();
      source.start();
      refresh();
    }catch(error){
      if(pending.get(key)===session)fail(session,error.message);
    }
  }
  function load(key,program,container,{samples=false,preview=false,auto=false}={}){
    const reject=message=>{errors.set(key,message);refresh();return false;};
    if(router()?.stopped||!settings.enabled||!settings.messages||!settings.volume||window.MessageMusic?.paused)
      return reject('Enable message audio and resume music first.');
    if(!program.trim()||program.length>65536)return reject('Enter a pattern of at most 65,536 characters.');
    if(key===undefined||key==='')return reject('Select a track first.');
    if(preview&&!levelOf(key))return reject('Check the track level, mute and solo controls.');
    dispose(pending,key);
    dispose(previews,key);
    if(sessions.size+pending.size+previews.size>=9)return reject('Stop a player before loading another.');
    errors.delete(key);
    drafts.set(key,program);
    if(preview){audition(key,program,samples);return true;}
    const frame=document.createElement('iframe');
    frame.setAttribute('sandbox','allow-scripts');
    frame.allow='autoplay';
    frame.title='Strudel playback';
    frame.style.cssText='width:100%;height:40px;border:0';
    localPlayer().then(html=>{
      if(pending.get(key)===session)frame.srcdoc=html;
    }).catch(()=>{
      if(pending.get(key)===session)fail(session,'Cannot load the local Strudel runtime. Refresh Farscape and try again.');
    });
    const session={key,frame,program,samples,auto,loop:key===null};
    pending.set(key,session);
    expire(session);
    container.append(frame);
    // The player has its own button, which must be in sight.
    frame.scrollIntoView({block:'nearest'});
    refresh();
    return true;
  }
  // Turn a program into plain samples for Day Mix and previews. Only code, tempo and pitch go in; only audio comes back.
  function render(program,{cycles=16,bpm=0,pitch=0,duration=1,samples=false,rate=22050,seconds=0,loop=false}={}){
    let cancel;
    const promise=new Promise((resolve,reject)=>{
      if(!program.trim()||program.length>65536)return reject(Error('Enter a pattern of at most 65,536 characters.'));
      const frame=document.createElement('iframe');
      frame.setAttribute('sandbox','allow-scripts');
      frame.title='Strudel rendering';
      frame.style.cssText='position:fixed;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
      frame.tabIndex=-1;
      let timer;
      const finish=(settle,value)=>{
        clearTimeout(timer);
        window.removeEventListener('message',receive);
        frame.remove();
        settle(value);
      };
      function receive(event){
        if(!event.source||event.source!==frame.contentWindow)return;
        const {kind,text,list,problem}=event.data||{};
        if(kind==='loaded')frame.contentWindow.postMessage({kind:'render',program,cycles,pitch,duration,samples,rate,seconds,loop,cps:bpm/240},'*');
        else if(kind==='error')finish(reject,Error(String(text).slice(0,300)));
        else if(kind==='rendered'){
          if(!Array.isArray(list)||!list.length||list.some(part=>!(part instanceof Float32Array)))finish(reject,Error('The pattern could not be rendered.'));
          else finish(resolve,{list,problem:String(problem||'').slice(0,300)});
        }
      }
      cancel=()=>finish(reject,Error('Stopped.'));
      timer=setTimeout(()=>finish(reject,Error('Rendering this pattern took too long. Try a simpler one.')),60000);
      window.addEventListener('message',receive);
      document.body.append(frame);
      localPlayer().then(html=>{frame.srcdoc=html;}).catch(()=>finish(reject,Error('Cannot load the local Strudel runtime. Refresh Farscape and try again.')));
    });
    return {promise,cancel:()=>cancel?.()};
  }
  window.addEventListener('message',event=>{
    for(const map of [pending,sessions])for(const [key,session] of map){
      if(!event.source || !session.frame || event.source!==session.frame.contentWindow)continue;
      const {kind,text}=event.data||{};
      if(kind==='loaded'&&!session.sent){
        session.sent=true;
        post(session,'setup');
      }
      // Downloading sounds takes a while. Count from here, not from when the player appeared.
      if(kind==='busy' && map===pending && session.sent)expire(session);
      if(kind==='ready' && map===pending && session.sent){
        clearTimeout(session.timeout);
        pending.delete(key);
        dispose(sessions,key);
        if(session.loop){
          window.MessageMusic?.stopBacking();
        }
        session.ready=true;
        session.frame.hidden=true;
        sessions.set(key,session);
        if(session.loop)window.BackingTrack?.strudelStarted(session.program);
        refresh();
      }
      if(kind==='error' && typeof text==='string')fail(session,text);
      // Part of the pattern could not sound. The rest keeps playing.
      if(kind==='warning' && typeof text==='string' && session.ready){errors.set(key,text.slice(0,300));refresh();}
      return;
    }
  });
  function editor(anchor,loop){
    const panel=document.createElement('details');
    panel.innerHTML='<summary>Strudel '+(loop?'backing loop':'track instrument')+'</summary>'+
      '<p>Run only code you trust. Strudel runs in this browser. Farscape keeps the code. '+(loop?'Loops until stopped.':'Each message advances one cycle, up to two seconds.')+'</p>'+
      '<select aria-label="Built-in Strudel presets"><option value="">Try a local preset…</option></select>'+
      '<textarea rows="5" style="width:100%;box-sizing:border-box;font-family:monospace" spellcheck="false" aria-label="Strudel code"></textarea>'+
      '<label><input type="checkbox"> Load the full Strudel sample library (online)</label><br>'+
      '<button type="button">Load code</button> <button type="button">Stop</button> <output role="status"></output>';
    anchor.after(panel);
    const input=panel.querySelector('textarea'),status=panel.querySelector('output');
    const [loadButton,end]=panel.querySelectorAll('button');
    const key=()=>loop?null:trackKey;
    const ui={panel,input,status,key,end};
    const picker=panel.querySelector('select');
    for(const p of presets)if(p.kind===(loop?'backing':'track')){
      let group=[...picker.children].find(node=>node.label===p.group);
      if(!group){group=document.createElement('optgroup');group.label=p.group;picker.append(group);}
      group.append(new Option(p.name,p.id));
    }
    picker.onchange=()=>{
      const p=presets.find(item=>item.id===picker.value);
      picker.value='';
      if(!p)return;
      input.value=p.source;
      library.checked=false;
      library.onchange();
      input.oninput();
    };
    const library=panel.querySelector('input');
    input.oninput=()=>{
      drafts.set(key(),input.value);
      window.MixerState?.saveDraft(key(),input.value).catch(()=>{});
    };
    library.onchange=()=>window.MixerState?.setLibrary(key(),library.checked);
    // Show the code saved on the host for this track, as Mixer does.
    panel.addEventListener('toggle',()=>{
      const at=key(),state=window.MixerState;
      if(!panel.open||!state||at===undefined)return;
      library.checked=state.library(at);
      if(!input.value)state.draft(at).then(source=>{if(at===key()&&!input.value&&source)input.value=source;}).catch(()=>{});
    });
    loadButton.onclick=()=>{
      if(load(key(),input.value,panel,{samples:library.checked,auto:true})&&!loop)soundMode.value='strudel';
    };
    if(!loop)soundMode.addEventListener('change',async()=>{
      if(soundMode.value!=='strudel')return;
      const at=key();
      panel.open=true;
      if(!input.value)input.value=await window.MixerState?.draft(at).catch(()=>'')||'';
      if(at!==key()||soundMode.value!=='strudel')return;
      library.checked=!!window.MixerState?.library(at);
      if(!input.value.trim())status.textContent='Choose a preset or paste code, then press Load code.';
      else if(state(at)==='stopped'||state(at)==='failed')loadButton.onclick();
    });
    end.onclick=()=>stop(key());
    return ui;
  }
  const soundMode=document.getElementById('channelSettingsSoundMode');
  const backing=editor(document.getElementById('messageSoundStatus'),true);
  const track=editor(soundMode.closest('label'),false);
  const kill=document.createElement('button');
  kill.type='button';
  kill.onclick=stopAll;
  backing.panel.after(kill);
  function refresh(){
    for(const ui of [backing,track]){
      const session=sessions.get(ui.key());
      ui.end.disabled=!session && !pending.has(ui.key()) && !previews.has(ui.key());
      ui.status.textContent=errors.get(ui.key())||(pending.has(ui.key())?'Loading. If a button appears below, press it to start.':session?(session.loop?'Playing':'Enabled'):'');
    }
    kill.hidden=!sessions.size&&!pending.size&&!previews.size;
    kill.textContent='Stop all Strudel ('+(sessions.size+pending.size+previews.size)+')';
    window.BackingTrack?.strudelChanged();
    router()?.notify();
  }
  function select(key){
    if(trackKey!==key)dispose(pending,trackKey);
    trackKey=key;
    track.panel.hidden=!key;
    track.panel.open=false;
    track.input.value=drafts.get(key)||'';
    refresh();
  }
  function updateLevels(){
    for(const map of [sessions,pending])for(const session of map.values())if(session.sent)post(session,'volume');
    for(const session of previews.values())session.setLevel();
  }
  return {presets,render,select,stopAll,stop,load,state,updateLevels,
    get hasBacking(){return sessions.has(null);},
    cancelPending(key){if(pending.has(key)){dispose(pending,key);refresh();}},
    cancelReplay(){for(const session of sessions.values())if(!session.loop)post(session,'cancelReplay');},
    error:key=>errors.get(key)||'',
    draft:key=>drafts.get(key)||'',
    saveDraft(key,text){
      drafts.set(key,text);
      if(key===null)backing.input.value=text;
      else if(key===trackKey)track.input.value=text;
    },
    clearDrafts(){drafts.clear();backing.input.value=track.input.value='';},
    configure(next){
      settings=next;
      if(!next.enabled||!next.messages||!next.volume)stopAll();
      else updateLevels();
      refresh();
    },
    trigger(key,{preview=false,replay=false,replayCycle=0,pitch=0,duration=1,delay=0}={}){
      const session=sessions.get(key);
      if(!session)return pending.has(key)||errors.has(key);
      if(!router()?.stopped)post(session,'hit',{preview,replay,replayCycle,pitch,duration,delay});
      return true;
    }
  };
})();
