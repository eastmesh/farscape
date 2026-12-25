// Day Mix uses a snapshot of the main client's retained timeline, never the live transport.
(()=>{
  'use strict';
  const E=window.MixEngine,STORE='farscape.daymix.v1';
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
        <label>Style <select data-set="backing"><option value="none">None</option><option value="mixer">My Mixer backing track</option>${choices(E.STYLES)}</select></label>
        ${slider('backingLevel','Level')}
        <label>Intro <select data-set="intro">${[0,1,2,4,8].map(n=>option(n,n?n+(n>1?' bars':' bar'):'None')).join('')}</select></label>
        <label><input type="checkbox" data-set="build"> Build with the day’s activity</label>
        <label><input type="checkbox" data-set="duck"> Dip under messages</label>
      </fieldset>
    </div>
    <div id="mixTracks"></div>
    <canvas id="mixMap" role="img" aria-label="Where messages fall in the track"></canvas>
    <p class="mixNote" id="mixSummary"></p>
    <div class="mixHead"><button type="button" id="renderMix">Render WAV</button>
      <button type="button" id="stopMix">Stop mix</button><a id="saveMix" hidden>Download WAV</a></div>
    <p id="mixStatus" role="status"></p><audio id="mixPlayer" controls hidden></audio>
    <p class="mixNote">Times follow the timeline. Today and the oldest day may be incomplete. Sound files and Strudel programs are replaced by built-in tones. Adjusting this mix leaves live alerts unchanged.</p>`;
  document.body.append(dialog);
  const field=id=>dialog.querySelector('#'+id);
  const date=field('mixDate'),length=field('mixLength'),timing=field('mixTiming'),mood=field('mixMood');
  const minutes=field('mixMinutes'),seconds=field('mixSeconds'),customRow=field('mixCustomRow');
  const list=field('mixTracks'),status=field('mixStatus'),save=field('saveMix'),map=field('mixMap');
  const player=field('mixPlayer'),render=field('renderMix');
  const controls=[...dialog.querySelectorAll('[data-set]')];
  let worker,url,parts=[],scope,mix,settings,frame=0,custom=false,typing=false;
  try{settings=E.mixSettings(JSON.parse(localStorage.getItem(STORE)||'null'));}catch{settings=E.mixSettings();}
  function cancel(){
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
  // An override changes the tone and its natural register, keeping each sender's own pitch.
  function voiceOf(part,event){
    const voice=part.voice.value||event.voice;
    return {voice,midi:event.midi-E.VOICES[event.voice].shift+E.VOICES[voice].shift+12*Number(part.octave.value)};
  }
  function setLevels(){
    cancel();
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
  }
  function change(patch,keepMood=false){
    settings=E.mixSettings({...settings,...patch});
    if(!keepMood)mood.value='';
    try{localStorage.setItem(STORE,JSON.stringify(settings));}catch{}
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
  field('mixReset').onclick=()=>{settings=E.mixSettings();custom=false;setMood('field');};
  field('mixSurprise').onclick=()=>{
    const any=list=>list[Math.floor(Math.random()*list.length)],id=any(Object.keys(E.MOODS).filter(k=>k!=='field'));
    const base=E.MOODS[id].set;
    setMood(id,{bpm:base.bpm+any([-8,-4,0,4,8]),key:any([0,2,3,5,7,9,10]),scale:any(Object.keys(E.SCALES)),
      swing:any([0,15,35,60]),echo:any([0,20,40,65]),space:any([10,30,55]),reverse:Math.random()<.2,backing:Math.random()<.6?base.backing:any(Object.keys(E.STYLES))});
    mood.value='';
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
    scope=lastState?.radioIdentity;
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
      if(part)part.events.push({time,...window.MessageMusic.tone(part.key,sender,part.mode)});
    }
    parts=[...tracks.values()].filter(Boolean);
    for(const part of parts){
      const row=document.createElement('fieldset');
      row.innerHTML='<legend></legend><label>Level <input type="range" min="0" max="100" value="80"> <output></output></label> <label><input type="checkbox"> Mute</label> <label><input type="checkbox"> Solo</label>'+
        `<label>Instrument <select><option value=""></option>${choices(E.VOICES)}</select></label><label>Octave <select><option value="1">+1</option><option value="0" selected>0</option><option value="-1">−1</option></select></label>`;
      row.querySelector('legend').textContent=part.name+' · '+part.events.length;
      [part.level,part.mute,part.solo]=row.querySelectorAll('input');
      [part.voice,part.octave]=row.querySelectorAll('select');
      part.voice.options[0].textContent='Track’s own ('+E.VOICES[part.events[0].voice].label+')';
      part.readout=row.querySelector('output');
      row.oninput=setLevels;
      list.append(row);
    }
    setLevels();
  }
  function open(){
    const now=new Date(), local=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    date.max=local(now);
    date.min=local(new Date(+now-14*86400000));
    date.value=date.max;
    dialog.showModal();
    show();
    build();
  }
  date.onchange=build;
  timing.onchange=setLevels;
  window.addEventListener('resize',()=>{if(dialog.open)draw();});
  field('stopMix').onclick=()=>{cancel();draw();status.textContent='Stopped.';};
  field('closeMix').onclick=()=>dialog.close();
  dialog.onclose=()=>{cancel();parts=[];mix=null;list.replaceChildren();};
  render.onclick=()=>{
    cancel();
    const job=plan();
    if(!job.events.length)return setLevels();
    if(settings.backing!=='none')job.backing=settings.backing==='mixer'?window.MixerState.settings().track:{style:settings.backing};
    render.disabled=true;
    status.textContent='Rendering locally…';
    const fail=message=>{cancel();status.textContent=message;};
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
          (player.hidden?' Message audio is disabled. Download to listen.':'');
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
  window.DayMixer={open,stop:cancel,checkRadio:identity=>{if(dialog.open && scope!==identity)dialog.close();}};
})();
