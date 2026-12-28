// One editor and one permanent frame host. Only the visible bank of strips needs DOM.
(function(root){
  'use strict';
  const instruments={pluck:'Pluck',flute:'Flute',glass:'Glass',marimba:'Marimba',organ:'Organ',chip:'Chip',bass:'Bass',chime:'Chime'};
  const voices={default:'Default',strudel:'Strudel code…',...instruments,ping:'Ping',double:'Two-tone',bell:'Bell',custom:'Custom file',silent:'Silent'};
  const kinds={channel:'Channel',dm:'Direct',room:'Room'};
  function matches(tracks,query,group){
    const needle=query.trim().toLowerCase();
    return tracks.filter(t=>(!group || t.group===group) &&
      [t.name,t.emoji,kinds[t.kind],t.group,voices[t.mode]].some(value=>String(value||'').toLowerCase().includes(needle)));
  }
  function bank(tracks,start,size){
    const first=Math.min(Math.max(0,start),Math.floor(Math.max(0,tracks.length-1)/size)*size);
    return {first,items:tracks.slice(first,first+size)};
  }
  function reason(t,s){
    if(s.stopped)return 'Audio stopped';
    if(s.audioEnabled===false)return 'Sounds off';
    if(t.hidden)return 'Hidden';
    if(t.muted)return 'Chat muted';
    if(t.mode==='silent')return 'Silent';
    if(t.mute)return 'Mixer muted';
    if(!t.level && t.level!==undefined)return 'Level at zero';
    if(s.tracks.some(track=>track.solo) && !t.solo)return 'Outside solo';
    if(!s.master && s.master!==undefined)return 'Master at zero';
    return '';
  }
  function mount(el,controller){
    el.setAttribute('aria-label','Mixer');
    el.innerHTML=`
    <div class="mx-head">
      <div class="mx-title"><h1>Mixer</h1><span data-mx="connection"></span></div>
      <div class="mx-line mx-master"><label>Master <input aria-label="Master volume" type="range" data-mx="master"></label><output data-mx="masterValue"></output></div>
      <button type="button" data-mx="dayMix">Day Mix</button>
      <button type="button" class="mx-stop" data-mx="stopAll">■ Stop all audio</button>
      <button type="button" class="mx-primary" data-mx="resume" hidden>Resume alerts</button>
    </div>
    <div class="mx-body">
      <div class="mx-tools">
        <div class="mx-line"><span class="mx-caption">Replay</span>
          <button data-mx="playReplay">Play</button><button data-mx="pauseReplay">Pause</button><button data-mx="stopReplay">Stop</button>
          <label><input data-mx="replayEnabled" type="checkbox"> Replay notes</label>
          <label><input data-mx="liveDuringReplay" type="checkbox"> Allow live during replay</label>
        </div>
        <div class="mx-line"><label>Grid <select data-mx="grid"><option value="immediate">Immediate</option><option>1/16</option><option>1/8</option><option>1/4</option><option value="bar">Bar</option></select></label>
          <label><input type="number" min="40" max="240" aria-label="Tempo in beats per minute" data-mx="bpm"> BPM</label>
          <button data-mx="settings">Sound settings</button>
        </div>
      </div>
      <div class="mx-bus mx-line">
        <button data-mx="backingEdit">Strudel loop…</button>
        <label>Backing <input type="range" data-mx="backing"></label><output data-mx="backingValue"></output>
        <span data-mx="loopState"></span><button data-mx="stopBacking">Stop loop</button>
      </div>
      <div class="mx-track" data-mx="track" role="group" aria-label="Farscape backing track"></div>
      <div class="mx-track" data-mx="song" role="group" aria-label="Strudel song"></div>
      <div class="mx-split">
        <div class="mx-console">
          <div class="mx-line mx-filters">
            <input type="search" placeholder="Search tracks" aria-label="Search tracks" data-mx="search">
            <select aria-label="Filter by group" data-mx="group"></select>
          </div>
          <div class="mx-line mx-page"><span data-mx="count"></span>
            <button data-mx="previous" aria-label="Previous tracks">‹</button>
            <button data-mx="next" aria-label="Next tracks">›</button>
          </div>
          <div class="mx-bank" data-mx="bank"></div>
          <p data-mx="empty"></p>
        </div>
        <div class="mx-inspector">
          <div class="mx-line"><button data-mx="back">‹ Tracks</button><span class="mx-caption" data-mx="kind"></span><span data-mx="state"></span></div>
          <h2 tabindex="-1" data-mx="name"></h2>
          <div data-mx="trackTools">
            <div class="mx-line"><label>Sound <select data-mx="mode"></select></label><button data-mx="previewTone">Try sound</button></div>
            <div class="mx-line"><label hidden><input type="checkbox" data-mx="pitchBySender"> Sender changes the Strudel note</label>
            <label hidden><input type="checkbox" data-mx="durationByLength"> Message length sets note length</label></div>
            <div data-mx="lengthTools">
              <div class="mx-line"><label>Short message <input type="range" min="20" max="400" step="10" data-mx="shortNote"><output></output></label><button data-mx="tryShort">Try</button></div>
              <div class="mx-line"><label>Long message <input type="range" min="20" max="400" step="10" data-mx="longNote"><output></output></label><button data-mx="tryLong">Try</button></div>
            </div>
            <details data-mx="senderPanel"><summary>Sender notes</summary>
              <p>Each sender has a steady note of their own. Choose another here. On a Strudel track, C4 plays the code as written and other notes move it up or down.</p>
              <div class="mx-senders" data-mx="senderList"></div>
            </details>
          </div>
          <p data-mx="policy"></p>
          <div class="mx-line"><label class="mx-caption" for="mxSource">Strudel code</label>
            <select data-mx="preset" aria-label="Load preset into draft"></select></div>
          <textarea id="mxSource" data-mx="code" rows="6" spellcheck="false" autocapitalize="none" autocorrect="off" placeholder="Paste trusted Strudel code here"></textarea>
          <div class="mx-line"><button data-mx="preview">Preview 3s</button><button class="mx-primary" data-mx="load">Load code</button><button data-mx="stopProgram">Stop</button><button data-mx="revert" hidden>Restore last working code</button></div>
          <div data-mx="frames"></div>
          <p data-mx="error" role="alert"></p>
          <label><input data-mx="samples" type="checkbox"> Load the full Strudel sample library (online)</label>
          <p>Run only trusted code. Built-in presets run offline. Preview 3s plays once. Load code starts it for this track. If your browser shows a button here, press it. Editing a draft leaves the current sound unchanged.</p>
          <div class="mx-line"><button data-mx="save">Save as…</button><button data-mx="copy">Copy</button><button data-mx="import">Import</button><button data-mx="export">Export</button></div>
          <input hidden type="file" accept=".json,.js,.txt" data-mx="file">
          <div class="mx-line" data-mx="presetTools"><button data-mx="rename">Rename</button><button data-mx="duplicate">Duplicate</button><button data-mx="delete">Delete</button></div>
        </div>
      </div>
    </div>
    <div class="mx-foot"><span data-mx="notice" role="status"></span><span role="status" data-mx="warning" hidden></span><span data-mx="stats"></span></div>`;
    const ui=Object.fromEntries([...el.querySelectorAll('[data-mx]')].map(node=>[node.dataset.mx,node]));
    for(const button of el.querySelectorAll('button'))button.type='button';
    let state={tracks:[]},start=0,selected,scope,alive=true;
    const drafts=new Map(),lastGood=new Map(),candidate=new Map();
    const studio=root.TrackStudio;
    const key=()=>selected==='backing'?null:selected;
    const target=()=>state.tracks.find(t=>t.key===selected);
    const mobile=()=>root.matchMedia('(max-width: 780px)').matches;
    const pageSize=()=>mobile()?8:Math.max(1,Math.floor((ui.bank.clientWidth+8)/134));
    const say=message=>{ui.notice.textContent=message;};
    const fail=err=>{ui.error.textContent=err?.message || String(err);say(ui.error.textContent);};
    function send(action,payload={}){
      const requestScope=scope,requestKey=selected;
      try{return Promise.resolve(controller(action,payload)).catch(error=>{
        if(alive && requestScope===scope && requestKey===selected)fail(error);
      });}
      catch(err){fail(err);}
    }
    // Entries are [value, label, group]. Entries with the same group share a heading.
    function options(select,entries){
      if(select._items===JSON.stringify(entries))return;
      select._items=JSON.stringify(entries);
      const prior=select.value,nodes=[];
      for(const [value,label,group] of entries){
        const option=new Option(label,value);
        if(!group){nodes.push(option);continue;}
        let parent=nodes.find(node=>node.tagName==='OPTGROUP' && node.label===group);
        if(!parent){parent=document.createElement('optgroup');parent.label=group;nodes.push(parent);}
        parent.append(option);
      }
      select.replaceChildren(...nodes);
      if(entries.some(([value])=>value===prior))select.value=prior;
    }
    function strip(track){
      const row=document.createElement('div');
      row.className='mx-strip';
      row.setAttribute('role','group');
      row.innerHTML=`<div class="mx-strip-title"><span class="mx-number"></span><span class="mx-lamp" title="Message activity"></span></div>
        <button type="button" data-control="edit"></button><small class="mx-mode"></small>
        <div class="mx-fader"><input type="range" data-control="level"><output></output></div>
        <div class="mx-buttons"><button type="button" data-control="mute">M</button><button type="button" data-control="solo">S</button><button type="button" data-control="reset">↺</button></div>`;
      row.control=Object.fromEntries([...row.querySelectorAll('[data-control]')].map(n=>[n.dataset.control,n]));
      const patch=value=>send('track',{key:track.key,patch:value});
      row.control.edit.onclick=()=>choose(track.key,true);
      row.control.level.oninput=()=>{row.querySelector('output').textContent=row.control.level.value+'%';patch({level:+row.control.level.value});};
      for(const field of ['mute','solo'])row.control[field].onclick=()=>patch({[field]:row.control[field].getAttribute('aria-pressed')!=='true'});
      row.control.reset.onclick=()=>patch({level:100,mute:false,solo:false});
      row.key=track.key;
      return row;
    }
    function drawBank(){
      const filtered=matches(state.tracks,ui.search.value,ui.group.value);
      const {first,items}=bank(filtered,start,pageSize());
      start=first;
      ui.previous.disabled=!first;
      ui.next.disabled=first+items.length>=filtered.length;
      ui.count.textContent=items.length?`${first+1}–${first+items.length} of ${filtered.length} tracks`:'No tracks';
      ui.empty.hidden=!!items.length;
      ui.empty.textContent=state.tracks.length?'No matches. Try another group or search.':state.connected?'No tracks are shown on the timeline.':'Connect a radio to mix conversations. You can still edit a backing loop.';
      if(ui.bank.childElementCount!==items.length || items.some((t,i)=>ui.bank.children[i].key!==t.key))ui.bank.replaceChildren(...items.map(strip));
      items.forEach((t,i)=>{
        const row=ui.bank.children[i],ctl=row.control;
        row.style.setProperty('--strip',t.color || 'var(--scene-accent)');
        row.classList.toggle('mx-selected',t.key===selected);
        row.setAttribute('aria-label',t.name);
        row.querySelector('.mx-number').textContent=String(state.tracks.indexOf(t)+1).padStart(2,'0')+' · '+(kinds[t.kind]||'Track');
        ctl.edit.textContent=[t.emoji,t.name].filter(Boolean).join(' ');
        ctl.edit.title='Edit '+t.name;ctl.edit.setAttribute('aria-label',ctl.edit.title);
        const status=studio?.state(t.key);
        row.querySelector('.mx-mode').textContent=reason(t,state) || (status && status!=='stopped'?'Strudel · '+status:t.mode==='strudel'?'Strudel · not started':voices[t.mode] || 'Default');
        ctl.level.value=t.level??100;
        ctl.level.setAttribute('aria-valuetext',ctl.level.value+'%');
        row.querySelector('output').textContent=ctl.level.value+'%';
        for(const [id,label] of Object.entries({level:'Level for',mute:'Mute',solo:'Solo',reset:'Reset mix for'})){
          ctl[id].title=label+' '+t.name;
          ctl[id].setAttribute('aria-label',ctl[id].title);
        }
        for(const id of ['mute','solo'])ctl[id].setAttribute('aria-pressed',String(!!t[id]));
      });
    }
    function setDraft(source){
      drafts.set(selected,source);
      ui.code.value=source;
      send('draft',{key:selected,source});
    }
    function choose(next,edit=false){
      if(selected!==next){
        if(selected!==undefined)studio?.cancelPending?.(key());
        selected=next;
        ui.preset.value='';
        ui.error.textContent='';
        ui.code.value=drafts.get(selected)??state.drafts?.[selected]??studio?.draft?.(key())??'';
        const currentScope=scope;
        if(!ui.code.value && root.MixerState?.draft)Promise.resolve(root.MixerState.draft(key())).then(source=>{
          if(alive && scope===currentScope && next===selected && !drafts.has(next) && source){ui.code.value=source;inspector();}
        }).catch(error=>{if(alive && scope===currentScope && next===selected && !drafts.has(next))fail(error);});
      }
      if(edit){
        el.classList.add('mx-editing');
        if(mobile())el.querySelector('.mx-body').scrollTop=0;
      }
      drawBank();
      inspector();
      if(edit)ui.name.focus();
    }
    const noteNames=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
    function drawSenders(track){
      if(!ui.senderPanel.open || !track)return;
      const names=state.senders?.(track.key)||[],chosen=track.senderNotes||{},signature=JSON.stringify([track.key,names,chosen]);
      if(ui.senderList._drawn===signature)return;
      ui.senderList._drawn=signature;
      if(!names.length){ui.senderList.textContent='No senders heard on this track yet.';return;}
      ui.senderList.replaceChildren(...names.map(name=>{
        const label=document.createElement('label'),text=document.createElement('span'),select=document.createElement('select');
        text.textContent=name;
        select.add(new Option('Automatic',''));
        for(let midi=48;midi<=84;midi++)select.add(new Option(noteNames[midi%12]+(Math.floor(midi/12)-1),midi));
        const code=root.MixerState.senderCode(name);
        select.value=String(chosen[code]??'');
        select.onchange=()=>{
          const notes={...(target()?.senderNotes||{})};
          delete notes[code];
          if(select.value)notes[code]=Number(select.value);
          Promise.resolve(send('track',{key:selected,patch:{senderNotes:notes}})).then(()=>send('previewTone',{key:selected,sender:name}));
        };
        label.append(text,select);
        return label;
      }));
    }
    function inspector(){
      const track=target();
      const kind=track?'track':'backing';
      const status=studio?.state(key())||'stopped';
      ui.loopState.textContent=studio?.state(null)||'stopped';
      ui.stopBacking.disabled=ui.loopState.textContent==='stopped';
      ui.name.textContent=track?.name || 'Backing loop';
      ui.kind.textContent=track?(kinds[track.kind]||'Track')+(track.group?' · '+track.group:''):'Continuous';
      ui.state.textContent=status==='stopped'&&ui.code.value?'Draft':status;
      ui.trackTools.hidden=!track;
      if(track){
        options(ui.mode,Object.entries(voices).filter(([id])=>id!=='custom'||track.mode==='custom'));
        ui.mode.value=track.mode||'default';
        for(const field of ['pitchBySender','durationByLength']){
          ui[field].parentElement.hidden=typeof track[field]!=='boolean';
          ui[field].checked=!!track[field];
        }
        ui.lengthTools.hidden=!track.durationByLength;
        for(const field of ['shortNote','longNote'])if(document.activeElement!==ui[field]){
          ui[field].value=track[field];
          ui[field].nextElementSibling.textContent=track[field]+'%';
        }
        drawSenders(track);
        const muted=reason(track,state);
        ui.policy.textContent=(muted?muted+'. ':'')+(track.mode==='strudel' && ['stopped','failed'].includes(status)?'The code below is not running, so the default sound plays. Press Load code to start it.':
          track.mode!=='strudel' && status==='stopped'?'To play Strudel code here, set Sound to Strudel code… or press Load code.':'One cycle per arrival. '+(state.replayEnabled?'Replay notes on.':'Replay notes off.'));
      }else ui.policy.textContent='Starts manually and repeats until stopped. The loop keeps its own tempo.';
      ui.previewTone.disabled=!!state.stopped;
      ui.load.disabled=ui.preview.disabled=!!state.stopped || !ui.code.value.trim();
      ui.stopProgram.disabled=status==='stopped';
      ui.samples.checked=!!root.MixerState?.library(key());
      const error=studio?.error?.(key());
      if(error)ui.error.textContent=error;
      if(error || status==='stopped')candidate.delete(selected);
      if(['ready','playing'].includes(status) && candidate.has(selected)){
        lastGood.set(selected,candidate.get(selected));candidate.delete(selected);
        if(/^Starting/.test(ui.notice.textContent))say('');
      }
      ui.revert.hidden=!lastGood.has(selected) || lastGood.get(selected)===ui.code.value;
      options(ui.preset,[['','Open preset…'],...(studio?.presets||[]).filter(p=>p.kind===kind).map(p=>[p.id,p.name,'Built-in · '+p.group]),...(state.presets||[]).filter(p=>p.kind===kind).map(p=>[p.id,p.name,'Saved'])]);
      ui.presetTools.hidden=!ui.preset.value || ui.preset.value.startsWith('builtin:');
    }
    function update(next){
      if(!alive)return;
      if(scope!==next.scope){
        scope=next.scope;
        start=0;selected=undefined;
        drafts.clear();lastGood.clear();candidate.clear();
        ui.search.value=ui.group.value='';
        ui.error.textContent='';say('');
        el.classList.remove('mx-editing');
      }
      state=next;
      ui.connection.textContent=state.connected?'Connected':'Offline';
      ui.stopAll.hidden=!!state.stopped;ui.resume.hidden=!state.stopped;
      ui.playReplay.hidden=!!state.playing;ui.pauseReplay.hidden=!state.playing;
      for(const id of ['master','backing']){
        ui[id].value=state[id]??100;
        ui[id+'Value'].textContent=ui[id].value+'%';
      }
      if(document.activeElement!==ui.bpm)ui.bpm.value=state.bpm??96;
      ui.grid.value=state.grid||'immediate';
      drawTrack?.();
      song?.update(state);
      for(const id of ['liveDuringReplay','replayEnabled'])ui[id].checked=!!state[id];
      options(ui.group,[['','All groups'],...[...new Set(state.tracks.map(t=>t.group).filter(Boolean))].map(g=>[g,g])]);
      ui.warning.textContent=root.MixerState?.storageWarning?.()||'';
      ui.warning.hidden=!ui.warning.textContent;
      ui.stats.textContent=`${state.tracks.filter(t=>t.solo).length} solo · ${state.queued||0} queued · ${state.dropped||0} dropped`;
      if(selected===undefined || (selected!=='backing'&&!target()))choose(state.tracks[0]?.key??'backing');
      else{drawBank();inspector();}
    }
    const drawTrack=root.BackingTrack?.mount(ui.track);
    ui.track.addEventListener('backing-code',event=>{
      if((drafts.get('backing')||studio?.draft?.(null)) && !root.confirm('Replace the Strudel backing draft with this track?'))return;
      choose('backing',true);
      setDraft(event.detail);
      inspector();
      say('Backing track copied into the Strudel editor. Press Load code to play it.');
    });
    ui.track.addEventListener('edit-code',()=>{
      choose('backing',true);
      if(!ui.code.value.trim())say('Open a preset or paste Strudel code, then press Load code.');
    });
    const useStrudel=track=>send('track',{key:track,patch:{mode:'strudel'}});
    const song=root.SongView?.mount(ui.song,{studio,state:root.MixerState,
      use:useStrudel,
      assigned(target,code){
        drafts.set(target,code);
        if(target===selected){ui.code.value=code;inspector();}
      }});
    const refresh=()=>{start=0;drawBank();};
    ui.search.oninput=ui.group.onchange=refresh;
    ui.back.onclick=()=>{el.classList.remove('mx-editing');drawBank();ui.search.focus();};
    ui.previous.onclick=()=>{start-=pageSize();drawBank();};
    ui.next.onclick=()=>{start+=pageSize();drawBank();};
    ui.backingEdit.onclick=()=>choose('backing',true);
    ui.stopBacking.onclick=()=>studio.stop(null);
    for(const id of ['dayMix','playReplay','pauseReplay','stopReplay','stopAll','resume','settings'])ui[id].onclick=()=>send(id);
    for(const id of ['master','backing'])ui[id].oninput=()=>{ui[id+'Value'].textContent=ui[id].value+'%';send(id,{level:+ui[id].value});};
    for(const id of ['liveDuringReplay','replayEnabled'])ui[id].onchange=()=>send(id,{enabled:ui[id].checked});
    for(const id of ['pitchBySender','durationByLength'])ui[id].onchange=()=>send('track',{key:selected,patch:{[id]:ui[id].checked}});
    ui.mode.onchange=()=>{
      if(ui.mode.value!=='strudel')return send('track',{key:selected,patch:{mode:ui.mode.value}});
      if(ui.code.value.trim()&&!ui.load.disabled)return ui.load.click();
      useStrudel(selected);
      ui.code.focus();
      say('Open a preset or paste Strudel code, then press Load code.');
    };
    ui.bpm.onchange=ui.grid.onchange=()=>Promise.resolve(send('clock',{bpm:+ui.bpm.value,grid:ui.grid.value})).then(()=>root.BackingTrack?.changed());
    for(const id of ['shortNote','longNote']){
      ui[id].oninput=()=>{ui[id].nextElementSibling.textContent=ui[id].value+'%';};
      ui[id].onchange=()=>send('track',{key:selected,patch:{[id]:+ui[id].value}});
    }
    ui.tryShort.onclick=()=>send('previewTone',{key:selected,length:1});
    ui.tryLong.onclick=()=>send('previewTone',{key:selected,length:130});
    ui.senderPanel.addEventListener('toggle',()=>drawSenders(target()));
    ui.previewTone.onclick=()=>target()?.mode==='strudel'&&!ui.preview.disabled?ui.preview.click():send('previewTone',{key:selected});
    ui.code.oninput=()=>{
      drafts.set(selected,ui.code.value);
      send('draft',{key:selected,source:ui.code.value});
      inspector();
    };
    ui.samples.onchange=()=>root.MixerState.setLibrary(key(),ui.samples.checked);
    ui.load.onclick=ui.preview.onclick=event=>{
      ui.error.textContent='';
      try{
        const preview=event.currentTarget===ui.preview;
        if(studio.load(key(),ui.code.value,ui.frames,{samples:ui.samples.checked,preview,auto:true}) && !preview){
          if(target()&&target().mode!=='strudel')useStrudel(selected);
          candidate.set(selected,ui.code.value);
          say('Starting. If a button appears under the code, press it.');
        }
        inspector();
      }
      catch(error){fail(error);}
    };
    ui.revert.onclick=()=>{setDraft(lastGood.get(selected));inspector();};
    ui.stopProgram.onclick=()=>studio.stop(key());
    const preset=()=>state.presets?.find(p=>p.id===ui.preset.value);
    ui.preset.onchange=()=>{
      const local=studio?.presets?.find(p=>p.id===ui.preset.value);
      if(local){
        root.MixerState.setLibrary(key(),false);
        setDraft(local.source);
      }else if(preset())setDraft(preset().source);
      inspector();
    };
    ui.save.onclick=()=>{
      const name=root.prompt('Save preset as',ui.name.textContent);
      if(name?.trim())send('savePreset',{name:name.trim(),kind:target()?'track':'backing',source:ui.code.value});
    };
    for(const action of ['rename','duplicate','delete'])ui[action].onclick=()=>{
      const p=preset();if(!p)return;
      if(action==='delete'){
        if(root.confirm('Delete preset “'+p.name+'”?'))send('deletePreset',{id:p.id});
      }else{
        const name=root.prompt('Preset name',p.name+(action==='duplicate'?' copy':''));
        if(name?.trim())send(action+'Preset',{id:p.id,name:name.trim()});
      }
    };
    ui.copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(ui.code.value);say('Code copied.');}
      catch{ui.code.select();say('Code selected. Use Copy on your device.');}
    };
    ui.import.onclick=()=>ui.file.click();
    ui.file.onchange=async()=>{
      const file=ui.file.files[0],current=selected,radio=scope;
      ui.file.value='';
      if(!file)return;
      try{
        if(file.size>262144)throw Error('Choose a preset smaller than 256 KiB.');
        const kind=target()?'track':'backing';
        const p=root.MixerState.importPreset(await file.text(),kind,/\.json$/i.test(file.name)?'json':'js');
        if(selected!==current||scope!==radio)return;
        if(p.kind!==kind)throw Error('Open the '+p.kind+' editor to import this preset.');
        setDraft(p.source);inspector();say('Imported a draft. Review it before running.');
      }catch(error){fail(error);}
    };
    ui.export.onclick=()=>{
      try{
        const content=root.MixerState.exportPreset({name:preset()?.name||'Mixer program',kind:target()?'track':'backing',source:ui.code.value});
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([content],{type:'application/json'}));
        link.download='farscape-preset.json';link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),1500);
      }catch(error){fail(error);}
    };
    const unsubscribe=root.MixerRouter?.subscribe(event=>{
      if(!alive || selected===undefined)return;
      if(event.kind==='activity'){
        const row=[...ui.bank.children].find(r=>r.key===event.key);
        if(row){
          row.classList.add('mx-hit');
          clearTimeout(row.timer);
          row.timer=setTimeout(()=>row.classList.remove('mx-hit'),380);
        }
      }else{inspector();drawBank();drawTrack?.();}
    });
    const resize=new ResizeObserver(()=>{if(!el.hidden)drawBank();});
    resize.observe(ui.bank);
    return {update,destroy(){alive=false;unsubscribe?.();resize.disconnect();el.replaceChildren();}};
  }
  const api={mount,matches,bank,reason};
  if(typeof module!=='undefined')module.exports=api;
  else root.MixerView=api;
})(typeof window==='undefined'?null:window);
