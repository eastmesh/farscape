// Mixer, Strudel and Day Mix settings live on the Farscape host, shared by every browser that opens it.
// This holds a copy in memory, sends what changes here and fetches what changed elsewhere. Nothing is kept in the browser.
(function(root){
  'use strict';
  const URL_PATH='/api/mixer-store',POLL=10000,RETRY=5000,DELAY=400,BATCH=1048576;
  // The host sorts names within a value, so their order must not count as a difference.
  const text=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
    Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])):v);
  const same=(a,b)=>text(a)===text(b);
  const UNREACHABLE='Farscape can’t be reached.';
  function createStore(env){
    // pending: changed here and not yet sent. sending: on its way.
    const items=new Map(),pending=new Map(),listeners=new Set();
    let sending=new Map(),revision=null,loaded=false,warning='',timer=0,running=null,moved=null,announce;
    const ready=new Promise(resolve=>{announce=resolve;});
    const later=delay=>{env.clearTimeout(timer);timer=env.setTimeout(()=>sync().catch(()=>{}),delay);};
    async function request(path,options){
      let response,reply;
      try{response=await env.fetch(path,{cache:'no-store',...options});}catch{throw Error(UNREACHABLE);}
      try{reply=await response.json();}catch{}
      if(response.ok&&reply)return reply;
      throw Error(reply?.error||'Farscape could not save the Mixer settings.');
    }
    const post=(changes,extra)=>request(URL_PATH,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({changes:Object.fromEntries(changes)}),...extra});
    async function push(){
      while(pending.size){
        let size=0;
        for(const [key,value] of pending){
          size+=key.length+JSON.stringify(value).length*3;
          if(sending.size&&size>BATCH)break;
          sending.set(key,value);
        }
        for(const key of sending.keys())pending.delete(key);
        try{await post(sending);}
        catch(error){
          // A newer value typed meanwhile wins over the one that failed.
          for(const [key,value] of sending)if(!pending.has(key))pending.set(key,value);
          throw error;
        }finally{sending=new Map();}
      }
    }
    async function pull(){
      const reply=await request(URL_PATH+(revision===null?'':'?since='+revision));
      const changed=[],take=(key,value)=>{
        if(pending.has(key)||same(items.get(key)??null,value))return;
        if(value===null)items.delete(key);else items.set(key,value);
        changed.push(key);
      };
      if(reply.full)for(const key of [...items.keys()])if(!Object.prototype.hasOwnProperty.call(reply.items,key))take(key,null);
      for(const [key,value] of Object.entries(reply.items))take(key,value);
      revision=reply.revision;
      return changed;
    }
    function tell(changed){
      // One failing listener must not keep the news from the others.
      for(const fn of listeners)try{fn(changed);}catch(error){console.error(error);}
    }
    // Send first, so what is fetched already includes it. One exchange at a time.
    function sync(){
      if(running)return running;
      env.clearTimeout(timer);
      running=(async()=>{
        try{
          const old=loaded?null:browserPrograms();
          if(loaded)await push();
          const changed=await pull();
          if(old){
            adopt(await old);
            for(const key of pending.keys())if(!changed.includes(key))changed.push(key);
            loaded=true;
            announce();
          }
          warning='';
          tell(changed);
          // At once, while what was just fetched is still current: another browser may be moving its settings too.
          if(old)await push();
          if(moved&&!pending.size){moved();moved=null;}
        }catch(error){
          warning=error.message+' Mixer changes are not saved yet. Trying again…';
          tell([]);
          throw Error(warning);
        }finally{
          running=null;
          if(warning)later(RETRY);
          else if(pending.size)later(DELAY);
          else if(!env.document?.hidden)later(POLL);
        }
      })();
      return running;
    }
    function set(key,value){
      // A copy, so later changes to the caller's object are noticed.
      value=value==null?null:JSON.parse(JSON.stringify(value));
      if(loaded&&same(items.get(key)??null,value))return;
      if(value===null)items.delete(key);else items.set(key,value);
      pending.set(key,value);
      if(loaded&&!running)later(DELAY);
    }
    // Resolves once everything changed so far is on the host.
    async function flush(){
      await ready;
      while(pending.size||sending.size)await sync();
    }

    // Settings an earlier version kept in this browser move to the host once. The host's own values win. Code that differs
    // from the host's becomes a preset, so nothing written here is lost. The browser's copy goes only after the host has it.
    function adopt(old){
      const taken=new Map(),add=(key,value)=>{if(!items.has(key)&&!pending.has(key)&&value!=null)set(key,value);};
      try{
        const local=env.localStorage,names=[];
        for(let i=0;i<local.length;i++){const name=local.key(i);if(/^farscape\.(mixer|daymix)\./.test(name))names.push(name);}
        for(const name of names){
          // What cannot be read stays in the browser.
          const raw=local.getItem(name);
          let value;
          try{value=JSON.parse(raw);}catch{continue;}
          const scope=name.replace(/^farscape\.(mixer|daymix\.tracks)\.v1\./,'');
          if(name==='farscape.daymix.v1')add('daymix',value);
          else if(scope!==name&&name.startsWith('farscape.daymix.'))add('daymix-tracks:'+scope,value);
          else if(scope!==name&&value?.schemaVersion===1){
            add('mix:'+scope,value.settings);
            if(Array.isArray(value.tracks))for(const entry of value.tracks)if(Array.isArray(entry)&&entry[0]&&typeof entry[0]==='string')add('track:'+scope+':'+entry[0],entry[1]);
          }else continue;
          taken.set(name,raw);
        }
      }catch{}
      for(const row of old?.presets||[]){
        const {scope,id,name,kind,source,runtime,revision:edits}=row;
        add('preset:'+scope+':'+id,{name,kind,source,runtime,revision:edits||1});
      }
      for(const [[scope,key],source] of old?.drafts||[]){
        const at='draft:'+scope+':'+key,host=items.get(at);
        if(host===undefined&&!pending.has(at))add(at,source);
        else if(host!==source){
          let hash=0;
          for(const char of key+source)hash=(Math.imul(31,hash)+char.codePointAt(0))>>>0;
          add('preset:'+scope+':browser-'+hash.toString(36),{name:'Draft from another browser '+hash.toString(36),
            kind:!key||key==='daymix-backing'?'backing':'track',source,revision:1});
        }
      }
      // Leave anything that an older page, still open, has changed since. It moves at the next visit.
      if(taken.size||old)moved=()=>{
        try{for(const [name,raw] of taken)if(env.localStorage.getItem(name)===raw)env.localStorage.removeItem(name);}catch{}
        if(old)browserPrograms().then(now=>{if(now&&same(now,old))env.indexedDB.deleteDatabase('farscape-mixer');}).catch(()=>{});
      };
    }
    function browserPrograms(){
      return new Promise(resolve=>{
        // Some Safari versions never answer. The programs then stay in the browser until the next visit.
        env.setTimeout(()=>resolve(null),3000);
        let request;
        try{request=env.indexedDB.open('farscape-mixer');}catch{return resolve(null);}
        // There was no database: do not leave an empty one behind.
        request.onupgradeneeded=()=>request.transaction.abort();
        request.onerror=event=>{event.preventDefault?.();resolve(null);};
        request.onblocked=()=>resolve(null);
        request.onsuccess=()=>{
          const db=request.result;
          try{
            const tx=db.transaction(['presets','drafts']),presets=tx.objectStore('presets').getAll();
            const keys=tx.objectStore('drafts').getAllKeys(),sources=tx.objectStore('drafts').getAll();
            tx.oncomplete=()=>{db.close();resolve({presets:presets.result,drafts:keys.result.map((key,i)=>[key,sources.result[i]])});};
            tx.onabort=()=>{db.close();resolve(null);};
          }catch{db.close();resolve(null);}
        };
      });
    }
    env.document?.addEventListener('visibilitychange',()=>{if(!env.document.hidden||pending.size)later(0);});
    // The last edits before the page closes. Browsers limit what may still be sent to 64 KiB.
    env.addEventListener?.('pagehide',()=>{
      if(!loaded)return;
      const changes=new Map();
      let size=0;
      // What is on its way may be cut off, so it is sent again. Leave out what does not fit.
      for(const [key,value] of new Map([...sending,...pending])){
        const more=new TextEncoder().encode(JSON.stringify([key,value])).length;
        if(size+more<60000){size+=more;changes.set(key,value);}
      }
      if(changes.size)post(changes,{keepalive:true}).catch(()=>{});
    });
    later(0);
    return {ready,set,flush,refresh:sync,get:key=>items.get(key),
      keys:prefix=>[...items.keys()].filter(key=>key.startsWith(prefix)),
      subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},
      get loaded(){return loaded;},get warning(){return warning;}};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={createStore};
  if(root)root.MixerStore=createStore({fetch:root.fetch.bind(root),setTimeout:root.setTimeout.bind(root),clearTimeout:root.clearTimeout.bind(root),
    document:root.document,addEventListener:root.addEventListener.bind(root),
    get localStorage(){return root.localStorage;},get indexedDB(){return root.indexedDB;}});
})(typeof window==='undefined'?null:window);
