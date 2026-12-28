// Bridge the existing radio session, timeline transport and sound records into the Mixer.
(()=>{
  'use strict';
  const router=window.MixerRouter,state=window.MixerState;
  const root=$('mixerView'),emergency=$('mixerEmergency');
  let mixer,radio,presets=[],frame=0,revision=0;
  function tracks(){
    const rows=[],order=new Map(trackOrder.map((k,i)=>[k,i]));
    for(const [id,stable] of [...channelPreferenceIds,...contactPreferenceIds]){
      const kind=trackKind(id);
      if(!['channel','dm','room'].includes(kind)||!shownOnTimeline(kind,id))continue;
      const position=trackKey(kind,id),key=kind==='channel'?stable:kind+':'+stable;
      const record=conversationRecords.get(key);
      rows.push({key,id,kind,name:trackNameOf(kind,id)||kind,group:trackGroupById(trackGroupOf(position))?.name||'',
        color:trackColor(kind,id),emoji:channelEmojis[key]||'',hidden:hiddenTracks.has(position),muted:chatIsMuted(id),
        mode:record?.mode||channelSoundModes[key]||(channelSoundKeys[key]?'custom':'default'),
        position:order.get(position)??Infinity,...state.track(key)});
    }
    return rows.sort((a,b)=>a.position-b.position);
  }
  // People heard on a track, newest first, for choosing their notes.
  function senders(key){
    const track=tracks().find(t=>t.key===key),names=new Set();
    if(track)for(let i=data.length-1;i>=0&&names.size<30;i--){
      const message=data[i];
      if(message[0]===track.id && message[2] && !isOutgoingMessage(message))names.add(message[2]);
    }
    return [...names];
  }
  // A soloed track that left the timeline would silence the others with no control in sight.
  function dropHiddenSolo(){
    for(const [id,stable] of [...channelPreferenceIds,...contactPreferenceIds]){
      const kind=trackKind(id),key=kind==='channel'?stable:kind+':'+stable;
      if(stable && state.track(key).solo && !shownOnTimeline(kind,id))state.setTrack(key,{solo:false});
    }
  }
  const mount=()=>mixer||(mixer=window.MixerView.mount(root,action));
  function refresh(){
    frame=0;
    dropHiddenSolo();
    emergency.textContent=router.stopped?'Resume alerts':'Stop audio';
    emergency.title=router.stopped?'Resume alerts without restarting loops':'Stop all Farscape audio';
    emergency.setAttribute('aria-label',emergency.title);
    emergency.classList.toggle('latched',router.stopped);
    if(mode!=='mixer')return;
    mount();
    const config=state.settings(),clock=window.MixerClock.status();
    mixer.update({scope:radio||'',tracks:tracks(),master:soundSettings.volume,backing:config.backingLevel,
      bpm:config.bpm,grid:config.grid,stopped:router.stopped,connected:radioReady,playing:playbackRunning,
      liveDuringReplay:config.allowLive,replayEnabled:!!soundSettings.musicReplay,audioEnabled:soundSettings.enabled && soundSettings.messages,
      presets,senders,queued:clock.queued,dropped:clock.dropped});
  }
  function sync(){
    if(!frame)frame=requestAnimationFrame(refresh);
  }
  async function loadPresets(){
    const stamp=++revision;
    const list=await state.list();
    if(stamp===revision){presets=list;sync();}
  }
  function scope(identity){
    const next=identity||null;
    if(next===radio)return;
    if(radio!==undefined && playbackRunning)pausePlayback();
    if(radio!==undefined){playbackQueue=[];playbackIndex=-1;cueTime=null;playheadTime=null;}
    radio=next;
    router.resetRadio(next);
    state.scope(next);
    presets=[];
    loadPresets().catch(()=>{});
    sync();
  }
  async function setMode(key,value){
    const before=radio;
    const record=await readConversationRecord(key);
    if(before!==radio || !tracks().some(t=>t.key===key))throw Error('Track changed. Choose the track again.');
    if(value==='custom' && !record.blob)throw Error('Choose an audio file in the track palette first.');
    const saved=await channelAudioStore.saveRecord(key,record.revision,
      {blob:record.blob||null,mode:value,emoji:record.emoji||''},record.legacyKey);
    if(before!==radio)return;
    ++conversationRefreshGeneration;
    applyConversationRecord(key,saved);
    try{localStorage.setItem('farscape.conversation-records.changed.v1',String(Date.now())+Math.random());}catch{}
    sync();
  }
  async function action(type,p={}){
    const key=p.key==='backing'?null:p.key;
    switch(type){
      case 'dayMix':window.DayMixer.open();break;
      case 'settings':$('radioButton').click();selectSettingsPage('sounds');break;
      case 'stopAll':router.stopAll();if(playbackRunning)pausePlayback();break;
      case 'resume':
        router.resume();
        $('musicStop').textContent='Stop music';
        $('messageSoundStatus').textContent='';
        break;
      case 'playReplay':
        if(!playbackRunning){
          if(!Number.isFinite(cueTime)){
            const eligible=data.filter(m=>!isOutgoingMessage(m)&&!hiddenTracks.has(trackKey(trackKind(m[0]),m[0])));
            const first=playbackDirection()<0?eligible.at(-1):eligible[0];
            if(first)cueTime=playheadTime=first[1];
          }
          togglePlayback();
          if(!playbackRunning)throw Error('Set a cue near incoming messages on the timeline.');
        }
        break;
      case 'pauseReplay':pausePlayback();break;
      case 'stopReplay':stopPlayback();break;
      case 'master':setSoundSettings({volume:p.level});break;
      case 'backing':state.configure({backingLevel:p.level});break;
      case 'track':
        if('mode' in p.patch)await setMode(key,p.patch.mode);
        else state.setTrack(key,p.patch);
        break;
      case 'clock':state.configure(p);break;
      case 'liveDuringReplay':state.configure({allowLive:p.enabled});break;
      case 'replayEnabled':
        setSoundSettings({musicReplay:p.enabled});
        if(!p.enabled)router.cancelReplay();
        break;
      case 'draft':
        window.TrackStudio.saveDraft(key,p.source);
        await state.saveDraft(key,p.source);
        return;
      case 'savePreset':await state.save(p);await loadPresets();break;
      case 'duplicatePreset':await state.duplicate(p.id,p.name);await loadPresets();break;
      case 'renamePreset':await state.rename(p.id,p.name,presets.find(preset=>preset.id===p.id)?.revision);await loadPresets();break;
      case 'deletePreset':await state.remove(p.id,presets.find(preset=>preset.id===p.id)?.revision);await loadPresets();break;
      case 'previewTone':{
        if(router.stopped||!soundSettings.enabled||!soundSettings.messages||!soundSettings.volume)
          throw Error('Resume alerts and enable message sounds at a nonzero volume.');
        const track=tracks().find(t=>t.key===key);
        if(!track || !router.gain(key))throw Error('Check the track level, mute and solo controls.');
        const generation=router.generation;
        await window.ChannelAudio.unlock();
        if(generation!==router.generation)return;
        if(track.mode==='silent')throw Error('Select a sound for this silent track.');
        if(['custom','ping','double','bell'].includes(track.mode)){
          const file=track.mode==='custom'?(await readConversationRecord(key)).blob:messageSoundFor(track.mode);
          if(!file)throw Error('The saved sound is unavailable.');
          if(generation===router.generation)await window.ChannelAudio.play(file,window,2000,soundSettings.volume/100,key,'preview');
          return;
        }
        const voice=track.mode;
        window.MessageMusic.play({...soundSettings,defaultSound:'musical'},key,[[0,0,p.sender||'Mesh','x'.repeat(p.length||0)]],{preview:true,mode:voice});
        break;
      }
      default:throw Error('Unknown mixer action.');
    }
    sync();
  }
  emergency.onclick=()=>action(router.stopped?'resume':'stopAll');
  router.subscribe(event=>{if(event.kind==='change')sync();});
  // Another browser changed something, or saving failed.
  window.MixerStore.subscribe(changed=>{
    if(changed.some(key=>key.startsWith('preset:')))loadPresets().catch(()=>{});
    sync();
  });
  // Update counters independently from the editor so typing and slider drags keep focus.
  let lastStats='';
  setInterval(()=>{
    if(mode!=='mixer'||document.hidden||!mixer)return;
    const {queued,dropped}=window.MixerClock.status(),signature=queued+'/'+dropped;
    if(signature!==lastStats){lastStats=signature;sync();}
  },500);
  window.MixerController={sync,mount,keys:()=>tracks().map(t=>trackKey(t.kind,t.id)),scope,action};
  scope(lastState?.radioIdentity);
  sync();
})();
