// Shared policy for musical notes, samples and isolated program players.
// Track keys are the stable sound preference keys. null denotes the backing bus.
(function(root){
  'use strict';
  const tracks=new Map(), listeners=new Set(), outputs=new Set(), solos=new Set();
  let stopped=false,generation=0,replayGeneration=0,radio,master=100,backing=100;
  let replay=false,liveDuringReplay=true;
  const percent=(x,fallback)=>Number.isFinite(x)?Math.min(100,Math.max(0,x)):fallback;
  function notify(kind='change',key,source){
    for(const fn of listeners){
      try{fn({kind,key,source});}catch(error){console.error('Mixer listener',error);}
    }
  }
  function track(key){return {...(tracks.get(key)||{level:100,mute:false,solo:false})};}
  function gain(key){
    if(stopped)return 0;
    if(key===null)return backing*master/10000;
    if(key===undefined)return master/100;
    const state=tracks.get(key);
    if(state?.mute || (solos.size && !solos.has(key)))return 0;
    return (state?.level??100)*master/10000;
  }
  function allowed(key,source){
    return gain(key)>0 && (source!=='live'||!replay||liveDuringReplay);
  }
  function update(){
    for(const output of outputs)output.set(gain(output.key));
    root.TrackStudio?.updateLevels();
    notify();
  }
  function setTrack(key,patch){
    const old=track(key);
    const state={level:percent(patch.level,old.level),mute:patch.mute??old.mute,solo:patch.solo??old.solo};
    if(state.level===old.level && state.mute===old.mute && state.solo===old.solo)return;
    tracks.set(key,state);
    if(state.solo)solos.add(key);else solos.delete(key);
    if(old.solo!==state.solo)root.MixerClock?.cancelAll();
    else if(!gain(key))root.MixerClock?.cancelKey(key);
    update();
  }
  function bind(key,set){
    const output={key,set};
    outputs.add(output);
    set(gain(key));
    return ()=>outputs.delete(output);
  }
  function schedule(key,source,render,lookaheadMs=0){
    if(!allowed(key,source))return;
    const stamp=generation,playbackStamp=replayGeneration;
    const play=(delay=0)=>{
      if(stamp!==generation || (source==='replay' && playbackStamp!==replayGeneration) || !allowed(key,source))return;
      render(delay);
      if(key!==undefined)notify('activity',key,source);
    };
    if(root.MixerClock && source!=='preview'){
      root.MixerClock.schedule(play,{key,replay:source==='replay',lookaheadMs});
    }else play();
  }
  function cancelReplay(){
    replayGeneration++;
    root.MixerClock?.cancelReplay();
    root.MessageMusic?.cancelReplay();
    root.TrackStudio?.cancelReplay();
  }
  function silence(){
    generation++;
    replayGeneration++;
    // A failed renderer must not prevent disposal of the others.
    for(const stop of [
      ()=>root.MixerClock?.cancelAll(),
      ()=>root.ChannelAudio?.stopAll(),
      ()=>root.MessageMusic?.stop(true),
      ()=>root.TrackStudio?.stopAll(),
      ()=>root.BackingTrack?.silence(),
      ()=>root.DayMixer?.stop()
    ]){
      try{stop();}catch(error){console.error('Audio cleanup',error);}
    }
    notify();
  }
  function resetRadio(identity){
    if(radio===identity)return;
    const initial=radio===undefined;
    radio=identity;
    if(!initial){
      silence();
      root.TrackStudio?.clearDrafts();
    }
    tracks.clear();solos.clear();
    master=backing=100;
    liveDuringReplay=true;
    update();
  }
  root.MixerRouter={
    gain,track,bind,allowed,schedule,setTrack,silence,cancelReplay,resetRadio,notify,
    subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},
    stopAll(){stopped=true;silence();},
    resume(){stopped=false;root.MessageMusic?.setPaused(false);update();},
    get generation(){return generation;},get stopped(){return stopped;},
    get master(){return master;},get backing(){return backing;},
    setMaster(x){master=percent(x,master);if(!master)root.MixerClock?.cancelAll();update();},
    setBacking(x){backing=percent(x,backing);update();},
    setReplay(running,allow=liveDuringReplay){replay=!!running;liveDuringReplay=!!allow;root.BackingTrack?.playback(replay);},
    setLiveDuringReplay(value){liveDuringReplay=!!value;notify();},
    get liveDuringReplay(){return liveDuringReplay;}
  };
})(window);
