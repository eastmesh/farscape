// Per-radio Mixer settings and Strudel programs, kept on the Farscape host by MixerStore. They stay outside profiles and
// layout sync.
(function(root){
  'use strict';
  const schemaVersion=1,runtime='@strudel/web@1.4.0';
  const sourceLimit=65536,fileLimit=262144;
  const bytes=text=>new TextEncoder().encode(text).length;
  const level=n=>Number.isFinite(n)?Math.max(0,Math.min(100,Math.round(n))):100;
  const between=(n,low,high,fallback)=>Number.isFinite(n)?Math.max(low,Math.min(high,Math.round(n))):fallback;
  const hashOf=text=>{
    let hash=0;
    for(const char of text)hash=(Math.imul(31,hash)+char.codePointAt(0))>>>0;
    return hash;
  };
  // Chosen notes are stored against a short code for the sender, so settings hold no names.
  const senderCode=name=>hashOf(name).toString(36);
  function senderNotes(raw){
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return {};
    return Object.fromEntries(Object.entries(raw).filter(([code,note])=>/^[a-z0-9]{1,7}$/.test(code)&&Number.isInteger(note)&&note>=36&&note<=96).slice(-100));
  }
  // Steps that stay in key when a pattern written in the backing's scale is moved.
  const SENDER_STEPS=[0,3,-5,7,-2,5,-7,10,-9,12];
  function trackValues(raw={}){
    return {shortNote:between(raw?.shortNote,20,400,50),longNote:between(raw?.longNote,20,400,180),senderNotes:senderNotes(raw?.senderNotes),
      level:level(raw?.level),mute:raw?.mute===true,solo:raw?.solo===true,
      pitchBySender:raw?.pitchBySender===true,durationByLength:raw?.durationByLength===true};
  }
  function validateSource(source,allowEmpty=false){
    if(typeof source!=='string'||(!allowEmpty&&!source.trim()))throw Error('Enter a program first.');
    if(source.length>sourceLimit || bytes(source)>sourceLimit)throw Error('Program exceeds 64 KiB.');
    return source;
  }
  function program(value){
    const name=typeof value?.name==='string'?value.name.trim():'';
    if(!name || name.length>100)throw Error('Use a preset name of 1 to 100 characters.');
    if(!['track','backing'].includes(value.kind))throw Error('Choose a track or backing preset.');
    return {name,kind:value.kind,source:validateSource(value.source),runtime};
  }
  function exportPreset(value){
    const text=JSON.stringify({schemaVersion,...program(value)},null,2);
    if(bytes(text)>fileLimit)throw Error('Preset exceeds 256 KiB. Export plain code instead.');
    return text;
  }
  function importPreset(text,kind='track',format='json'){
    if(typeof text!=='string'||text.length>fileLimit||bytes(text)>fileLimit)throw Error('Preset exceeds 256 KiB.');
    if(format==='js')return program({name:'Imported program',kind,source:text});
    let data;
    try{data=JSON.parse(text);}catch{throw Error('Invalid preset JSON. Use a .js file for plain code.');}
    if(data?.schemaVersion!==schemaVersion)throw Error('Unsupported preset format.');
    // Never accept imported IDs, armed state, executable callbacks or a script URL.
    return program(data);
  }
  function createState(env){
    const clock=env.MixerClock,store=env.MixerStore;
    function preferences(raw){
      const {grid,bpm}=clock.normalizeGrid(raw||{});
      return {grid,bpm,backingLevel:level(raw?.backingLevel),allowLive:raw?.allowLive!==false,
        // The backing track plays the loop's Strudel code instead of a built-in style.
        ...(raw?.strudelBacking===true?{strudelBacking:true}:{}),
        ...(env.MixEngine?{track:env.MixEngine.recipe(raw?.track)}:{})};
    }
    let identity=null,values=preferences();
    // Edits made before the host's settings arrive are repeated on top of them.
    let early=[];
    const tracks=new Map();
    const at=(kind,key)=>kind+':'+identity+(key===undefined?'':':'+(key??''));
    function mirror(){
      clock.configure(values);
      env.MixerRouter?.setBacking(values.backingLevel);
      env.MixerRouter?.setLiveDuringReplay?.(values.allowLive);
    }
    function scope(radio){
      const next=typeof radio==='string'&&radio?'radio:'+radio:'disconnected';
      if(next===identity)return;
      identity=next;
      early=[];
      tracks.clear();
      clock.cancelAll();
      reload();
    }
    function reload(){
      values=preferences(store.get(at('mix')));
      const prefix=at('track','');
      for(const id of store.keys(prefix)){
        const key=id.slice(prefix.length);
        // Solo lasts until the page reloads and is not shared.
        if(key)tracks.set(key,{...trackValues(store.get(id)),solo:tracks.get(key)?.solo===true});
      }
      mirror();
      for(const [key,value] of tracks)env.MixerRouter?.setTrack(key,{...value});
    }
    store.ready.then(()=>{
      const edits=early;
      early=[];
      reload();
      for(const edit of edits)edit();
      if(edits.length)env.BackingTrack?.changed?.();
    });
    store.subscribe(changed=>{
      const mix=changed.includes(at('mix'));
      if(mix||changed.some(id=>id.startsWith(at('track',''))))reload();
      if(mix)env.BackingTrack?.changed?.();
    });
    function configure(patch){
      if(!store.loaded)early.push(()=>configure(patch));
      values=preferences({...values,...patch});
      mirror();
      if(store.loaded)store.set(at('mix'),values);
      return {...values};
    }
    const track=key=>trackValues(tracks.get(key));
    function setTrack(key,patch){
      if(typeof key!=='string'||!key)throw Error('Choose an available track.');
      if(!store.loaded)early.push(()=>setTrack(key,patch));
      const value=trackValues({...track(key),...patch});
      tracks.set(key,value);
      env.MixerRouter?.setTrack(key,{...value});
      if(store.loaded)store.set(at('track',key),{...value,solo:false});
      return {...value};
    }
    function mapMessage(key,message){
      const prefs=tracks.get(key);
      let pitch=0,duration=1,note;
      if(prefs?.pitchBySender && typeof message?.[2]==='string' && message[2]){
        pitch=SENDER_STEPS[hashOf(message[2])%SENDER_STEPS.length];
      }
      if(prefs && typeof message?.[2]==='string')note=prefs.senderNotes[senderCode(message[2])];
      if(prefs?.durationByLength && typeof message?.[3]==='string'){
        duration=(prefs.shortNote+(prefs.longNote-prefs.shortNote)*Math.min(1,message[3].length/130))/100;
      }
      return note===undefined?{pitch,duration}:{pitch,duration,note};
    }

    // Wait for the host's settings, unless the radio changes meanwhile.
    async function settled(fresh){
      const target=identity;
      await store.ready;
      if(fresh)await store.refresh();
      if(target!==identity)throw Error('The selected radio changed. Reopen the editor.');
    }
    function row(id){
      const value=store.get(at('preset',id));
      return value&&{...program(value),id,revision:Number.isSafeInteger(value.revision)?value.revision:1};
    }
    async function list(){
      await settled();
      const prefix=at('preset',''),rows=[];
      // Leave out an entry this version cannot read.
      for(const id of store.keys(prefix))try{rows.push(row(id.slice(prefix.length)));}catch{}
      return rows.sort((a,b)=>a.name.localeCompare(b.name));
    }
    function freshID(){
      const random=env.crypto.getRandomValues(new Uint32Array(4));
      return Array.from(random,n=>n.toString(16).padStart(8,'0')).join('');
    }
    async function edit(id,change,{revision,copy=false}={}){
      // Look at what other browsers saved before changing a preset.
      await settled(!!id);
      const previous=id?row(id):null;
      if(id && !previous)throw Error('Preset no longer exists.');
      if(revision!=null && revision!==(previous?.revision||0))throw Error('Preset changed in another tab. Reload it before saving.');
      const value=change(previous);
      if(!value){store.set(at('preset',id),null);return store.flush();}
      const create=copy||!previous,key=create?freshID():id;
      const saved={...program(value),revision:create?1:previous.revision+1};
      store.set(at('preset',key),saved);
      await store.flush();
      return {...saved,id:key};
    }
    function save(value){return edit(value.id,()=>value,{revision:value.revision});}
    async function saveDraft(key,source){
      if(source!=='')validateSource(source);
      store.set(at('draft',key),source===''?null:source);
    }
    async function draft(key){
      await settled();
      return validateSource(store.get(at('draft',key))??'',true);
    }
    // Whether a program needs the online sample library.
    const library=key=>store.get(at('library',key))===true;
    const setLibrary=(key,on)=>store.set(at('library',key),on?true:null);
    // A pasted song and the track each of its parts belongs to.
    function song(){
      const saved=store.get(at('song'));
      return {source:typeof saved?.source==='string'?saved.source:'',library:saved?.library===true,
        parts:saved?.parts&&typeof saved.parts==='object'&&!Array.isArray(saved.parts)?{...saved.parts}:{}};
    }
    function saveSong(value){
      if(value.source)validateSource(value.source,true);
      store.set(at('song'),value.source?value:null);
    }
    scope(null);
    return {scope,settings:()=>({...values}),configure,track,setTrack,mapMessage,senderCode,
      storageWarning:()=>store.warning,saveDraft,draft,library,setLibrary,song,saveSong,list,save,
      ready:store.ready,
      remove:(id,revision)=>edit(id,()=>null,{revision}),
      rename:(id,name,revision)=>edit(id,row=>({...row,name}),{revision}),
      duplicate:(id,name)=>edit(id,row=>({...row,name:name||row.name.slice(0,95)+' copy'}),{copy:true}),
      importPreset,exportPreset};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={createState,exportPreset,importPreset};
  if(root)root.MixerState=createState(root);
})(typeof window==='undefined'?null:window);
