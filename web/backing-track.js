// Farscape's own backing track: an eight-bar loop rendered by a worker and looped on the shared audio context.
// It needs no AudioWorklet, so it also works on plain LAN HTTP. Day Mix renders the same recipe into a WAV.
(function(root){
  'use strict';
  // LOUDNESS sits the loop under message notes at equal fader settings.
  const FADE=.06,QUIET=60000,LOUDNESS=.45;
  function createPlayer(env){
    const reasons=new Set(),listeners=new Set();
    let settings={enabled:true,messages:true,volume:100},bus,unbind,current,job,wanted='',playing='',debounce,quiet,ticker;
    let held=false,replaying=false,message='';
    const ENGINE=env.MixEngine,later=env.setTimeout.bind(env),clear=env.clearTimeout.bind(env);
    const context=()=>env.ChannelAudio.getAudioContext(env);
    const config=()=>{const values=env.MixerState.settings();return {recipe:values.track,bpm:values.bpm};};
    const allowed=()=>!env.MixerRouter?.stopped && settings.enabled && settings.messages && settings.volume>0 && !env.MessageMusic?.paused;
    const notify=()=>{for(const fn of listeners)fn();env.MixerRouter?.notify();};
    const status=()=>message|| (current?'Playing':reasons.size?'Rendering…':'Stopped');
    // Only what is heard matters here: switching the automatic options must not restart the loop.
    function signature({recipe,bpm}){
      const {withPlayback,withLive,fitNotes,...sound}=recipe;
      return JSON.stringify([sound,bpm]);
    }
    function stopJob(){
      if(job){job.terminate();job=null;}
      wanted='';
      clear(debounce);
    }
    function fade(node,at,now){
      try{
        node.gain.gain.cancelScheduledValues(now);
        node.gain.gain.setValueAtTime(1,Math.max(now,at));
        node.gain.gain.linearRampToValueAtTime(0,Math.max(now,at)+FADE);
        node.source.stop(Math.max(now,at)+FADE+.02);
      }catch{node.source.disconnect();}
    }
    function halt(quickly){
      stopJob();
      reasons.clear();
      clear(quiet);
      env.clearInterval(ticker);
      playing='';
      const old=current,output=bus,release=unbind;
      current=bus=unbind=null;
      if(!old&&!output)return;
      release?.();
      if(quickly||!old){
        try{old?.source.stop();}catch{}
        output?.disconnect();
      }else{
        const now=output.context.currentTime;
        output.gain.cancelScheduledValues(now);
        output.gain.setTargetAtTime(0,now,.12);
        try{old.source.stop(now+.8);}catch{}
        later(()=>output.disconnect(),900);
      }
    }
    function connect(ctx){
      if(bus)return;
      bus=ctx.createGain();
      bus.gain.value=0;
      bus.connect(env.ChannelAudio.getOutput?.(ctx)||ctx.destination);
      unbind=env.MixerRouter?.bind(null,()=>level());
      level();
    }
    // Strip level × master volume, applied once each.
    function level(){
      if(bus)bus.gain.setTargetAtTime(LOUDNESS*settings.volume/100*(env.MixerRouter?.gain(null)??1),bus.context.currentTime,.03);
    }
    function align(){
      if(!current)return;
      const ctx=bus.context;
      env.MixerClock?.align?.(env.performance.now()+(current.at-ctx.currentTime)*1000);
    }
    function swap(loop,bpm){
      const ctx=context();
      connect(ctx);
      const buffer=ctx.createBuffer(1,loop.samples.length,loop.rate);
      buffer.copyToChannel(loop.samples,0);
      const source=ctx.createBufferSource(),gain=ctx.createGain();
      source.buffer=buffer;source.loop=true;
      source.connect(gain);gain.connect(bus);
      const now=ctx.currentTime;
      let at=now+.08;
      if(current){
        // Change on the next bar of what is playing.
        const bar=240/current.bpm;
        at=current.at+Math.ceil((at-current.at)/bar)*bar;
        if(current.at>now){try{current.source.stop();}catch{}current.source.disconnect();}
        else fade(current,at,now);
      }
      // A loop can begin in the middle of a wrapped note.
      gain.gain.setValueAtTime(0,now);
      gain.gain.setValueAtTime(0,at);
      gain.gain.linearRampToValueAtTime(1,at+.015);
      source.start(at);
      source.onended=()=>{source.disconnect();gain.disconnect();};
      current={source,gain,at,bpm};
      align();
      env.clearInterval(ticker);
      // The audio and page clocks drift apart slowly. Keep message notes on the beat you hear.
      ticker=env.setInterval(align,10000);
    }
    function render(){
      const next=config(),key=signature(next);
      if(key===wanted||(key===playing&&!job))return;
      if(job)job.terminate();
      wanted=key;
      const ctx=context(),mine=job=new env.Worker('/day-mix.js');
      const fail=text=>{if(job!==mine)return;halt(true);message=text;notify();};
      mine.onerror=()=>fail('The backing track could not be rendered.');
      mine.onmessage=({data})=>{
        if(job!==mine)return;
        if(data.error)return fail(data.error);
        mine.terminate();job=null;wanted='';
        if(!reasons.size||!allowed())return halt(true);
        try{swap(data,next.bpm);}catch{return fail('This browser could not play the backing track.');}
        playing=key;
        notify();
        // The recipe may have changed while this one was rendering.
        if(signature(config())!==key)render();
      };
      mine.postMessage({loop:{...next,rate:ctx.sampleRate}});
    }
    async function begin(reason){
      if(reasons.has(reason))return true;
      reasons.add(reason);
      message='';
      notify();
      let ready=false;
      try{ready=await env.ChannelAudio.unlock();}catch{}
      if(!reasons.has(reason))return false;
      if(!ready||context()?.state!=='running'){
        reasons.delete(reason);
        if(!reasons.size)halt(true);
        message='Click or tap the page, then press play.';
        notify();
        return false;
      }
      // One backing at a time.
      env.MessageMusic?.stopBacking();
      if(!current){
        try{render();}catch{halt(true);message='This browser could not start the audio worker.';}
      }
      notify();
      return true;
    }
    function release(reason){
      if(!reasons.delete(reason))return;
      if(!reasons.size)halt(false);
      notify();
    }
    const automatic=()=>!held && allowed() && !env.TrackStudio?.hasBacking;
    function playback(running){
      const started=running&&!replaying;
      replaying=running;
      if(started)held=false;
      if(running && config().recipe.withPlayback && automatic())begin('playback');
      else if(!running||!config().recipe.withPlayback)release('playback');
    }
    function live(){
      if(!config().recipe.withLive || !automatic())return;
      begin('live');
      clear(quiet);
      quiet=later(()=>release('live'),QUIET);
    }
    function play(){
      if(!allowed()){
        message=env.MixerRouter?.stopped?'Resume alerts first.':env.MessageMusic?.paused?'Resume music first.':'Turn on message sounds and raise the volume first.';
        notify();
        return Promise.resolve(false);
      }
      held=false;
      if(env.TrackStudio?.hasBacking)env.TrackStudio.stop(null);
      return begin('manual');
    }
    // Pressing stop also keeps the automatic options quiet until playback restarts or play is pressed.
    function stop(){held=true;message='';halt(false);notify();}
    env.MixerRouter?.subscribe(event=>{if(event.kind==='activity'&&event.source==='live')live();});
    return {
      play,stop,playback,
      toggle(){return reasons.size?stop():play();},
      silence(){message='';halt(true);},
      changed(){
        if(!config().recipe.withLive)release('live');
        if(replaying)playback(true);else release('playback');
        if(reasons.size&&(current||job)){clear(debounce);debounce=later(()=>{if(reasons.size)render();},180);}
        notify();
      },
      configure(next){settings=next;if(!allowed()){if(reasons.size||current)halt(true);}else level();notify();},
      // Keep message notes in the key of the backing they are heard with.
      fit(midi){
        if(!current)return midi;
        const {recipe}=config();
        return recipe.fitNotes?ENGINE.fit(midi,recipe.key,recipe.scale):midi;
      },
      subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},
      get playing(){return !!current;},get active(){return reasons.size>0;},get status(){return status();}
    };
  }

  const option=(value,label)=>`<option value="${value}">${label}</option>`;
  function mount(host){
    const E=root.MixEngine,player=root.BackingTrack,state=root.MixerState;
    host.innerHTML=`
      <div class="mx-line">
        <button type="button" class="mx-primary" data-bt="play">▶ Play backing track</button>
        <label>Style <select data-bt="style">${Object.entries(E.STYLES).map(([id,s])=>option(id,s.label)).join('')}</select></label>
        <button type="button" data-bt="vary" title="Same style, new notes and chords">New variation</button>
        <span class="mx-caption" data-bt="status" role="status"></span>
      </div>
      <p data-bt="about"></p>
      <div class="mx-line">
        <label><input type="checkbox" data-bt="withPlayback"> Play during timeline playback</label>
        <label><input type="checkbox" data-bt="withLive"> Play while live messages arrive</label>
      </div>
      <details><summary>Shape the track</summary>
        <div class="mx-line">
          <label>Key <select data-bt="key">${E.KEYS.map((k,i)=>option(i,k)).join('')}</select></label>
          <label>Scale <select data-bt="scale">${Object.entries(E.SCALES).map(([id,s])=>option(id,s.label)).join('')}</select></label>
          <label><input type="checkbox" data-bt="fitNotes"> Keep message notes in key</label>
        </div>
        <div class="mx-knobs">${[['swing','Swing'],['energy','Energy'],...Object.entries(E.PARTS)].map(([id,label])=>
          `<label>${label} <input type="range" min="0" max="100" step="5" data-bt="${id}"><output></output></label>`).join('')}</div>
        <p>Tempo is the Mixer’s BPM. Choose a grid above to land live and replayed notes on the beat. Lower the energy to strip parts away.</p>
        <div class="mx-line"><button type="button" data-bt="code">Open as Strudel code</button><button type="button" data-bt="save">Download loop (WAV)</button></div>
      </details>`;
    const ui=Object.fromEntries([...host.querySelectorAll('[data-bt]')].map(node=>[node.dataset.bt,node]));
    const now=()=>state.settings().track;
    function patch(values,extra={}){
      const track=now();
      state.configure({...extra,track:{...track,...values,parts:{...track.parts,...values.parts}}});
      player.changed();
      root.MixerController?.sync();
    }
    ui.play.onclick=()=>player.toggle();
    // A style brings its own tempo and swing; both can then be changed.
    ui.style.onchange=()=>{const s=E.STYLES[ui.style.value];patch({style:ui.style.value,swing:s.swing},{bpm:s.bpm});};
    ui.vary.onclick=()=>patch({variation:now().variation%999+1});
    for(const id of ['withPlayback','withLive','fitNotes'])ui[id].onchange=()=>patch({[id]:ui[id].checked});
    for(const id of ['key','scale'])ui[id].onchange=()=>patch({[id]:id==='key'?Number(ui.key.value):ui.scale.value});
    for(const id of ['swing','energy',...Object.keys(E.PARTS)]){
      ui[id].oninput=()=>{ui[id].nextElementSibling.textContent=ui[id].value+'%';};
      ui[id].onchange=()=>patch(E.PARTS[id]?{parts:{[id]:Number(ui[id].value)}}:{[id]:Number(ui[id].value)});
    }
    ui.code.onclick=()=>host.dispatchEvent(new CustomEvent('backing-code',{detail:E.toStrudel(now(),state.settings().bpm)}));
    ui.save.onclick=()=>{
      ui.save.disabled=true;
      const done=text=>{worker.terminate();ui.save.disabled=false;if(text)ui.status.textContent=text;};
      const worker=new Worker('/day-mix.js');
      worker.onerror=()=>done('Could not render the loop.');
      worker.onmessage=({data})=>{
        if(data.error)return done(data.error);
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([E.wav(data.samples,data.rate,true)],{type:'audio/wav'}));
        link.download='Farscape-backing-'+now().style+'.wav';link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),1500);
        done();
      };
      worker.postMessage({loop:{recipe:now(),bpm:state.settings().bpm,rate:44100}});
    };
    function draw(){
      const track=now();
      ui.play.textContent=player.active?'■ Stop backing track':'▶ Play backing track';
      ui.play.setAttribute('aria-pressed',String(player.active));
      if(ui.status.textContent!==player.status)ui.status.textContent=player.status;
      ui.about.textContent=E.STYLES[track.style].about+' · variation '+track.variation;
      for(const id of ['withPlayback','withLive','fitNotes'])ui[id].checked=track[id];
      for(const id of ['style','key','scale'])ui[id].value=String(track[id]);
      for(const id of ['swing','energy',...Object.keys(E.PARTS)])if(document.activeElement!==ui[id]){
        ui[id].value=E.PARTS[id]?track.parts[id]:track[id];
        ui[id].nextElementSibling.textContent=ui[id].value+'%';
      }
    }
    draw();
    return draw;
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={createPlayer};
  if(root&&root.document){
    root.BackingTrack=createPlayer(root);
    root.BackingTrack.mount=mount;
  }
})(typeof window==='undefined'?null:window);
