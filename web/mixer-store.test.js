const test=require('node:test');
const assert=require('node:assert/strict');
const {IDBFactory}=require('fake-indexeddb');
const {createStore}=require('./mixer-store');

const sorted=v=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])):v;
// Answers like src/mixer_store.rs, which also sorts the names within a value.
function fakeHost(){
  const host={revision:0,items:new Map(),posts:[],gets:[],down:false,refuse:'',hold:null,seed(changes){
    let changed=false;
    const revision=host.revision+1;
    for(const [key,value] of Object.entries(changes)){
      if(JSON.stringify(sorted(value))===JSON.stringify(host.items.get(key)?.[1]??null))continue;
      host.items.set(key,[revision,sorted(value)]);
      changed=true;
    }
    if(changed)host.revision=revision;
  },
  value:key=>host.items.get(key)?.[1]??undefined,
  keys:()=>[...host.items].filter(([,[,value]])=>value!==null).map(([key])=>key).sort(),
  async fetch(path,options){
    const reply=(ok,value)=>({ok,json:async()=>JSON.parse(JSON.stringify(value))});
    if(options.method==='POST'){
      const {changes}=JSON.parse(options.body);
      host.posts.push(changes);
      if(host.hold)await host.hold;
      if(host.down)throw new TypeError('Failed to fetch');
      if(host.refuse)return reply(false,{error:host.refuse});
      host.seed(changes);
      return reply(true,{revision:host.revision});
    }
    host.gets.push(path);
    if(host.down)throw new TypeError('Failed to fetch');
    let since=/\?since=(\d+)$/.exec(path)?.[1];
    since=since===undefined||Number(since)>host.revision?null:Number(since);
    const items=[...host.items].filter(([,[at,value]])=>since===null?value!==null:at>since).map(([key,[,value]])=>[key,value]);
    return reply(true,{revision:host.revision,full:since===null,items:Object.fromEntries(items)});
  }};
  return host;
}
function fakeStorage(entries={}){
  const map=new Map(Object.entries(entries).map(([key,value])=>[key,typeof value==='string'?value:JSON.stringify(value)]));
  return {map,get length(){return map.size;},key:i=>[...map.keys()][i]??null,getItem:key=>map.has(key)?map.get(key):null,
    setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};
}
// Lets promises and fake-indexeddb, which uses setImmediate, finish.
const settle=async()=>{for(let i=0;i<60;i++)await new Promise(resolve=>setImmediate(resolve));};
function browser(host,{localStorage=fakeStorage(),indexedDB=new IDBFactory(),fetch=host.fetch}={}){
  let now=0,next=0;
  const timers=new Map(),events={},seen=[];
  const document={hidden:false,addEventListener:(name,fn)=>{events[name]=fn;}};
  const env={fetch,localStorage,indexedDB,document,addEventListener:(name,fn)=>{events[name]=fn;},
    setTimeout:(fn,delay)=>{timers.set(++next,[now+delay,fn]);return next;},clearTimeout:id=>timers.delete(id)};
  const store=createStore(env);
  store.subscribe(changed=>seen.push(changed));
  async function pass(ms){
    const until=now+ms;
    for(;;){
      await settle();
      const due=[...timers].filter(([,[at]])=>at<=until).sort((a,b)=>a[1][0]-b[1][0])[0];
      if(!due)break;
      timers.delete(due[0]);
      now=due[1][0];
      due[1][1]();
    }
    now=until;
  }
  return {env,store,seen,events,document,pass,localStorage,indexedDB};
}
async function loaded(host,options){const b=browser(host,options);await b.pass(0);b.seen.length=0;return b;}
const code='s("bd*4")';
async function oldPrograms({presets=[],drafts=[]}={}){
  const factory=new IDBFactory();
  const db=await new Promise(resolve=>{
    const request=factory.open('farscape-mixer',1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('presets',{keyPath:['scope','id']}).createIndex('radio','scope');
      request.result.createObjectStore('drafts');
    };
    request.onsuccess=()=>resolve(request.result);
  });
  const tx=db.transaction(['presets','drafts'],'readwrite');
  for(const row of presets)tx.objectStore('presets').put(row);
  for(const [key,source] of drafts)tx.objectStore('drafts').put(source,key);
  await new Promise(resolve=>{tx.oncomplete=resolve;});
  db.close();
  return factory;
}
const names=async factory=>(await factory.databases()).map(db=>db.name);
const preset={scope:'radio:A',id:'abc',name:'Mine',kind:'track',source:code,runtime:'@strudel/web@1.4.0',revision:3};
const oldStorage=()=>fakeStorage({
  'farscape.mixer.v1.radio:A':{schemaVersion:1,settings:{grid:'1/8',bpm:120},tracks:[['channel:1',{level:30}],['dm:x:2',{level:40}],[7],null]},
  'farscape.daymix.v1':{bpm:99,mood:'calm'},
  'farscape.daymix.tracks.v1.radio:A':[['channel:1',{level:10}]],
  'farscape.daymix.tracks.v1.disconnected':[['',{samples:true}]],
  'farscape.theme':'dark'});

test('first load gives the host’s values, then fetches only what is new',async()=>{
  const host=fakeHost();
  host.seed({daymix:{bpm:90},'track:radio:A:x':{level:5}});
  const {store,seen,pass}=browser(host);
  assert.equal(store.loaded,false);
  await pass(0);
  await store.ready;
  assert.equal(store.loaded,true);
  assert.deepEqual(store.get('daymix'),{bpm:90});
  assert.deepEqual(store.keys('track:'),['track:radio:A:x']);
  assert.deepEqual(seen,[['daymix','track:radio:A:x']]);
  await pass(10000);
  assert.deepEqual(host.gets,['/api/mixer-store','/api/mixer-store?since=1']);
  assert.deepEqual(host.posts,[]);
});
test('changes are sent together after a pause, and only what changed',async()=>{
  const host=fakeHost();
  host.seed({daymix:{bpm:90,mood:'calm'}});
  const {store,seen,pass}=await loaded(host);
  store.set('daymix',{mood:'calm',bpm:90});
  await pass(1000);
  assert.equal(host.posts.length,0,'the order of names is not a change');
  const value={grid:'1/4',bpm:1};
  store.set('mix:a',value);
  await pass(300);
  value.bpm=2;
  store.set('mix:a',value);
  store.set('library:a:x',null);
  await pass(300);
  assert.equal(host.posts.length,0);
  await pass(200);
  assert.deepEqual(host.posts,[{'mix:a':{grid:'1/4',bpm:2}}]);
  assert.deepEqual(seen.flat(),[],'its own change is not news');
  store.set('mix:a',null);
  await pass(400);
  assert.deepEqual(host.posts[1],{'mix:a':null});
  assert.equal(store.get('mix:a'),undefined);
});
test('large changes are split and flush sends them all',async()=>{
  const host=fakeHost(),{store}=await loaded(host);
  for(const id of 'abcd')store.set('draft:'+id,id.repeat(150000));
  await store.flush();
  assert.deepEqual(host.posts.map(changes=>Object.keys(changes).length),[2,2]);
  assert.equal(host.keys().length,4);
});
test('edits made while a save is on its way are sent next',async()=>{
  const host=fakeHost(),{store,pass}=await loaded(host);
  let release;
  host.hold=new Promise(resolve=>{release=resolve;});
  store.set('daymix',1);
  const done=store.flush();
  await settle();
  store.set('daymix',2);
  store.set('mix:a',3);
  host.hold=null;
  release();
  await done;
  assert.deepEqual(host.posts,[{daymix:1},{daymix:2,'mix:a':3}]);
  assert.equal(store.get('daymix'),2);
  await pass(400);
  assert.equal(host.posts.length,2);
});
test('a failed save keeps the edits, warns, tries again and clears the warning',async()=>{
  const host=fakeHost(),{store,seen,pass}=await loaded(host);
  host.down=true;
  store.set('daymix',1);
  store.set('mix:a',1);
  await pass(400);
  assert.match(store.warning,/^Farscape can’t be reached\. Mixer changes are not saved yet/);
  assert.ok(seen.length,'the page is told, so it can show the warning');
  await assert.rejects(store.flush(),/can’t be reached.*not saved/);
  store.set('daymix',2);
  host.down=false;
  host.refuse='Storage is full.';
  await pass(400);
  assert.match(store.warning,/^Storage is full\./);
  host.refuse='';
  await pass(5000);
  assert.equal(store.warning,'');
  assert.equal(host.value('daymix'),2);
  assert.equal(host.value('mix:a'),1);
});
test('a host that is away at first is tried until it answers',async()=>{
  const host=fakeHost();
  host.seed({daymix:1,'draft:a:':'host'});
  host.down=true;
  const localStorage=oldStorage(),{store,pass}=browser(host,{localStorage});
  await pass(0);
  store.set('draft:a:','typed');
  await pass(10000);
  assert.equal(store.loaded,false);
  assert.equal(host.posts.length,0);
  assert.equal(localStorage.map.size,5);
  host.down=false;
  await pass(5000);
  assert.equal(store.get('daymix'),1);
  assert.equal(host.value('draft:a:'),'typed');
  assert.equal(store.warning,'');
});
test('switching something off before the host answers is not ignored',async()=>{
  const host=fakeHost();
  host.seed({'library:a:x':true});
  const {store,pass}=browser(host);
  store.set('library:a:x',null);
  await pass(0);
  assert.equal(store.get('library:a:x'),undefined);
  assert.deepEqual(host.keys(),[]);
});
test('remote changes and deletions arrive but never replace unsent edits',async()=>{
  const host=fakeHost();
  host.seed({'draft:a:x':'one','draft:a:y':'two','draft:a:z':'three'});
  const {env,store,seen,pass}=await loaded(host);
  const fetch=env.fetch;
  // Edited while the news is on its way.
  env.fetch=async(path,options)=>{
    const reply=await fetch(path,options);
    if(!options.method){env.fetch=fetch;store.set('draft:a:x','mine');}
    return reply;
  };
  host.seed({'draft:a:x':'theirs','draft:a:y':null,'draft:a:z':'new'});
  await pass(10000);
  assert.deepEqual(seen,[['draft:a:y','draft:a:z']]);
  assert.equal(store.get('draft:a:x'),'mine');
  assert.equal(store.get('draft:a:y'),undefined);
  assert.equal(store.get('draft:a:z'),'new');
  await pass(400);
  assert.equal(host.value('draft:a:x'),'mine');
});
test('a listener that fails does not hide the change from others or stop saving',async t=>{
  t.mock.method(console,'error',()=>{});
  const host=fakeHost(),{store,pass}=await loaded(host),seen=[];
  store.subscribe(()=>{throw Error('broken');});
  store.subscribe(changed=>seen.push(...changed));
  host.seed({daymix:1});
  await pass(10000);
  assert.deepEqual(seen,['daymix']);
  assert.equal(store.warning,'');
});
test('a host that started again replaces everything except unsent edits',async()=>{
  const host=fakeHost();
  host.seed({daymix:1});
  host.seed({'mix:a':1,'mix:b':1});
  host.revision=100;
  const {store,seen,pass}=await loaded(host);
  host.items.clear();host.revision=0;
  host.seed({daymix:7});
  await pass(9900);
  store.set('mix:b',2);
  await pass(400);
  assert.deepEqual(seen,[['mix:a','daymix']]);
  assert.equal(store.get('mix:a'),undefined);
  assert.deepEqual(host.keys(),['daymix','mix:b']);
  assert.equal(store.get('mix:b'),2);
});
test('two browsers changing different tracks keep both changes',async()=>{
  const host=fakeHost(),a=await loaded(host),b=await loaded(host);
  a.store.set('track:r:1',{level:1});
  b.store.set('track:r:2',{level:2});
  await Promise.all([a.store.flush(),b.store.flush()]);
  await a.pass(10000);await b.pass(10000);
  for(const {store} of [a,b]){
    assert.deepEqual(store.get('track:r:1'),{level:1});
    assert.deepEqual(store.get('track:r:2'),{level:2});
  }
});
test('closing the page sends what is unsent or cut off, within the browser’s limit',async()=>{
  const host=fakeHost(),{env,store,events}=await loaded(host);
  host.hold=new Promise(()=>{});
  store.set('daymix',1);
  store.flush();
  await settle();
  store.set('draft:a:big','x'.repeat(70000));
  store.set('draft:a:x','é'.repeat(20000));
  let sent;
  env.fetch=(path,options)=>{sent=options;return Promise.reject(new TypeError('gone'));};
  events.pagehide();
  assert.equal(sent.keepalive,true);
  assert.ok(new TextEncoder().encode(sent.body).length<65536);
  assert.deepEqual(Object.keys(JSON.parse(sent.body).changes),['daymix','draft:a:x']);
});
test('a hidden page saves its edits, then rests until it is shown',async()=>{
  const host=fakeHost(),{store,events,document,pass}=await loaded(host);
  store.set('daymix',1);
  document.hidden=true;
  events.visibilitychange();
  await pass(0);
  assert.equal(host.value('daymix'),1);
  const {length}=host.gets;
  await pass(60000);
  assert.equal(host.gets.length,length);
  document.hidden=false;
  events.visibilitychange();
  await pass(0);
  assert.equal(host.gets.length,length+1);
});

test('all old browser settings move to the host, then leave the browser',async()=>{
  const host=fakeHost(),localStorage=oldStorage();
  const indexedDB=await oldPrograms({presets:[preset],drafts:[[['radio:A',''],'backing'],[['radio:A','daymix:channel:1'],code]]});
  const {store,seen,pass}=browser(host,{localStorage,indexedDB});
  await pass(0);
  assert.deepEqual(host.value('mix:radio:A'),{bpm:120,grid:'1/8'});
  assert.deepEqual(host.value('track:radio:A:channel:1'),{level:30});
  assert.deepEqual(host.value('track:radio:A:dm:x:2'),{level:40});
  assert.deepEqual(host.value('daymix'),{bpm:99,mood:'calm'});
  assert.deepEqual(host.value('daymix-tracks:radio:A'),[['channel:1',{level:10}]]);
  assert.deepEqual(host.value('daymix-tracks:disconnected'),[['',{samples:true}]]);
  assert.deepEqual(host.value('preset:radio:A:abc'),{name:'Mine',kind:'track',source:code,runtime:preset.runtime,revision:3});
  assert.equal(host.value('draft:radio:A:'),'backing');
  assert.equal(host.value('draft:radio:A:daymix:channel:1'),code);
  assert.equal(host.keys().length,9);
  assert.ok(seen[0].includes('mix:radio:A'));
  assert.deepEqual(store.get('daymix'),{bpm:99,mood:'calm'});
  assert.deepEqual([...localStorage.map.keys()],['farscape.theme']);
  assert.deepEqual(await names(indexedDB),[]);
});
test('the host’s values win and conflicting code becomes one preset',async()=>{
  const host=fakeHost();
  host.seed({daymix:{bpm:1},'mix:radio:A':{bpm:2},'preset:radio:A:abc':{name:'Host'},'draft:radio:A:':'host','draft:radio:A:x':'same'});
  const drafts=[[['radio:A',''],'mine'],[['radio:A','x'],'same'],[['radio:A','y'],'free']];
  let extra;
  for(let i=0;i<2;i++){
    const localStorage=oldStorage(),indexedDB=await oldPrograms({presets:[preset],drafts});
    const {pass}=browser(host,{localStorage,indexedDB});
    await pass(0);
    assert.deepEqual(host.value('daymix'),{bpm:1});
    assert.deepEqual(host.value('mix:radio:A'),{bpm:2});
    assert.deepEqual(host.value('track:radio:A:channel:1'),{level:30});
    assert.deepEqual(host.value('preset:radio:A:abc'),{name:'Host'});
    assert.equal(host.value('draft:radio:A:'),'host');
    assert.equal(host.value('draft:radio:A:y'),'free');
    extra=host.keys().filter(key=>key.includes(':browser-'));
    assert.equal(extra.length,1);
    assert.equal(localStorage.map.size,1);
    assert.deepEqual(await names(indexedDB),[]);
  }
  const {name,...rest}=host.value(extra[0]);
  assert.match(name,/^Draft from another browser/);
  assert.deepEqual(rest,{kind:'backing',source:'mine',revision:1});
});
test('old code is kept even if its draft was typed over before the host answered',async()=>{
  for(const typed of ['new',null]){
    const host=fakeHost(),indexedDB=await oldPrograms({drafts:[[['radio:A','x'],code]]});
    const {store,pass}=browser(host,{indexedDB});
    store.set('draft:radio:A:x',typed);
    await pass(0);
    assert.equal(store.get('draft:radio:A:x'),typed??undefined);
    assert.equal(store.get(store.keys('preset:radio:A:')[0])?.source,code);
  }
});
test('browser copies stay until the host has saved them',async()=>{
  const host=fakeHost(),localStorage=oldStorage();
  const indexedDB=await oldPrograms({presets:[preset]});
  host.refuse='Storage is full.';
  const {store,pass}=browser(host,{localStorage,indexedDB});
  await pass(20000);
  assert.equal(store.loaded,true);
  assert.match(store.warning,/^Storage is full\./);
  assert.equal(localStorage.map.size,5);
  assert.deepEqual(await names(indexedDB),['farscape-mixer']);
  // An older page, still open, changes one meanwhile.
  localStorage.setItem('farscape.daymix.v1','{"bpm":50}');
  host.refuse='';
  await pass(5000);
  assert.deepEqual([...localStorage.map.keys()],['farscape.daymix.v1','farscape.theme']);
  assert.deepEqual(await names(indexedDB),[]);
  assert.equal(host.keys().length,7);
});
test('settings that cannot be read stay in the browser',async()=>{
  const broken={'farscape.daymix.v1':'{broken','farscape.mixer.v1.radio:A':{schemaVersion:2,settings:{}},'farscape.daymix.other':'1'};
  const host=fakeHost(),localStorage=fakeStorage({...broken,'farscape.mixer.v1.disconnected':{schemaVersion:1,settings:{bpm:80}}});
  await loaded(host,{localStorage});
  assert.deepEqual(host.keys(),['mix:disconnected']);
  assert.deepEqual([...localStorage.map.keys()],Object.keys(broken));
});
test('no database is created, and an unusable or silent one does not stop the store',async()=>{
  const host=fakeHost(),fresh=await loaded(host);
  assert.deepEqual(await names(fresh.indexedDB),[]);
  const blocked=browser(host,{indexedDB:null});
  Object.defineProperty(blocked.env,'localStorage',{get(){throw Error('denied');}});
  await blocked.pass(0);
  assert.equal(blocked.store.loaded,true);
  let deleted=0;
  const silent=browser(host,{localStorage:oldStorage(),indexedDB:{open:()=>({}),deleteDatabase:()=>deleted++}});
  await silent.pass(0);
  assert.equal(silent.store.loaded,false);
  await silent.pass(3000);
  assert.equal(silent.store.loaded,true);
  assert.equal(silent.localStorage.map.size,1);
  assert.equal(deleted,0);
});
test('a database of another shape is left alone',async()=>{
  const indexedDB=new IDBFactory();
  await new Promise(resolve=>{const request=indexedDB.open('farscape-mixer',1);request.onsuccess=()=>{request.result.close();resolve();};});
  const {store}=await loaded(fakeHost(),{indexedDB});
  assert.equal(store.loaded,true);
  assert.deepEqual(await names(indexedDB),['farscape-mixer']);
});
