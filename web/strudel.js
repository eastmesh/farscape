// User programs run only in opaque-origin frames. Never send chat text or identifiers.
window.TrackStudio=(()=>{
  'use strict';
  const sessions=new Map(), drafts=new Map();
  let settings={}, trackKey;
  function runner(){
    const button=document.querySelector('button');
    const report=(kind,text)=>parent.postMessage({kind,text},'*');
    let program,loop,level,repl,pattern,cycle=0;
    const output=(hap,time,cps)=>strudel.webaudioOutput(
      hap.withValue(value=>({...value,gain:(value.gain??1)*level})),time,cps);
    function hit(preview=false){
      const cps=Math.max(0.5,Number(repl.scheduler.cps)||0.5);
      const now=strudel.getAudioContext().currentTime+(preview ? .24 : .08);
      const events=pattern.queryArc(cycle,cycle+1).filter(h=>h.hasOnset()).slice(0,32);
      for(const hap of events)output(hap,now+(Number(hap.whole.begin)-cycle)/cps,cps);
      if(!preview)cycle++;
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
      if(data.kind==='hit' && pattern && !loop)return hit();
      if(data.kind!=='setup')return;
      program=data.program;
      loop=data.loop;
      if(!window.initStrudel)return fail('Could not load Strudel. Check your connection.');
      repl=await initStrudel({audioContext:new AudioContext(),onSchedule:output});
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
        pattern=await repl.evaluate(program,loop);
        if(!pattern)throw repl.state.evalError||Error('No pattern returned.');
        if(!loop)hit(true);
        report('ready',loop?'Playing':'Enabled');
      }catch(err){fail(err);}
    };
    report('loaded','');
  }
  const page=`<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob: https://cdn.jsdelivr.net; connect-src https://raw.githubusercontent.com https://cdn.jsdelivr.net; worker-src data: blob:; style-src 'unsafe-inline'">
    <style>body{margin:0}button{padding:6px 12px}</style>
    <button disabled>Loading Strudel…</button>
    <script src="https://cdn.jsdelivr.net/npm/@strudel/web@1.4.0/dist/index.js" crossorigin="anonymous" integrity="sha384-r7G7LY2jBxNYD8w66e+mddohGtN2TUPDfHE6YyuuEjQuf6tXzQ1W2h+RNRJBobFr"></script>
    <script>(${runner.toString()})()</script>`;
  function stop(key){
    sessions.get(key)?.frame.remove();
    sessions.delete(key);
    refresh();
  }
  function stopAll(){
    for(const key of sessions.keys())stop(key);
  }
  function post(session,kind){
    session.frame.contentWindow.postMessage({kind,level:settings.volume/100,
      ...(kind==='setup'?{samples:session.samples,program:session.program,loop:session.loop}:{})},'*');
  }
  window.addEventListener('message',event=>{
    for(const [key,session] of sessions){
      if(event.source!==session.frame.contentWindow)continue;
      const {kind,text}=event.data||{};
      if(kind==='loaded')post(session,'setup');
      if(kind==='ready'){
        session.ready=true;
        session.frame.hidden=true;
        refresh();
      }
      if(kind==='error'){
        stop(key);
        session.editor.status.textContent=String(text);
      }
    }
  });
  function editor(anchor,loop){
    const panel=document.createElement('details');
    panel.innerHTML='<summary>Strudel '+(loop?'backing loop':'track instrument')+'</summary>'+
      '<p>Run only code you trust. Loads Strudel from jsDelivr. Code stays in this tab. '+(loop?'Loops until stopped.':'Each message advances one cycle, up to two seconds.')+'</p>'+
      '<textarea rows="5" style="width:100%;box-sizing:border-box;font-family:monospace" spellcheck="false" aria-label="Strudel code"></textarea>'+
      '<label><input type="checkbox"> Load common Strudel sample maps from GitHub</label><br>'+
      '<button type="button">Load code</button> <button type="button">Stop</button> <output role="status"></output>';
    anchor.after(panel);
    const input=panel.querySelector('textarea'),status=panel.querySelector('output');
    const [load,end]=panel.querySelectorAll('button');
    const key=()=>loop?null:trackKey;
    const ui={panel,input,status,key,end};
    input.oninput=()=>drafts.set(key(),input.value);
    load.onclick=()=>{
      if(!settings.enabled||!settings.messages||!settings.volume||window.MessageMusic?.paused){
        status.textContent='Enable message sounds, raise volume and resume music first.';
        return;
      }
      if(!input.value.trim()){status.textContent='Enter a pattern first.';return;}
      stop(key());
      const frame=document.createElement('iframe');
      frame.setAttribute('sandbox','allow-scripts');
      frame.allow='autoplay';
      frame.title='Strudel playback';
      frame.style.cssText='width:100%;height:40px;border:0';
      frame.srcdoc=page;
      sessions.set(key(),{frame,samples:panel.querySelector('input').checked,program:input.value,loop,editor:ui});
      panel.append(frame);
      refresh();
    };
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
      ui.end.disabled=!session;
      ui.status.textContent=session?.ready?(session.loop?'Playing':'Enabled'):session?'Loading…':'';
    }
    kill.hidden=!sessions.size;
    kill.textContent='Stop all Strudel ('+sessions.size+')';
  }
  function select(key){
    if(trackKey!==key && sessions.has(trackKey) && !sessions.get(trackKey).ready)stop(trackKey);
    trackKey=key;
    track.panel.hidden=!key;
    track.panel.open=false;
    track.input.value=drafts.get(key)||'';
    refresh();
  }
  return {select,stopAll,configure(next){
    settings=next;
    if(!next.enabled||!next.messages||!next.volume)stopAll();
    else for(const session of sessions.values())post(session,'volume');
    refresh();
  },trigger(key){
    const session=sessions.get(key);
    if(!session?.ready)return false;
    post(session,'hit');
    return true;
  }};
})();
