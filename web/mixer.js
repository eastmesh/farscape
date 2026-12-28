// Day Mix uses a snapshot of the main client's retained timeline, never the live transport.
(()=>{
  'use strict';
  const E=window.MixEngine,STORE='daymix';
  const option=(value,label)=>`<option value="${value}">${label}</option>`;
  const choices=object=>Object.entries(object).map(([id,item])=>option(id,item.label||item)).join('');
  const slider=(id,label,title='')=>`<label title="${title}">${label} <input type="range" min="0" max="100" step="5" data-set="${id}"><output></output></label>`;
  const dialog=document.createElement('dialog');
  dialog.id='dayMixer';
  dialog.setAttribute('aria-labelledby','mixHeading');
  dialog.innerHTML=`
    <div class="mixHead"><h2 id="mixHeading">Mixer · Day Mix</h2><button type="button" id="closeMix">Close</button></div>
    <p>Turn a day of incoming messages into a song. Choose a day from the last two weeks and a mood, then change anything you like. Muted, hidden and silent conversations stay out.</p>
    <div class="mixHead">
      <label>Local date <input type="date" id="mixDate"></label>
      <label>Mood <select id="mixMood"><option value="">Custom</option>${choices(E.MOODS)}</select></label>
      <button type="button" id="mixSurprise">Surprise me</button>
      <button type="button" id="mixReset">Reset</button>
      <span class="mixNote" id="mixAbout"></span>
    </div>
    <div id="mixControls">
      <fieldset><legend>Time</legend>
        <label>Run length <select id="mixLength">${choices(E.LENGTHS)}<option value="auto">Auto · one beat per message</option><option value="custom">Custom…</option></select></label>
        <label id="mixCustomRow" hidden>Minutes <input type="number" id="mixMinutes" min="0" max="10" inputmode="numeric" aria-label="Custom length, minutes"> Seconds <input type="number" id="mixSeconds" min="0" max="59" inputmode="numeric" aria-label="Custom length, seconds"></label>
        <label>Timing <select id="mixTiming"><option value="trim">First to last message</option><option value="full">Midnight to midnight</option></select></label>
        ${slider('deadAir','Compress dead air','How much of each long silence to remove')}
        <label>Silence longer than <select data-set="gapMinutes">${[1,2,5,10,30,60,120].map(n=>option(n,n<60?n+' min':n/60+' h')).join('')}</select></label>
        <label><input type="checkbox" data-set="reverse"> Play the day backwards</label>
      </fieldset>
      <fieldset><legend>Rhythm</legend>
        <label>BPM <input type="number" min="40" max="200" inputmode="numeric" data-set="bpm"></label><button type="button" id="mixTap">Tap tempo</button>
        <label>Snap notes to <select data-set="snap"><option value="off">Off</option><option value="1/4">1/4</option><option value="1/8">1/8</option><option value="1/8T">1/8 triplet</option><option value="1/16">1/16</option></select></label>
        ${slider('swing','Swing')}
        <label>Note length <select data-set="noteLength">${[.35,.6,.7,1,1.5,2,3,4].map(n=>option(n,n+' s')).join('')}</select></label>
        ${slider('lengthEffect','Message length','How far longer messages play longer notes')}
        <label>Notes at once <select data-set="voices">${[4,8,12,16,24].map(n=>option(n,n)).join('')}</select></label>
        <label><input type="checkbox" data-set="wholeBars"> End on a whole bar</label>
      </fieldset>
      <fieldset><legend>Sound</legend>
        <label>Key <select data-set="key">${E.KEYS.map((k,i)=>option(i,k)).join('')}</select></label>
        <label>Scale <select data-set="scale">${choices(E.SCALES)}</select></label>
        ${slider('echo','Echo')}${slider('space','Reverb')}${slider('warmth','Warmth')}${slider('crackle','Vinyl crackle')}
        <label><input type="checkbox" data-set="loud"> Maximise loudness</label>
      </fieldset>
      <fieldset><legend>Backing track</legend>
        <label>Style <select data-set="backing"><option value="none">None</option><option value="mixer">My Mixer backing track</option><option value="strudel">Strudel code…</option>${choices(E.STYLES)}</select></label>
        ${slider('backingLevel','Level')}
        <label>Intro <select data-set="intro">${[0,1,2,4,8].map(n=>option(n,n?n+(n>1?' bars':' bar'):'None')).join('')}</select></label>
        <label><input type="checkbox" data-set="build"> Build with the day’s activity</label>
        <label><input type="checkbox" data-set="duck"> Dip under messages</label>
        <div class="mixCode" id="mixLoopCode" hidden></div>
      </fieldset>
    </div>
    <div id="mixTracks"></div>
    <canvas id="mixMap" role="img" aria-label="Where messages fall in the track"></canvas>
    <p class="mixNote" id="mixSummary"></p>
    <div class="mixHead"><button type="button" id="renderMix">Render WAV</button>
      <button type="button" id="stopMix">Stop mix</button><a id="saveMix" hidden>Download WAV</a></div>
    <p id="mixStatus" role="status"></p><audio id="mixPlayer" controls hidden></audio>
    <p class="mixNote">Times follow the timeline. Today and the oldest day may be incomplete. Sound files are replaced by built-in tones. Choose Strudel code as an instrument to use a program. Run only code you trust. Adjusting this mix leaves live alerts unchanged.</p>`;
  document.body.append(dialog);
  const field=id=>dialog.querySelector('#'+id);
  const date=field('mixDate'),length=field('mixLength'),timing=field('mixTiming'),mood=field('mixMood');
  const minutes=field('mixMinutes'),seconds=field('mixSeconds'),customRow=field('mixCustomRow');
  const list=field('mixTracks'),status=field('mixStatus'),save=field('saveMix'),map=field('mixMap');
  const player=field('mixPlayer'),render=field('renderMix');
  const controls=[...dialog.querySelectorAll('[data-set]')];
  let worker,url,parts=[],scope,mix,settings,frame=0,custom=false,typing=false;
  const store=window.MixerStore;
  // Read at each opening, since another browser may have changed them.
  function recall(){
    const saved=store.get(STORE);
    settings=E.mixSettings(saved);
    timing.value=saved?.timing==='full'?'full':'trim';
    if(saved)mood.value=Object.hasOwn(E.MOODS,saved.mood)?saved.mood:'';
  }
  recall();
  function remember(){store.set(STORE,{...settings,timing:timing.value,mood:mood.value});}
  // Each conversation's controls, kept per radio so another day, or the next visit, starts as it was left.
  // The empty key holds the backing editor's. Solo lasts until the page reloads, as in Mixer.
  let kept=null;
  const codes=new Map(),PLAIN={level:80,mute:false,solo:false,voice:'',octave:0,samples:false};
  const tracksKey=()=>'daymix-tracks:'+(scope?'radio:'+scope:'disconnected');
  const controlsOf=key=>({...PLAIN,...kept.get(key)});
  store.subscribe(changed=>{if(kept&&!dialog.open&&changed.includes(tracksKey()))kept=null;});
  function loadTracks(){
    const radio=lastState?.radioIdentity||null;
    if(kept && scope===radio)return;
    scope=radio;
    kept=new Map();
    codes.clear();
    {
      const saved=store.get(tracksKey());
      if(Array.isArray(saved))for(const entry of saved){
        if(!Array.isArray(entry)||typeof entry[0]!=='string'||!entry[1])continue;
        const {level,mute,voice,octave,samples}=entry[1];
        kept.set(entry[0],{level:Number.isFinite(level)?Math.max(0,Math.min(100,level)):PLAIN.level,mute:mute===true,solo:false,
          voice:voice==='strudel'||(typeof voice==='string'&&Object.hasOwn(E.VOICES,voice))?voice:'',
          octave:[-1,0,1].includes(octave)?octave:0,samples:samples===true});
      }
    }
    loopCode.reset();
    loopCode.samples.checked=controlsOf('').samples;
  }
  function keep(key,controls){
    const plain=Object.keys(PLAIN).every(name=>controls[name]===PLAIN[name]);
    if(plain)kept.delete(key);else kept.set(key,controls);
  }
  function keepTracks(){
    if(!kept)return;
    const before=JSON.stringify([...kept]);
    for(const part of parts)keep(part.key,{level:Number(part.level.value),mute:part.mute.checked,solo:part.solo.checked,
      voice:part.voice.value,octave:Number(part.octave.value),samples:part.code?part.code.samples.checked:controlsOf(part.key).samples});
    keep('',{...PLAIN,samples:loopCode.samples.checked});
    if(JSON.stringify([...kept])!==before)saveTracks();
  }
  function saveTracks(){
    store.set(tracksKey(),[...kept].map(([key,value])=>[key,{...value,solo:false}]));
  }
  // Strudel sounds are rendered to samples first, then mixed by the worker. Finished ones are kept for the next render.
  let jobs=new Set(),turn=0,trial;
  const rendered=new Map();
  async function strudelSound(program,options){
    const id=JSON.stringify([program,options]);
    if(!rendered.has(id)){
      const job=window.TrackStudio.render(program,options);
      jobs.add(job);
      let result;
      try{result=await job.promise;}finally{jobs.delete(job);}
      if(rendered.size>=24)rendered.delete(rendered.keys().next().value);
      rendered.set(id,result);
    }
    return rendered.get(id);
  }
  const keyPitch=()=>settings.key>6?settings.key-12:settings.key;
  const instrumentOptions=(code,duration=1)=>({cycles:duration===1?16:8,duration,pitch:keyPitch(),samples:code.samples.checked});
  const loopOptions=code=>({cycles:E.LOOP_BARS,bpm:settings.bpm,pitch:keyPitch(),samples:code.samples.checked});
  function stopTrial(){
    if(trial){try{trial.stop();}catch{}trial=null;}
  }
  // An editor for one sound. The draft is kept for this radio, apart from the live track's own code.
  function codeEditor(host,kind,draftKey,liveKey,options){
    host.innerHTML='<label>Preset <select><option value="">Open preset…</option></select></label>'+
      '<textarea rows="5" spellcheck="false" autocapitalize="none" autocorrect="off" aria-label="Strudel code"></textarea>'+
      '<label><input type="checkbox"> Load the full Strudel sample library (online)</label>'+
      '<button type="button">Try sound</button><button type="button">Copy from live track</button><span role="status"></span>';
    const [picker,input,samples,say]=[host.querySelector('select'),host.querySelector('textarea'),host.querySelector('input'),host.querySelector('span')];
    const [tryIt,copy]=host.querySelectorAll('button');
    const editor={input,samples,say,get source(){return input.value;}};
    for(const preset of window.TrackStudio.presets.filter(p=>p.kind===kind)){
      let group=[...picker.children].find(node=>node.label===preset.group);
      if(!group){group=document.createElement('optgroup');group.label=preset.group;picker.append(group);}
      group.append(new Option(preset.name,preset.id));
    }
    const store=()=>{codes.set(draftKey,input.value);window.MixerState.saveDraft(draftKey,input.value).catch(()=>{});};
    const put=source=>{input.value=source;say.textContent='';store();setLevels();};
    picker.onchange=event=>{
      event.stopPropagation();
      const preset=window.TrackStudio.presets.find(p=>p.id===picker.value);
      picker.value='';
      if(preset){samples.checked=false;put(preset.source);}
    };
    input.oninput=()=>{say.textContent='';store();};
    const live=async()=>window.TrackStudio.draft(liveKey)||await window.MixerState.draft(liveKey).catch(()=>'');
    copy.textContent=kind==='backing'?'Copy from live loop':'Copy from live track';
    copy.onclick=async()=>{const source=await live();if(source)put(source);else say.textContent='There is no live code to copy.';};
    let ready;
    editor.prepare=()=>ready||(ready=fill());
    editor.reset=()=>{ready=null;input.value='';say.textContent='';};
    const fill=async()=>{
      const radio=scope;
      // Let the rest of the day's rows be built first.
      await null;
      const saved=codes.get(draftKey)||await window.MixerState.draft(draftKey).catch(()=>'')||await live();
      if(!input.value && radio===scope){input.value=saved||window.TrackStudio.presets.find(p=>p.kind===kind).source;setLevels();}
    };
    tryIt.onclick=async()=>{
      cancel();
      const mine=turn;
      if(window.MixerRouter?.stopped||!soundSettings.enabled||!soundSettings.messages||!soundSettings.volume){say.textContent='Resume alerts and turn on message sounds first.';return;}
      say.textContent='Rendering…';
      try{
        const unlocked=window.ChannelAudio.unlock();
        const result=await strudelSound(input.value,options(editor));
        await unlocked;
        if(mine!==turn||!dialog.open)return;
        // Three messages' worth, or the first bars of a loop.
        const ctx=window.ChannelAudio.getAudioContext(window),parts=kind==='backing'?result.list:result.list.slice(0,3);
        const step=kind==='backing'?0:Math.round(22050*.8),length=Math.min(22050*8,Math.max(...parts.map((part,i)=>i*step+part.length)));
        const mixdown=new Float32Array(Math.max(1,length));
        parts.forEach((part,i)=>{for(let j=0;j<part.length&&i*step+j<length;j++)mixdown[i*step+j]+=part[j];});
        const peak=Math.max(.001,mixdown.reduce((high,n)=>Math.max(high,Math.abs(n)),0)),fade=Math.min(length,4000);
        for(let i=0;i<fade;i++)mixdown[length-1-i]*=i/fade;
        const buffer=ctx.createBuffer(1,mixdown.length,22050),source=ctx.createBufferSource(),gain=ctx.createGain();
        buffer.copyToChannel(mixdown,0);
        source.buffer=buffer;gain.gain.value=.4/peak*soundSettings.volume/100;
        source.connect(gain);gain.connect(window.ChannelAudio.getOutput(ctx));
        source.onended=()=>{gain.disconnect();if(trial===source)trial=null;};
        trial=source;source.start();
        say.textContent=result.problem||'Playing.';
      }catch(error){if(mine===turn)say.textContent=error.message;}
    };
    return editor;
  }
  function cancel(){
    turn++;
    for(const job of [...jobs])job.cancel();
    stopTrial();
    if(worker){worker.terminate();worker=null;}
    cancelAnimationFrame(frame);
    player.pause();
    player.removeAttribute('src');
    player.load();
    player.hidden=save.hidden=true;
    save.removeAttribute('href');
    if(url)URL.revokeObjectURL(url);
    url=null;
    render.disabled=!parts.length;
    status.textContent='';
  }
  const clock=total=>Math.floor(total/60)+':'+String(Math.round(total)%60).padStart(2,'0');
  function duration(total){
    const m=Math.round(total/60);
    return m<1?Math.round(total)+' s':m<60?m+' min':Math.floor(m/60)+' h '+m%60+' min';
  }
  const plan=()=>{
    const [from,to]=window.DayMix.dayBounds(date.value);
    return {from,to,settings,trim:timing.value==='trim',
      events:parts.flatMap(part=>part.gain?part.events.map(e=>({time:e.time,level:part.gain,...voiceOf(part,e)})):[])};
  };
  // What the Mixer has set for this track: a note chosen for the sender, sender pitch and message length.
  function reply(part,message){
    const {pitch,duration,note}=window.MixerState.mapMessage(part.key,message);
    return {bend:note===undefined?pitch:note-60,note,characters:String(message[3]??'').length,
      ownDuration:window.MixerState.track(part.key).durationByLength?duration:undefined};
  }
  const durationOf=event=>event.ownDuration??E.lengthFactor(event.characters,settings.lengthEffect);
  // Strudel programs are rendered at a few lengths rather than once per message.
  const STEPS=[.35,.6,1,1.6,2.5,4];
  const nearest=duration=>STEPS.reduce((best,step)=>Math.abs(Math.log(step/duration))<Math.abs(Math.log(best/duration))?step:best);
  // An override changes the tone and its natural register, keeping each sender's own pitch.
  function voiceOf(part,event){
    const duration=durationOf(event),fixed=event.note!==undefined;
    if(part.voice.value==='strudel')return {voice:event.voice,midi:(event.note??event.midi)+12*Number(part.octave.value),fixed,part:part.id,length:nearest(duration),bend:event.bend+12*Number(part.octave.value)};
    const voice=part.voice.value||event.voice;
    return {voice,duration,fixed,midi:(event.note??event.midi-E.VOICES[event.voice].shift+E.VOICES[voice].shift)+12*Number(part.octave.value)};
  }
  function setLevels(){
    cancel();
    keepTracks();
    const solo=parts.some(p=>p.solo.checked);
    let count=0;
    for(const part of parts){
      part.gain=part.mute.checked || (solo && !part.solo.checked)?0:Number(part.level.value)/100;
      part.readout.textContent=part.level.value+'%';
      if(part.gain)count+=part.events.length;
    }
    render.disabled=!count;
    status.textContent=count?count+' incoming messages selected.':'No eligible messages. Change the date or track selection.';
    mix=null;
    if(count)try{mix=E.arrange(plan());}catch(error){status.textContent=error.message;render.disabled=true;}
    field('mixSummary').textContent=mix?clock(mix.seconds)+' track · '+duration(mix.span)+' of messages'+
      (mix.removed>=60?' · '+duration(mix.removed)+' of dead air removed':'')+' · '+Math.ceil(mix.seconds/mix.bar-1e-6)+' bars at '+settings.bpm+' BPM':'';
    draw();
  }
  function draw(){
    const width=map.clientWidth,height=map.clientHeight,ratio=window.devicePixelRatio||1,ctx=map.getContext('2d');
    if(!width||!ctx)return;
    map.width=width*ratio;map.height=height*ratio;
    ctx.scale(ratio,ratio);
    const ink=getComputedStyle(dialog).color;
    ctx.fillStyle=ink;
    if(!mix)return;
    const x=at=>at/mix.seconds*width;
    if(settings.backing!=='none'){
      ctx.globalAlpha=.16;
      E.barEnergy(mix).forEach((energy,i)=>ctx.fillRect(x(i*mix.bar),height*(1-energy),Math.max(1,x(mix.bar)-1),height*energy));
    }
    ctx.globalAlpha=.75;
    const low=Math.min(...mix.notes.map(n=>n.midi)),high=Math.max(...mix.notes.map(n=>n.midi),low+1);
    for(const note of mix.notes)ctx.fillRect(x(note.at),4+(height-12)*(1-(note.midi-low)/(high-low)),3,5);
    if(!player.hidden&&player.currentTime){ctx.globalAlpha=1;ctx.fillRect(x(player.currentTime),0,2,height);}
    ctx.globalAlpha=1;
  }
  function follow(){
    cancelAnimationFrame(frame);
    if(!mix||player.hidden)return;
    draw();
    const time=new Date(mix.sourceAt(player.currentTime)*1000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
    status.textContent='Now playing '+time+' on '+date.value+'.';
    if(!player.paused)frame=requestAnimationFrame(follow);
  }
  player.onplay=player.onseeked=follow;
  map.onclick=event=>{
    if(mix&&!player.hidden)player.currentTime=Math.max(0,Math.min(mix.seconds,event.offsetX/map.clientWidth*mix.seconds));
  };
  function show(){
    for(const input of controls){
      const id=input.dataset.set,value=settings[id];
      if(input.type==='checkbox')input.checked=value;
      else{
        // Keep a stored value the list doesn't offer.
        if(input.tagName==='SELECT'&&![...input.options].some(o=>o.value===String(value)))input.add(new Option(value,value));
        input.value=String(value);
      }
      if(input.type==='range')input.nextElementSibling.textContent=value+'%';
    }
    if(!E.LENGTHS[settings.length]&&settings.length!=='auto')custom=true;
    length.value=custom?'custom':settings.length;
    customRow.hidden=!custom;
    if(custom&&!typing){
      const total=Number(settings.length)||240;
      minutes.value=Math.floor(total/60);seconds.value=total%60;
    }
    field('mixAbout').textContent=E.MOODS[mood.value]?.about||'';
    loopHost.hidden=settings.backing!=='strudel';
    if(!loopHost.hidden&&dialog.open)loopCode.prepare();
  }
  const loopHost=field('mixLoopCode'),loopCode=codeEditor(loopHost,'backing','daymix-backing',null,loopOptions);
  loopHost.oninput=()=>setLevels();
  function change(patch,keepMood=false){
    settings=E.mixSettings({...settings,...patch});
    if(!keepMood)mood.value='';
    remember();
    show();setLevels();
  }
  // A mood sets everything except the run length, which stays as chosen.
  const setMood=(id,extra={})=>{mood.value=id;change({...E.MIX_DEFAULTS,length:settings.length,...E.MOODS[id]?.set,...extra},true);};
  for(const input of controls){
    const id=input.dataset.set;
    if(input.type==='range')input.oninput=()=>{input.nextElementSibling.textContent=input.value+'%';};
    input.onchange=()=>{
      const patch={[id]:input.type==='checkbox'?input.checked:input.value};
      if(id==='backing'&&input.value==='mixer'){
        const {bpm,track}=window.MixerState.settings();
        Object.assign(patch,{bpm,key:track.key,scale:track.scale,swing:track.swing});
      }
      change(patch);
    };
  }
  mood.onchange=()=>{if(E.MOODS[mood.value])setMood(mood.value);else show();};
  field('mixReset').title='Return the song and every conversation to the defaults. Strudel code is kept.';
  field('mixReset').onclick=()=>{
    settings=E.mixSettings();custom=false;timing.value='trim';
    parts=[];kept.clear();loopCode.samples.checked=false;saveTracks();
    setMood('field');build();
  };
  field('mixSurprise').onclick=()=>{
    const any=list=>list[Math.floor(Math.random()*list.length)],id=any(Object.keys(E.MOODS).filter(k=>k!=='field'));
    const base=E.MOODS[id].set;
    setMood(id,{bpm:base.bpm+any([-8,-4,0,4,8]),key:any([0,2,3,5,7,9,10]),scale:any(Object.keys(E.SCALES)),
      swing:any([0,15,35,60]),echo:any([0,20,40,65]),space:any([10,30,55]),reverse:Math.random()<.2,backing:Math.random()<.6?base.backing:any(Object.keys(E.STYLES))});
    mood.value='';remember();
    field('mixAbout').textContent='Started from '+E.MOODS[id].label+'.';
  };
  let taps=[];
  field('mixTap').onclick=()=>{
    const now=performance.now();
    if(taps.length&&now-taps[taps.length-1]>2000)taps=[];
    taps.push(now);taps=taps.slice(-6);
    if(taps.length>2)change({bpm:Math.round(60000*(taps.length-1)/(now-taps[0]))});
  };
  length.onchange=()=>{
    custom=length.value==='custom';
    // Custom starts from the length in use; Auto has none of its own.
    change({length:custom?(settings.length==='auto'?'240':settings.length):length.value},true);
  };
  minutes.onchange=seconds.onchange=()=>{
    const total=Math.max(10,Math.min(600,Math.round((Number(minutes.value)||0)*60+(Number(seconds.value)||0))));
    change({length:String(total)},true);
  };
  // Tidy the two boxes only once focus has left both, so filling one never rewrites the other.
  customRow.addEventListener('focusin',()=>{typing=true;});
  customRow.addEventListener('focusout',event=>{
    if(customRow.contains(event.relatedTarget))return;
    typing=false;show();
  });
  function build(){
    cancel();
    parts=[];
    list.replaceChildren();
    const [from,to]=window.DayMix.dayBounds(date.value);
    const tracks=new Map();
    loadTracks();
    for(const message of data){
      const [id,time,sender]=message;
      if(!(time>=from && time<to) || isOutgoingMessage(message))continue;
      if(!tracks.has(id)){
        const kind=trackKind(id),stable=(kind==='channel'?channelPreferenceIds:contactPreferenceIds).get(id);
        const key=kind==='channel'?stable:kind+':'+stable;
        const mode=conversationRecords.get(key)?.mode || channelSoundModes[key] || 'default';
        if(!stable || chatIsMuted(id) || hiddenTracks.has(trackKey(kind,id)) || mode==='silent'){
          tracks.set(id,null);
        }else tracks.set(id,{key,mode,name:trackNameOf(kind,id)||kind,events:[]});
      }
      const part=tracks.get(id);
      if(part)part.events.push({time,...window.MessageMusic.tone(part.key,sender,part.mode),...reply(part,message)});
    }
    parts=[...tracks.values()].filter(Boolean);
    parts.forEach((part,i)=>{part.id=i;});
    for(const part of parts){
      const row=document.createElement('fieldset');
      row.innerHTML='<legend></legend><label>Level <input type="range" min="0" max="100" value="80"> <output></output></label> <label><input type="checkbox"> Mute</label> <label><input type="checkbox"> Solo</label>'+
        `<label>Instrument <select><option value=""></option>${choices(E.VOICES)}<option value="strudel">Strudel code…</option></select></label><label>Octave <select><option value="1">+1</option><option value="0" selected>0</option><option value="-1">−1</option></select></label><div class="mixCode" hidden></div>`;
      row.querySelector('legend').textContent=part.name+' · '+part.events.length;
      [part.level,part.mute,part.solo]=row.querySelectorAll('input');
      [part.voice,part.octave]=row.querySelectorAll('select');
      part.voice.options[0].textContent='Track’s own ('+E.VOICES[part.events[0].voice].label+')';
      part.readout=row.querySelector('output');
      const host=row.querySelector('.mixCode'),was=controlsOf(part.key);
      part.level.value=was.level;part.mute.checked=was.mute;part.solo.checked=was.solo;
      part.voice.value=was.voice;part.octave.value=String(was.octave);
      const showCode=part.voice.onchange=()=>{
        const on=part.voice.value==='strudel';
        host.hidden=!on;
        if(on){
          if(!part.code){
            part.code=codeEditor(host,'track','daymix:'+part.key,part.key,instrumentOptions);
            part.code.samples.checked=was.samples;
          }
          part.code.prepare();
        }
      };
      showCode();
      row.oninput=setLevels;
      list.append(row);
    }
    setLevels();
  }
  async function open(){
    // The saved settings normally arrive with the page. Do not wait long for a host that is away.
    if(!store.loaded)await Promise.race([store.ready,new Promise(resolve=>setTimeout(resolve,1500))]);
    if(dialog.open)return;
    const now=new Date(), local=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    // Come back to an earlier day that was chosen. Otherwise start with today.
    const chosen=date.value!==date.max&&date.value;
    date.max=local(now);
    date.min=local(new Date(+now-14*86400000));
    date.value=chosen&&chosen>=date.min&&chosen<date.max?chosen:date.max;
    recall();
    loadTracks();
    dialog.showModal();
    show();
    build();
  }
  date.onchange=build;
  timing.onchange=()=>{remember();setLevels();};
  window.addEventListener('resize',()=>{if(dialog.open)draw();});
  field('stopMix').onclick=()=>{cancel();draw();status.textContent='Stopped.';};
  field('closeMix').onclick=()=>dialog.close();
  dialog.onclose=()=>{cancel();parts=[];mix=null;list.replaceChildren();};
  render.onclick=async()=>{
    // Code for a day just opened may still be loading.
    await Promise.all(parts.filter(part=>part.voice.value==='strudel').map(part=>part.code.prepare()));
    if(settings.backing==='strudel')await loopCode.prepare();
    if(!dialog.open)return;
    cancel();
    const job=plan();
    if(!job.events.length)return setLevels();
    // Mixer's own backing can be Strudel code too.
    const mixerCode=settings.backing==='mixer'&&!!window.MixerState.settings().strudelBacking;
    if(settings.backing!=='none'&&settings.backing!=='strudel'&&!mixerCode)job.backing=settings.backing==='mixer'?window.MixerState.settings().track:{style:settings.backing};
    render.disabled=true;
    status.textContent='Rendering locally…';
    const fail=message=>{cancel();status.textContent=message;};
    const mine=turn,problems=[];
    let what='';
    try{
      for(const part of parts)if(part.gain&&part.voice.value==='strudel'){
        what=part.name+': ';
        status.textContent='Rendering the Strudel sound for '+part.name+'…';
        job.sounds=job.sounds||[];
        const events=job.events.filter(event=>event.part===part.id);
        for(const length of new Set(events.map(event=>event.length))){
          const result=await strudelSound(part.code.source,instrumentOptions(part.code,length));
          if(mine!==turn)return;
          for(const event of events)if(event.length===length)event.sound=job.sounds.length;
          job.sounds.push(result.list);
          if(result.problem&&!problems.includes(what+result.problem))problems.push(what+result.problem);
        }
      }
      if(settings.backing==='strudel'||mixerCode){
        what='Backing: ';
        status.textContent='Rendering the Strudel backing…';
        const source=mixerCode?await window.MixerState.draft(null):loopCode.source;
        if(mixerCode&&!source)throw Error('The Mixer has no Strudel loop yet.');
        const result=await strudelSound(source,loopOptions(mixerCode?{samples:{checked:window.MixerState.library(null)}}:loopCode));
        if(mine!==turn)return;
        job.backingLoop=result.list[0];
        if(mixerCode)job.settings={...settings,backing:'strudel'};
        if(result.problem)problems.push(what+result.problem);
      }
      status.textContent='Rendering locally…';
    }catch(error){if(mine===turn)fail(what+error.message);return;}
    try{
      const running=worker=new Worker('/day-mix.js');
      running.onerror=()=>{if(worker===running)fail('Rendering failed. Try a shorter mix.');};
      running.onmessage=({data:result})=>{
        if(worker!==running)return;
        if(result.error)return fail(result.error);
        running.terminate();worker=null;render.disabled=false;
        url=URL.createObjectURL(new Blob([result.buffer],{type:'audio/wav'}));
        save.download='Farscape-'+date.value+'.wav';
        save.href=player.src=url;
        save.hidden=false;
        player.hidden=window.MixerRouter?.stopped||!soundSettings.enabled || !soundSettings.messages || !soundSettings.volume;
        player.volume=soundSettings.volume/100;
        status.textContent=result.played+' notes rendered. '+result.skipped+' skipped at the limit of '+settings.voices+' at once.'+
          (player.hidden?' Message audio is disabled. Download to listen.':'')+(problems.length?' '+problems.join(' '):'');
      };
      running.postMessage(job);
    }catch{fail('Your browser could not start the audio worker.');}
  };
  for(const anchor of [$('playbackSpeed'),$('messageSoundStatus')]){
    const button=document.createElement('button');
    button.type='button';button.textContent='Day Mix';button.title='Open Mixer to turn a day into a WAV';
    button.onclick=open;anchor.after(button);
  }
  // The backing track can be started from the timeline, beside playback.
  const backing=document.createElement('button');
  backing.type='button';backing.id='backingToggle';backing.className='icon-button';backing.textContent='♫';
  backing.setAttribute('aria-label','Backing track');
  backing.onclick=()=>window.BackingTrack.toggle();
  $('playbackSpeed').after(backing);
  const sync=()=>{
    const on=window.BackingTrack.active;
    backing.setAttribute('aria-pressed',String(on));
    backing.title=(on?'Stop':'Play')+' the backing track. Shape it in Mixer. '+window.BackingTrack.status;
  };
  window.BackingTrack.subscribe(sync);sync();
  window.DayMixer={open,stop:cancel,checkRadio:identity=>{if(dialog.open && scope!==(identity||null))dialog.close();}};
})();
