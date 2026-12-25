// User programs run only in opaque-origin frames. Never send chat text or identifiers.
window.TrackStudio=(()=>{
  'use strict';
  const sessions=new Map(), drafts=new Map();
  let settings={}, trackKey;
  // Portable synth-only examples. No radio data, samples or initialization code.
  const presets=[
    ['track','Dewdrop','note("<76 83 79 74>").s("sine").attack(.004).decay(.14).sustain(0).release(.1).gain(.34)'],
    ['track','Copper wire','note("<50 57 55 62>").s("triangle").lpf(850).decay(.22).sustain(0).gain(.24)'],
    ['track','Twin sparks','note("<[72 79] [74 81] [69 76]> ~ ~ ~").s("sine").decay(.08).sustain(0).gain(.27)'],
    ['track','Soft beacon','note("<[60,67] [62,69] [55,64]> ~ ~ ~").s("triangle").attack(.05).release(.3).gain(.13)'],
    ['backing','Night ferry','note("<[48,55,64] [45,52,60] [41,48,57] [43,50,62]>").s("sine").attack(.35).release(.65).gain(.09)'],
    ['backing','Relay lights','note("<60 57 62 55> ~ 67 [~ 71] ~ 64 ~ 69").s("triangle").decay(.13).sustain(0).gain(.14)'],
    ['backing','Low tide','note("<36 41 38 43> ~ [~ 43] ~").s("triangle").lpf(330).attack(.02).release(.25).gain(.23)'],
    ['backing','Switchyard','stack(\n  note("36 ~ 36 [~ 43]").s("sine").decay(.16).sustain(0).gain(.24),\n  note("~ 78 ~ [81 74]").s("triangle").decay(.04).sustain(0).gain(.08)\n)']
  ].map(([kind,name,source],i)=>({id:'builtin:'+i,kind,name,source}));
  // Fetch in the parent so opaque frames need no CORS access to the radio host.
  // Only the sandbox evaluates the runtime. Share one verified download per tab.
  let runtime;
  function localPlayer(){
    if(!runtime)runtime=fetch('/vendor/strudel/web-1.4.0.js',{integrity}).then(async response=>{
      if(!response.ok)throw Error('Missing runtime');
      const blob=await response.blob();
      return new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onerror=()=>reject(reader.error);
        reader.onload=()=>resolve(page.replace('LOCAL_RUNTIME',()=>reader.result));
        reader.readAsDataURL(blob);
      });
    }).catch(error=>{runtime=null;throw error;});
    return runtime;
  }
  function runner(){
    const button=document.querySelector('button');
    const report=(kind,text)=>parent.postMessage({kind,text},'*');
    let program,loop,level,repl,pattern,cycle=0,ctx,playingReplay=false;
    // Each opaque player owns its graph. The pinned runtime exposes its final gain,
    // allowing faders and mute to affect long releases without altering pattern code.
    function updateLevel(initial=false){
      const gain=strudel.getSuperdoughAudioController().output.destinationGain.gain;
      if(initial)gain.value=level;
      else gain.setTargetAtTime(level,ctx.currentTime,.005);
    }
    function output(hap,time,cps){
      return strudel.webaudioOutput(hap,time,cps);
    }
    function hit({preview=false,replay=false,replayCycle=0,delay=0,pitch=0,duration=1}={}){
      const cps=Math.max(0.5,Number(repl.scheduler.cps)||0.5);
      const now=ctx.currentTime+(preview ? .24 : Math.max(.04,delay||.08));
      const position=preview?0:replay?Math.max(0,Math.trunc(replayCycle)||0):cycle++;
      const events=pattern.queryArc(position,position+1).filter(h=>h.hasOnset()).slice(0,32);
      playingReplay=replay;
      for(const hap of events){
        const start=now+(Number(hap.whole.begin)-position)/cps;
        if(!pitch && duration===1)output(hap,start,cps);
        else {
          hap.ensureObjectValue();
          const value={...hap.value};
          if(pitch && typeof value.note==='number')value.note+=pitch;
          else if(pitch && typeof value.freq==='number')value.freq*=2**(pitch/12);
          strudel.superdough(value,start,hap.duration*duration/cps,cps,Number(hap.whole.begin));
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
      level=data.level;
      if(data.kind==='hit' && pattern && !loop)return hit(data);
      if(data.kind==='volume' && pattern)return updateLevel();
      if(data.kind==='cancelReplay' && playingReplay){
        playingReplay=false;
        strudel.getSuperdoughAudioController().reset();
        updateLevel(true);
        return;
      }
      if(data.kind!=='setup')return;
      program=data.program;
      loop=data.loop;
      if(!window.initStrudel)return fail('Could not start the local Strudel runtime.');
      ctx=new AudioContext();
      repl=await initStrudel({audioContext:ctx,onSchedule:output});
      if(data.samples){
        const maps=['tidal-drum-machines','piano','Dirt-Samples','vcsl','mridangam'];
        await Promise.all(maps.map(name=>strudel.samples(
          'https://raw.githubusercontent.com/felixroos/dough-samples/main/'+name+'.json')));
      }
      button.textContent=loop?'Play loop':'Enable track and preview';
      button.disabled=false;
    };
    button.onclick=async()=>{
      try{
        button.disabled=true;
        await strudel.initAudioOnFirstClick();
        await strudel.getAudioContext().resume();
        updateLevel(true);
        pattern=await repl.evaluate(program,loop);
        if(!pattern)throw repl.state.evalError||Error('No pattern returned.');
        if(!loop)hit({preview:true});
        report('ready',loop?'Playing':'Enabled');
      }catch(err){fail(err);}
    };
    report('loaded','');
  }
  const integrity='sha384-r7G7LY2jBxNYD8w66e+mddohGtN2TUPDfHE6YyuuEjQuf6tXzQ1W2h+RNRJBobFr';
  const page=`<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; connect-src https://raw.githubusercontent.com https://cdn.jsdelivr.net; worker-src data: blob:; style-src 'unsafe-inline'">
    <style>body{margin:0}button{padding:6px 12px}</style>
    <button disabled>Loading Strudel…</button>
    <script src="LOCAL_RUNTIME" integrity="${integrity}"></script>
    <script>(${runner.toString()})()</script>`;
  const pending=new Map(),previews=new Map(),errors=new Map();
  const router=()=>window.MixerRouter;
  function dispose(map,key){
    const session=map.get(key);
    if(!session)return;
    map.delete(key);
    clearTimeout(session.timeout);
    clearTimeout(session.previewTimeout);
    session.frame.remove();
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
  function post(session,kind,fields={}){
    const level=settings.volume/100*(router()?.gain(session.key)??1);
    session.frame.contentWindow?.postMessage({kind,level,...fields,
      ...(kind==='setup'?{samples:session.samples,program:session.program,loop:session.loop}:{})},'*');
  }
  function fail(session,message){
    errors.set(session.key,String(message).slice(0,300));
    dispose(session.ready?(session.preview?previews:sessions):pending,session.key);
    refresh();
  }
  function state(key){
    if(pending.has(key))return 'loading';
    const active=previews.get(key)||sessions.get(key);
    if(active)return active.preview?'preview':active.loop?'playing':'ready';
    return errors.has(key)?'failed':'stopped';
  }
  function load(key,program,container,{samples=false,preview=false}={}){
    const reject=message=>{errors.set(key,message);refresh();return false;};
    if(router()?.stopped||!settings.enabled||!settings.messages||!settings.volume||window.MessageMusic?.paused)
      return reject('Enable message audio and resume music first.');
    if(!program.trim()||program.length>65536)return reject('Enter a pattern of at most 65,536 characters.');
    if(key===undefined||key==='')return reject('Select a track first.');
    dispose(pending,key);
    if(sessions.size+pending.size+previews.size>=9)return reject('Stop a player before loading another.');
    errors.delete(key);
    drafts.set(key,program);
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
    const session={key,frame,program,samples,preview,loop:key===null};
    pending.set(key,session);
    session.timeout=setTimeout(()=>fail(session,'Strudel timed out. Check your connection and reload the pattern.'),60000);
    container.append(frame);
    refresh();
    return true;
  }
  window.addEventListener('message',event=>{
    for(const map of [pending,sessions,previews])for(const [key,session] of map){
      if(!event.source || event.source!==session.frame.contentWindow)continue;
      const {kind,text}=event.data||{};
      if(kind==='loaded'&&!session.sent){
        session.sent=true;
        post(session,'setup');
      }
      if(kind==='ready' && map===pending && session.sent){
        clearTimeout(session.timeout);
        pending.delete(key);
        dispose(previews,key);
        if(!session.preview)dispose(sessions,key);
        if(session.loop&&!session.preview)window.MessageMusic?.stopBacking();
        session.ready=true;
        session.frame.hidden=true;
        (session.preview?previews:sessions).set(key,session);
        if(session.preview)session.previewTimeout=setTimeout(()=>{
          if(previews.get(key)===session){dispose(previews,key);refresh();}
        },3000);
        refresh();
      }
      if(kind==='error' && typeof text==='string')fail(session,text);
      return;
    }
  });
  function editor(anchor,loop){
    const panel=document.createElement('details');
    panel.innerHTML='<summary>Strudel '+(loop?'backing loop':'track instrument')+'</summary>'+
      '<p>Run only code you trust. Strudel runs locally. Code stays in this tab. '+(loop?'Loops until stopped.':'Each message advances one cycle, up to two seconds.')+'</p>'+
      '<select aria-label="Built-in Strudel presets"><option value="">Try a local preset…</option></select>'+
      '<textarea rows="5" style="width:100%;box-sizing:border-box;font-family:monospace" spellcheck="false" aria-label="Strudel code"></textarea>'+
      '<label><input type="checkbox"> Load common Strudel sample maps from GitHub</label><br>'+
      '<button type="button">Load code</button> <button type="button">Stop</button> <output role="status"></output>';
    anchor.after(panel);
    const input=panel.querySelector('textarea'),status=panel.querySelector('output');
    const [loadButton,end]=panel.querySelectorAll('button');
    const key=()=>loop?null:trackKey;
    const ui={panel,input,status,key,end};
    const picker=panel.querySelector('select');
    for(const p of presets)if(p.kind===(loop?'backing':'track'))picker.add(new Option(p.name,p.id));
    picker.onchange=()=>{
      const p=presets.find(item=>item.id===picker.value);
      picker.value='';
      if(!p)return;
      input.value=p.source;
      panel.querySelector('input').checked=false;
      input.oninput();
    };
    input.oninput=()=>drafts.set(key(),input.value);
    loadButton.onclick=()=>load(key(),input.value,panel,{samples:panel.querySelector('input').checked});
    end.onclick=()=>stop(key());
    return ui;
  }
  const backing=editor(document.getElementById('messageSoundStatus'),true);
  const track=editor(document.getElementById('channelSettingsSoundMode').closest('label'),false);
  const kill=document.createElement('button');
  kill.type='button';
  kill.onclick=stopAll;
  backing.panel.after(kill);
  function refresh(){
    for(const ui of [backing,track]){
      const session=sessions.get(ui.key());
      ui.end.disabled=!session && !pending.has(ui.key()) && !previews.has(ui.key());
      ui.status.textContent=errors.get(ui.key())||(pending.has(ui.key())?'Load the program using the button below.':session?(session.loop?'Playing':'Enabled'):'');
    }
    kill.hidden=!sessions.size&&!pending.size&&!previews.size;
    kill.textContent='Stop all Strudel ('+(sessions.size+pending.size+previews.size)+')';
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
    for(const map of [sessions,pending,previews])for(const session of map.values())if(session.sent)post(session,'volume');
  }
  return {presets,select,stopAll,stop,load,state,updateLevels,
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
      if(!session || session.preview)return pending.has(key)||errors.has(key);
      if(!router()?.stopped)post(session,'hit',{preview,replay,replayCycle,pitch,duration,delay});
      return true;
    }
  };
})();
