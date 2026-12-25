// Per-radio local preferences. Programs are deliberately outside profile and layout sync.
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
    const clock=env.MixerClock;
    function preferences(raw){
      const {grid,bpm}=clock.normalizeGrid(raw||{});
      return {grid,bpm,backingLevel:level(raw?.backingLevel),allowLive:raw?.allowLive!==false,
        ...(env.MixEngine?{track:env.MixEngine.recipe(raw?.track)}:{})};
    }
    let identity=null,generation=0,values=preferences(),warning='';
    const tracks=new Map();
    const storageKey=()=> 'farscape.mixer.v1.'+identity;
    function persist(){
      try{
        const entries=[...tracks].map(([key,value])=>[key,{...value,solo:false}]);
        env.localStorage.setItem(storageKey(),JSON.stringify({schemaVersion,settings:values,tracks:entries}));
        warning='';
      }catch{warning='Mixer settings are temporary. Browser storage is unavailable or full.';}
    }
    function mirror(){
      clock.configure(values);
      env.MixerRouter?.setBacking(values.backingLevel);
      env.MixerRouter?.setLiveDuringReplay?.(values.allowLive);
    }
    function scope(radio){
      const next=typeof radio==='string'&&radio?'radio:'+radio:'disconnected';
      if(next===identity)return;
      generation++;
      identity=next;
      warning='';
      tracks.clear();
      values=preferences();
      clock.cancelAll();
      try{
        const data=JSON.parse(env.localStorage.getItem(storageKey())||'null');
        if(data?.schemaVersion===schemaVersion){
          values=preferences(data.settings);
          if(Array.isArray(data.tracks))for(const entry of data.tracks){
            if(!Array.isArray(entry)||typeof entry[0]!=='string'||!entry[0])continue;
            tracks.set(entry[0],{...trackValues(entry[1]),solo:false});
          }
        }
      }catch{warning='Could not read mixer settings. Using defaults.';}
      mirror();
      for(const [key,value] of tracks)env.MixerRouter?.setTrack(key,{...value});
    }
    function configure(patch){
      values=preferences({...values,...patch});
      mirror();
      persist();
      return {...values};
    }
    const track=key=>trackValues(tracks.get(key));
    function setTrack(key,patch){
      if(typeof key!=='string'||!key)throw Error('Choose an available track.');
      const value=trackValues({...track(key),...patch});
      tracks.set(key,value);
      env.MixerRouter?.setTrack(key,{...value});
      persist();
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

    // One transaction per edit. A failed write never removes the last saved revision.
    function open(){
      return new Promise((resolve,reject)=>{
        const request=env.indexedDB?.open('farscape-mixer',schemaVersion);
        if(!request){reject(Error('IndexedDB unavailable. Export your code to keep it.'));return;}
        let blocked=false;
        request.onupgradeneeded=()=>{
          request.result.createObjectStore('presets',{keyPath:['scope','id']}).createIndex('radio','scope');
          request.result.createObjectStore('drafts');
        };
        request.onsuccess=()=>blocked?request.result.close():resolve(request.result);
        request.onerror=()=>reject(request.error);
        request.onblocked=()=>{blocked=true;reject(Error('Close other Farscape tabs to update preset storage.'));};
      });
    }
    async function run(name,mode,action){
      const target=identity,version=generation;
      const stale=()=>Error('The selected radio changed. Reopen the editor.');
      const db=await open();
      try{
        if(version!==generation)throw stale();
        return await new Promise((resolve,reject)=>{
          const tx=db.transaction(name,mode);
          let result,failure;
          tx.oncomplete=()=>version===generation?resolve(result):reject(stale());
          tx.onabort=()=>reject(failure||tx.error||Error('Unable to save. Export your draft before closing.'));
          function guard(task){
            return ()=>{
              try{
                if(version!==generation)throw stale();
                task();
              }catch(error){failure=error;tx.abort();}
            };
          }
          guard(()=>action(tx.objectStore(name),target,value=>{result=value;},guard))();
        });
      }finally{db.close();}
    }
    const clean=row=>({...program(row),id:row.id,revision:row.revision});
    function list(){
      return run('presets','readonly',(store,radio,done,guard)=>{
        const request=store.index('radio').getAll(radio);
        request.onsuccess=guard(()=>done(request.result.map(clean).sort((a,b)=>a.name.localeCompare(b.name))));
      });
    }
    function freshID(){
      const random=env.crypto.getRandomValues(new Uint32Array(4));
      return Array.from(random,n=>n.toString(16).padStart(8,'0')).join('');
    }
    function edit(id,change,{revision,copy=false}={}){
      return run('presets','readwrite',(store,radio,done,guard)=>{
        function update(previous){
          if(id && !previous)throw Error('Preset no longer exists.');
          if(revision!=null && revision!==(previous?.revision||0))throw Error('Preset changed in another tab. Reload it before saving.');
          const value=change(previous);
          if(!value){store.delete([radio,id]);return;}
          const create=copy||!previous;
          const row={...program(value),id:create?freshID():id,scope:radio,revision:create?1:previous.revision+1};
          if(create)store.add(row);else store.put(row);
          done(clean(row));
        }
        if(!id)return update(null);
        const get=store.get([radio,id]);
        get.onsuccess=guard(()=>update(get.result));
      });
    }
    function save(value){return edit(value.id,()=>value,{revision:value.revision});}
    function saveDraft(key,source){
      return run('drafts','readwrite',(store,radio)=>{
        const id=[radio,key??''];
        if(source==='')store.delete(id);
        else store.put(validateSource(source),id);
      });
    }
    function draft(key){
      return run('drafts','readonly',(store,radio,done,guard)=>{
        const request=store.get([radio,key??'']);
        request.onsuccess=guard(()=>done(validateSource(request.result??'',true)));
      });
    }
    scope(null);
    return {scope,settings:()=>({...values}),configure,track,setTrack,mapMessage,senderCode,
      storageWarning:()=>warning,saveDraft,draft,list,save,
      remove:(id,revision)=>edit(id,()=>null,{revision}),
      rename:(id,name,revision)=>edit(id,row=>({...row,name}),{revision}),
      duplicate:(id,name)=>edit(id,row=>({...row,name:name||row.name.slice(0,95)+' copy'}),{copy:true}),
      importPreset,exportPreset};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={createState,exportPreset,importPreset};
  if(root)root.MixerState=createState(root);
})(typeof window==='undefined'?null:window);
