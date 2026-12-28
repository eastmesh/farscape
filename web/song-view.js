// Split a pasted Strudel song into its parts and give each one a track. StrudelSong finds and separates the parts.
(function(root){
  'use strict';
  const PREVIEW='song:preview';
  function mount(host,{studio,state,use,assigned}){
    const Song=root.StrudelSong;
    host.innerHTML=`<div class="mx-line"><button type="button" class="mx-start" hidden></button><span class="mx-startnote" role="status"></span></div><details><summary>Split a Strudel song across tracks</summary>
      <p>Paste a whole song, then choose the track that plays each part. A part named <code>sub:</code> can play on Public while <code>drums:</code> plays on another channel. Each message on a track plays the next cycle of its part. Parts given to the backing loop repeat until stopped. Run only code you trust.</p>
      <textarea rows="7" spellcheck="false" autocapitalize="none" autocorrect="off" aria-label="Strudel song" placeholder="sub: note(&quot;<36 34>&quot;).s(&quot;sine&quot;)&#10;drums: s(&quot;bd hh sd hh&quot;)"></textarea>
      <label><input type="checkbox"> Load the full Strudel sample library (online)</label>
      <div class="mx-parts"></div>
      <div class="mx-line"><button type="button" class="mx-primary">Assign parts</button><span role="status"></span></div>
      </details><div class="mx-players"></div>`;
    const [panel,input,library,list,assign,say,players,start,startNote]=['details','textarea','input','.mx-parts','button.mx-primary','details [role=status]','.mx-players','.mx-start','.mx-startnote'].map(at=>host.querySelector(at));
    let tracks=[],scope,parts=[],bound={},drawn='',saving=0;
    const applied=new Map();
    const keyOf=value=>value==='backing'?null:value;
    const nameOf=value=>value==='backing'?'Backing loop':tracks.find(t=>t.key===value)?.name||'Track';
    function save(){
      clearTimeout(saving);saving=0;
      try{state.saveSong({source:input.value,library:library.checked,parts:bound});}
      catch(error){say.textContent=error.message;}
    }
    function recall(){
      const song=state.song();
      input.value=song.source;library.checked=song.library;bound=song.parts;
      if(song.source)panel.open=true;
      read();
    }
    function read(){
      parts=input.value.trim()?Song.parts(input.value):[];
      draw();
    }
    function draw(){
      const signature=JSON.stringify([parts,tracks.map(t=>[t.key,t.name]),bound]);
      if(signature===drawn)return;
      drawn=signature;
      list.replaceChildren(...parts.map(part=>{
        const row=document.createElement('div'),name=document.createElement('b'),code=document.createElement('code');
        const select=document.createElement('select'),listen=document.createElement('button');
        name.textContent=part.name;code.textContent=part.code;
        select.add(new Option('Not used',''));select.add(new Option('Backing loop','backing'));
        for(const track of tracks)select.add(new Option(track.name,track.key));
        select.setAttribute('aria-label','Track for '+part.name);
        const target=Object.prototype.hasOwnProperty.call(bound,part.id)?bound[part.id]:'';
        // Keep a track that is not listed at the moment.
        if(target&&![...select.options].some(option=>option.value===target))select.add(new Option('Track not available',target));
        select.value=target;
        select.onchange=()=>{
          if(select.value)bound[part.id]=select.value;else delete bound[part.id];
          drawn='';draw();save();
          say.textContent='Press Assign parts to use these tracks.';
        };
        listen.type='button';listen.textContent='Preview';listen.setAttribute('aria-label','Preview '+part.name);
        listen.onclick=()=>{
          say.textContent='';
          try{studio.load(PREVIEW,Song.extract(input.value,[part.id]),players,{samples:library.checked,preview:true});}
          catch(error){say.textContent=error.message;}
          status();
        };
        row.className='mx-part';
        row.append(name,code,select,listen);
        return row;
      }));
      assign.disabled=!parts.some(part=>bound[part.id]);
      if(input.value.trim()&&!parts.length)say.textContent='No parts found. Name them like sub: note("36") or use stack(…).';
    }
    // Code never starts by itself, so after a reload one press starts every channel set to Strudel code.
    const waiting=()=>tracks.filter(t=>t.mode==='strudel'&&['stopped','failed'].includes(studio.state(t.key)));
    start.onclick=async()=>{
      const radio=scope,empty=[];
      startNote.textContent='';
      for(const track of waiting()){
        const code=await state.draft(track.key).catch(()=>'');
        if(radio!==scope)return;
        if(code)run(track.key,code,state.library(track.key));else empty.push(track.name);
      }
      if(empty.length)startNote.textContent='No code yet for '+empty.join(', ')+'.';
    };
    function run(key,code,samples){
      const row=document.createElement('div'),label=document.createElement('b'),note=document.createElement('span');
      for(const other of players.children)if(other.track===key)other.old=true;
      label.textContent=nameOf(key??'backing');row.track=key;row.className='mx-player';
      row.append(label);players.append(row);
      // The running player keeps sounding until its replacement starts.
      studio.load(key,code,row,{samples,auto:true});
      row.append(note);
      status();
    }
    // Players stay here while their track is live, so a new list never removes one.
    function status(){
      const count=waiting().length;
      start.hidden=!count;start.textContent='Start Strudel channels ('+count+')';
      for(const row of [...players.children]){
        // The frame is the player. A row without one has ended, or says why it could not start.
        const at=studio.state(row.track),error=studio.error(row.track),live=!!row.querySelector('iframe');
        if(!live&&(row.old||!error)){row.remove();continue;}
        row.lastChild.textContent=error||(at==='loading'?'Loading. If a button appears, press it to start.':at==='playing'?'Playing':'Ready for messages');
      }
      const at=studio.state(PREVIEW);
      if(at==='failed')say.textContent=studio.error(PREVIEW);
      else if(at==='loading')say.textContent='Preparing the preview…';
      else if(/^Preparing/.test(say.textContent))say.textContent='';
    }
    assign.onclick=async()=>{
      const groups=new Map(),radio=scope;
      for(const part of parts){
        const target=bound[part.id];
        if(target&&(target==='backing'||tracks.some(t=>t.key===target)))groups.set(target,[...(groups.get(target)||[]),part.id]);
      }
      if(!groups.size){say.textContent='Choose a track for at least one part.';return;}
      const code=new Map();
      try{for(const [target,ids] of groups)code.set(target,Song.extract(input.value,ids));}
      catch(error){say.textContent=error.message;return;}
      if(saving)save();
      // Ask once before replacing code that did not come from here.
      const taken=[];
      for(const [target,text] of code){
        const old=await state.draft(keyOf(target)).catch(()=>'');
        if(old&&old!==text&&applied.get(target)!==old)taken.push(nameOf(target));
      }
      if(radio!==scope||(taken.length&&!root.confirm('Replace the Strudel code on '+taken.join(', ')+'?')))return;
      studio.stop(PREVIEW);
      for(const [target,text] of code){
        const key=keyOf(target);
        applied.set(target,text);
        state.setLibrary(key,library.checked);
        state.saveDraft(key,text).catch(error=>{say.textContent=error.message;});
        assigned(target,text);
        run(key,text,library.checked);
        if(key!==null)use(key);
      }
      say.textContent='';
    };
    input.oninput=()=>{say.textContent='';read();clearTimeout(saving);saving=setTimeout(save,500);};
    library.onchange=save;
    state.ready.then(recall);
    root.MixerStore.subscribe(changed=>{
      // Another browser changed the song. Do not replace one being edited here.
      if(changed.some(id=>id==='song:'+(scope||'disconnected')||id==='song:radio:'+scope)&&!saving&&document.activeElement!==input)recall();
    });
    return {update(next){
      if(scope!==next.scope){
        if(saving)clearTimeout(saving),saving=0;
        scope=next.scope;applied.clear();
        tracks=next.tracks;
        recall();
      }
      tracks=next.tracks;
      draw();status();
    }};
  }
  root.SongView={mount};
})(window);
