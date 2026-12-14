// Settings → Profile → Layout sync: a device that opts in keeps its track layout in Farscape and takes up the layout
// another opted-in device saved there. Off by default, chosen per device, and never carried by a profile.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
const constants=app.split('\n').filter(line=>!line.startsWith('const LAYOUT_SYNC_STORAGE=')).filter(line=>/^const [A-Z_]+_STORAGE\b|^const TRACK_GROUPS_STORAGE=|^const COLLAPSED_GROUP_MESSAGES_STORAGE=/.test(line)).join('\n')+'\n';
const profileCode=app.slice(app.indexOf("const TRACK_LAYOUT_FORMAT="),app.indexOf("function blobToBase64("));
const syncCode=app.slice(app.indexOf("const LAYOUT_SYNC_STORAGE="),app.indexOf("$('layoutSync').onchange"));
function storage(entries={}){const m=new Map(Object.entries(entries));return {m,getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};}

// A fake Farscape keeping one synced layout, as src/web.rs does.
function server(){
  const s={saved:null,clock:Date.now(),posts:0};
  s.fetch=async(url,options={})=>{
    const ok=body=>({ok:true,status:200,json:async()=>JSON.parse(JSON.stringify(body))});
    if(options.method==='POST'){s.posts++;const {layout}=JSON.parse(options.body);const revision=Math.max(++s.clock,(s.saved?.revision||0)+1);s.saved={revision,layout};return ok({revision});}
    const since=Number(new URL(url,'http://x').searchParams.get('since'));
    if(!s.saved)return ok({revision:null});
    return ok(s.saved.revision===since?{revision:since}:s.saved);
  };
  return s;
}
// One device: its own storage, page state and timers, talking to the shared server.
function device(srv,entries={},{hidden=false}={}){
  const els={};const el=id=>els[id]??={id,checked:false,disabled:false,textContent:'',hidden:false,value:''};
  const ctx={localStorage:storage(entries),sessionStorage:storage(),fetch:srv.fetch,live:true,channelEmojis:{},drafts:['',''],
    timelineComposerDrafts:new Map(),timelineReplyDrafts:new Map(),profileReloading:false,reloads:0,
    document:{hidden,addEventListener(){},querySelector:()=>null},window:{addEventListener(){}},$:el,Date,JSON,Math,Number,Object,String,URL,TypeError,
    setTimeout:()=>0,clearTimeout(){},saveProfileState(){},serverProfileError:async(_,fallback)=>fallback,messageSendsInFlight:0,
    applyProfileConversations:async conversations=>{ctx.channelEmojis=Object.fromEntries(Object.entries(conversations).filter(([,c])=>c.emoji).map(([k,c])=>[k,c.emoji]));},
    location:{reload(){ctx.reloads++;}}};
  vm.createContext(ctx);
  vm.runInContext(constants+profileCode+syncCode+';this.api={readLayoutSync,writeLayoutSync,layoutSyncDecision,layoutSyncHash,layoutSyncTick,layoutSyncSnapshot,PROFILE_KEYS,PROFILE_EXCLUDED_KEYS,TRACK_LAYOUT_KEYS,get pending(){return layoutSyncPending;},set activity(v){layoutSyncActivity=v;}};',ctx);
  // After a reload the page starts afresh from storage.
  ctx.restart=()=>{ctx.profileReloading=false;ctx.api.activity=0;};
  return ctx;
}
const ORDER='meshcore.timeline.track-order.v1';
// A device that already syncs and has not changed its layout since it last synced (an older revision).
function synced(d){const {settings,emojis}=d.api.layoutSyncSnapshot(d.localStorage,d.channelEmojis);d.api.writeLayoutSync({on:true,revision:1,hash:d.api.layoutSyncHash(settings,emojis),changed:0});}

test('layout sync is off by default, per device, and kept out of profiles',()=>{
  const d=device(server());
  assert.equal(d.api.readLayoutSync(),null);
  assert.ok(d.api.PROFILE_EXCLUDED_KEYS.includes('farscape.layout-sync.v1'));
  assert.ok(!d.api.PROFILE_KEYS.includes('farscape.layout-sync.v1'));
  assert.match(html,/<input id="layoutSync" type="checkbox">/);
  assert.doesNotMatch(html,/id="layoutSync"[^>]*checked/);
  assert.match(app,/drafts\.fill\(''\); refreshServerProfiles\(\); startLayoutSync\(\); \}/,'starts once connected to Farscape');
});
test('the fingerprint ignores key order and notices any change',()=>{
  const {api}=device(server());
  assert.equal(api.layoutSyncHash({a:'1',b:'2'},{x:'🐝'}),api.layoutSyncHash({b:'2',a:'1'},{x:'🐝'}));
  assert.notEqual(api.layoutSyncHash({a:'1'},{}),api.layoutSyncHash({a:'2'},{}));
  assert.notEqual(api.layoutSyncHash({a:'1'},{}),api.layoutSyncHash({a:'1'},{x:'🐝'}));
});
test('decisions: upload local changes, take up others’, and let the later change win',()=>{
  const {api}=device(server()),state=(revision,hash,changed=0)=>({on:true,revision,hash,changed});
  assert.equal(api.layoutSyncDecision(state(null,''),'L',{revision:null,hash:null}),'upload','nothing on the server yet');
  assert.equal(api.layoutSyncDecision(state(5,'L'),'L',{revision:5,hash:null}),'none');
  assert.equal(api.layoutSyncDecision(state(5,'L'),'M',{revision:5,hash:null}),'upload');
  assert.equal(api.layoutSyncDecision(state(5,'L'),'L',{revision:9,hash:'R'}),'apply');
  assert.equal(api.layoutSyncDecision(state(5,'L'),'R',{revision:9,hash:'R'}),'adopt','the same layout needs no reload');
  assert.equal(api.layoutSyncDecision(state(5,'L',8),'M',{revision:9,hash:'R'}),'apply','the server’s change is later');
  assert.equal(api.layoutSyncDecision(state(5,'L',10),'M',{revision:9,hash:'R'}),'upload','this device’s change is later');
});
test('a change on one device reaches another, which reloads with it',async()=>{
  const srv=server(),a=device(srv,{[ORDER]:'["channel:1","channel:2"]'}),b=device(srv,{[ORDER]:'["channel:2"]'});
  a.api.writeLayoutSync({on:true,revision:null,hash:'',changed:0});await a.api.layoutSyncTick();
  assert.equal(srv.saved.layout.settings[ORDER],'["channel:1","channel:2"]');assert.equal(srv.saved.layout.format,'farscape-track-layout');
  synced(b);b.document.hidden=true;await b.api.layoutSyncTick();
  assert.equal(b.reloads,1);assert.equal(b.localStorage.getItem(ORDER),'["channel:1","channel:2"]');
  assert.equal(b.sessionStorage.getItem('farscape.layout-sync.applied'),'1','the reloaded page says why');
  b.restart();await b.api.layoutSyncTick();assert.equal(b.reloads,1,'once applied, it stays put');
  const posts=srv.posts;await a.api.layoutSyncTick();assert.equal(srv.posts,posts,'nothing changed, nothing sent');
  // Now B changes the order; A takes it up.
  b.localStorage.setItem(ORDER,'["channel:3"]');await b.api.layoutSyncTick();
  a.document.hidden=true;await a.api.layoutSyncTick();
  assert.equal(a.localStorage.getItem(ORDER),'["channel:3"]');assert.equal(a.reloads,1);
});
test('a device that does not sync is left alone',async()=>{
  const srv=server(),a=device(srv,{[ORDER]:'["channel:1"]'}),c=device(srv,{[ORDER]:'["channel:9"]'});
  a.api.writeLayoutSync({on:true,revision:null,hash:'',changed:0});await a.api.layoutSyncTick();
  c.document.hidden=true;await c.api.layoutSyncTick();
  assert.equal(c.localStorage.getItem(ORDER),'["channel:9"]');assert.equal(c.reloads,0);assert.equal(srv.saved.layout.settings[ORDER],'["channel:1"]');
});
test('emojis travel with the layout',async()=>{
  const srv=server(),a=device(srv),b=device(srv);
  a.channelEmojis={'channel-stable:abc':'📡'};a.api.writeLayoutSync({on:true,revision:null,hash:'',changed:0});await a.api.layoutSyncTick();
  synced(b);b.document.hidden=true;await b.api.layoutSyncTick();
  assert.deepEqual({...b.channelEmojis},{'channel-stable:abc':'📡'});
});
test('a visible page waits until it is left alone, and never reloads over typing or a send',async()=>{
  const srv=server(),a=device(srv,{[ORDER]:'["channel:1"]'}),b=device(srv);
  a.api.writeLayoutSync({on:true,revision:null,hash:'',changed:0});await a.api.layoutSyncTick();
  synced(b);
  b.api.activity=Date.now();await b.api.layoutSyncTick();
  assert.equal(b.reloads,0,'in use just now');assert.ok(b.api.pending,'kept for later');
  b.api.activity=0;b.drafts[1]='half a message';await b.api.layoutSyncTick();assert.equal(b.reloads,0,'typed text would be lost');
  b.drafts[1]='';b.messageSendsInFlight=1;b.document.hidden=true;await b.api.layoutSyncTick();assert.equal(b.reloads,0,'a long message is still going out');
  b.messageSendsInFlight=0;b.timelineReplyDrafts.set('k','@Bob ');await b.api.layoutSyncTick();assert.equal(b.reloads,1,'a reply holding only a name is not kept');
});
test('turning sync off stops it',async()=>{
  const srv=server(),a=device(srv,{[ORDER]:'["channel:1"]'});
  a.api.writeLayoutSync({on:true,revision:null,hash:'',changed:0});await a.api.layoutSyncTick();
  a.api.writeLayoutSync(null);a.localStorage.setItem(ORDER,'["channel:2"]');await a.api.layoutSyncTick();
  assert.equal(srv.saved.layout.settings[ORDER],'["channel:1"]');
});
