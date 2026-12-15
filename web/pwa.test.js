// Farscape installs as an app (a PWA) when served over HTTPS: a manifest with an id and icons, a service worker that
// fetches from Farscape first and keeps a copy for when it can't be reached, and Settings → Updates saying how.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=f=>fs.readFileSync(__dirname+'/'+f,'utf8');
const app=read('app.js'),html=read('index.html'),sw=read('sw.js'),server=fs.readFileSync(__dirname+'/../src/web.rs','utf8');
test('the manifest names the app, its start and its icons',()=>{
  const m=JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.id,'/');assert.equal(m.start_url,'/');assert.equal(m.display,'standalone');
  assert.deepEqual(m.icons.map(i=>i.sizes),['192x192','512x512']);
  assert.match(html,/<link rel="manifest" href="\/manifest\.webmanifest">/);
});
test('the service worker is served from the root and registered only where browsers allow it',()=>{
  assert.match(server,/\("\/sw\.js", "text\/javascript; charset=utf-8", include_bytes!\("\.\.\/web\/sw\.js"\)\)/);
  assert.match(app,/if\(window\.isSecureContext && 'serviceWorker' in navigator\)navigator\.serviceWorker\.register\('\/sw\.js'\)/);
});
// The worker's fetch handler, run against a fake network and cache.
function worker(network){
  const handlers={},store=new Map(),self={location:{origin:'https://farscape.test'},addEventListener:(t,f)=>handlers[t]=f,skipWaiting:()=>{},clients:{claim:()=>{}}};
  const caches={open:async()=>({put:async(k,v)=>store.set(k,v),add:async()=>{}}),match:async k=>store.get(k),keys:async()=>[],delete:async()=>{}};
  vm.runInNewContext(sw,{self,caches,fetch:network,URL,Response:{error:()=>'error'},Request:class{},Promise});
  const pending=[];
  const run=async(url,init={})=>{let answer;handlers.fetch({request:{url,method:init.method||'GET',mode:init.mode||'cors'},waitUntil:p=>pending.push(p),respondWith:p=>answer=p});return answer?await answer:'passed through';};
  return {run,store,pending};
}
test('pages and files come from Farscape first, and the copy kept is used only when it does not answer',async()=>{
  let up=true;const fresh={ok:true,type:'basic',clone(){return 'copy';}};
  const {run,store,pending}=worker(async()=>{if(!up)throw TypeError('offline');return fresh;});
  assert.equal(await run('https://farscape.test/app.js?v=2'),fresh);
  assert.equal(pending.length,1,'the worker stays alive until the write finishes');
  await Promise.all(pending);
  assert.equal(store.get('/app.js'),'copy','kept under its path');
  assert.equal(await run('https://farscape.test/api/state'),'passed through','messages are never kept');
  assert.equal(await run('https://farscape.test/eink/stamp'),'passed through');
  assert.equal(await run('https://farscape.test/api/action',{method:'POST'}),'passed through');
  assert.equal(await run('https://elsewhere.test/x.js'),'passed through');
  up=false;
  assert.equal(await run('https://farscape.test/app.js?v=3'),'copy');
  store.set('/','page');
  assert.equal(await run('https://farscape.test/?view=chat',{mode:'navigate'}),'page');
  assert.equal(await run('https://farscape.test/missing.js'),'passed through');
  assert.equal(await run('https://farscape.test/compat.js'),'error');
});
test('Settings → Updates says how to install it',()=>{
  assert.match(html,/<h3 id="appInstallTitle">Install as an app<\/h3><p id="appInstallStatus">/);
  assert.match(html,/<button type="button" id="appInstall" hidden>Install Farscape<\/button>/);
  assert.match(app,/window\.addEventListener\('beforeinstallprompt',e=>\{e\.preventDefault\(\);appInstallPrompt=e;syncAppInstall\(\);\}\);/);
  assert.match(app,/if\(!window\.isSecureContext\)return 'To install Farscape as an app, open it over HTTPS/);
});
test('reader pages and replies never enter the offline cache',async()=>{
  const {run,store}=worker(async()=>{throw Error('offline');});
  for(const path of ['/lite?c=1','/kindle?c=2','/eink','/eink/reply?id=3']){
    store.set(path.split('?')[0],'another conversation');
    assert.equal(await run('https://farscape.test'+path,{mode:'navigate'}),'passed through');
  }
});
