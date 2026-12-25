// Day Mix uses a snapshot of the main client's retained timeline, never the live transport.
(()=>{
  'use strict';
  const dialog=document.createElement('dialog');
  dialog.id='dayMixer';
  dialog.setAttribute('aria-labelledby','mixHeading');
  dialog.innerHTML=`
    <div class="mixHead"><h2 id="mixHeading">Mixer · Day Mix</h2><button type="button" id="closeMix">Close</button></div>
    <p>Turn incoming messages into a local WAV. Choose a day from the last two weeks. Muted, hidden and silent conversations stay out. Files and Strudel programs are replaced by built-in tones.</p>
    <div class="mixHead">
      <label>Local date <input type="date" id="mixDate"></label>
      <label>Length <select id="mixLength"><option value="60">1 minute</option><option value="120">2 minutes</option><option value="240" selected>4 minutes</option><option value="480">8 minutes</option></select></label>
      <label>Timing <select id="mixTiming"><option value="trim">First to last message</option><option value="full">Midnight to midnight</option></select></label>
    </div>
    <p class="mixNote">Times follow the timeline. Today and the oldest day may be incomplete. Adjusting this mix leaves live alerts unchanged.</p>
    <div id="mixTracks"></div>
    <div class="mixHead"><button type="button" id="renderMix">Render WAV</button>
      <button type="button" id="stopMix">Stop mix</button><a id="saveMix" hidden>Download WAV</a></div>
    <p id="mixStatus" role="status"></p><audio id="mixPlayer" controls hidden></audio>`;
  document.body.append(dialog);
  const field=id=>dialog.querySelector('#'+id);
  const date=field('mixDate'),length=field('mixLength'),timing=field('mixTiming');
  const list=field('mixTracks'),status=field('mixStatus'),save=field('saveMix');
  const player=field('mixPlayer'),render=field('renderMix');
  let worker,url,parts=[],scope;
  function cancel(){
    if(worker){worker.terminate();worker=null;}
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
  }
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
      row.innerHTML='<legend></legend><label>Level <input type="range" min="0" max="100" value="80"> <output></output></label> <label><input type="checkbox"> Mute</label> <label><input type="checkbox"> Solo</label>';
      row.querySelector('legend').textContent=part.name+' · '+part.events.length+' · '+part.events[0].voice;
      [part.level,part.mute,part.solo]=row.querySelectorAll('input');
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
    build();
  }
  date.onchange=build;
  length.onchange=timing.onchange=setLevels;
  field('stopMix').onclick=()=>{cancel();status.textContent='Stopped.';};
  field('closeMix').onclick=()=>dialog.close();
  dialog.onclose=()=>{cancel();parts=[];list.replaceChildren();};
  render.onclick=()=>{
    cancel();
    const [from,to]=window.DayMix.dayBounds(date.value);
    const events=parts.flatMap(part=>part.gain?part.events.map(e=>({...e,level:part.gain})):[]);
    if(!events.length)return setLevels();
    render.disabled=true;
    status.textContent='Rendering locally…';
    const fail=message=>{cancel();status.textContent=message;};
    try{
      const job=worker=new Worker('/day-mix.js');
      job.onerror=()=>{if(worker===job)fail('Rendering failed. Try a shorter mix.');};
      job.onmessage=({data:result})=>{
        if(worker!==job)return;
        if(result.error)return fail(result.error);
        job.terminate();worker=null;render.disabled=false;
        url=URL.createObjectURL(new Blob([result.buffer],{type:'audio/wav'}));
        save.download='Farscape-'+date.value+'.wav';
        save.href=player.src=url;
        save.hidden=false;
        player.hidden=window.MixerRouter?.stopped||!soundSettings.enabled || !soundSettings.messages || !soundSettings.volume;
        player.volume=soundSettings.volume/100;
        status.textContent=result.played+' notes rendered. '+result.skipped+' skipped at the eight-voice limit.'+
          (player.hidden?' Message audio is disabled. Download to listen.':'');
      };
      job.postMessage({from,to,events,seconds:Number(length.value),trim:timing.value==='trim'});
    }catch{fail('Your browser could not start the audio worker.');}
  };
  for(const anchor of [$('playbackSpeed'),$('messageSoundStatus')]){
    const button=document.createElement('button');
    button.type='button';button.textContent='Day Mix';button.title='Open Mixer to turn a day into a WAV';
    button.onclick=open;anchor.after(button);
  }
  window.DayMixer={open,stop:cancel,checkRadio:identity=>{if(dialog.open && scope!==identity)dialog.close();}};
})();
