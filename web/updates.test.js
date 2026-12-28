import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
test('updates settings are accessible without a companion',()=>{
 assert.match(html,/data-settings-tab="updates"/); assert.match(html,/data-settings-page="updates"/);
 const hardware=app.match(/function hardwareSettingsPage\(page\) \{[^}]+\}/)[0];
 assert.doesNotMatch(hardware,/'updates'/);
});
test('checking and installing use explicit actions and confirmation',async()=>{
 const start=app.indexOf('// Updates controller'); const end=app.indexOf('// End updates controller');
 assert.ok(start>=0 && end>start,'updates controller exists');
 const elements=Object.fromEntries(['updateStatus','updateInstalled','updateLatest','updateCheck','updateInstall','radio','updateChanges','updateChangesTitle','updateChangesList','updateHelp','updatePrerelease','updatePrereleaseHelp'].map(id=>[id,{dataset:{page:'updates'},open:true,replaceChildren(...c){this.children=c;}}]));
 const requests=[];let confirmed=false;
 const ctx={$:id=>elements[id],confirm:()=>confirmed,fetch:async(url,opts)=>{requests.push([url,opts]);return {ok:true,json:async()=>url==='/api/update'?{state:'idle',message:'Ready',installed:'1',latest:'2',available:true}:{}};},setInterval:()=>0};
 runInNewContext(app.slice(start,end),ctx);
 await runInNewContext('updatePoll()',ctx);requests.length=0;
 await elements.updateCheck.onclick();
 assert.equal(JSON.parse(requests[0][1].body).op,'check-update');
 assert.equal(elements.updateInstalled.textContent,'1');assert.equal(elements.updateLatest.textContent,'2');assert.equal(elements.updateInstall.disabled,true);
 // Simulate a completed check after the bounded startup window.
 runInNewContext('updateStarting.deadline=0',ctx);await runInNewContext('updatePoll()',ctx);
 requests.length=0;await elements.updateInstall.onclick();assert.equal(requests.length,0);
 confirmed=true;await elements.updateInstall.onclick();assert.equal(JSON.parse(requests[0][1].body).op,'install-update');
});

test('polling reports progress, loss during restart, and recovery',async()=>{
 const source=app.slice(app.indexOf('// Updates controller'),app.indexOf('// End updates controller'));
 const elements=Object.fromEntries(['updateStatus','updateInstalled','updateLatest','updateCheck','updateInstall','radio','updateChanges','updateChangesTitle','updateChangesList','updateHelp','updatePrerelease','updatePrereleaseHelp'].map(id=>[id,{dataset:{page:'updates'},open:true,replaceChildren(...c){this.children=c;}}]));
 let tick,mode='progress';
 const ctx={$:id=>elements[id],confirm:()=>true,setInterval:fn=>{tick=fn;},fetch:async()=>{
  if(mode==='offline')throw Error('network down');
  return {ok:true,json:async()=>mode==='progress'?{state:'installing',message:'Building',installed:'old',latest:'new',available:true}:{state:'idle',message:'Done',installed:'new',latest:'new',available:false}};
 }};
 runInNewContext(source,ctx);
 await runInNewContext('updatePoll()',ctx);assert.match(elements.updateStatus.textContent,/Building/);assert.equal(elements.updateInstall.disabled,true);
 mode='offline';await runInNewContext('updatePoll()',ctx);assert.match(elements.updateStatus.textContent,/reconnecting/i);
 mode='done';tick();await new Promise(resolve=>setImmediate(resolve));assert.match(elements.updateStatus.textContent,/Done/);assert.equal(elements.updateInstalled.textContent,'new');
});
test('unavailable status and rejected requests remain visible',async()=>{
 const source=app.slice(app.indexOf('// Updates controller'),app.indexOf('// End updates controller'));
 const elements=Object.fromEntries(['updateStatus','updateInstalled','updateLatest','updateCheck','updateInstall','radio','updateChanges','updateChangesTitle','updateChangesList','updateHelp','updatePrerelease','updatePrereleaseHelp'].map(id=>[id,{dataset:{page:'updates'},open:true,replaceChildren(...c){this.children=c;}}]));
 let reject=false;
 const ctx={$:id=>elements[id],confirm:()=>true,setInterval:()=>{},fetch:async()=>reject?{ok:false,json:async()=>({error:'permission denied'})}:{ok:false,status:404}};
 runInNewContext(source,ctx);await runInNewContext('updatePoll()',ctx);assert.match(elements.updateStatus.textContent,/can’t update itself/);assert.equal(elements.updateInstall.disabled,true);
 reject=true;await elements.updateCheck.onclick();assert.match(elements.updateStatus.textContent,/permission denied/);assert.equal(elements.updateCheck.disabled,false);
});


test('accepted action ignores stale ready status until progress or a bounded recovery',async()=>{
 const source=app.slice(app.indexOf('// Updates controller'),app.indexOf('// End updates controller'));
 const elements=Object.fromEntries(['updateStatus','updateInstalled','updateLatest','updateCheck','updateInstall','radio','updateChanges','updateChangesTitle','updateChangesList','updateHelp','updatePrerelease','updatePrereleaseHelp'].map(id=>[id,{dataset:{page:'updates'},open:true,replaceChildren(...c){this.children=c;}}]));
 let now=0, status={state:'idle',message:'Ready',installed:'1',latest:'2',available:true};
 const ctx={$:id=>elements[id],confirm:()=>true,Date:{now:()=>now},setInterval:()=>{},fetch:async(url)=>({ok:true,json:async()=>url==='/api/update'?status:{}})};
 runInNewContext(source,ctx);await runInNewContext('updatePoll()',ctx);
 await elements.updateInstall.onclick();
 assert.match(elements.updateStatus.textContent,/Downloading the update/);assert.equal(elements.updateCheck.disabled,true);assert.equal(elements.updateInstall.disabled,true);
 status={...status,state:'installing',message:'Building'};await runInNewContext('updatePoll()',ctx);assert.match(elements.updateStatus.textContent,/Building/);
 status={...status,state:'idle',message:'Done',installed:'2',available:false};await runInNewContext('updatePoll()',ctx);assert.match(elements.updateStatus.textContent,/Done/);assert.equal(elements.updateCheck.disabled,false);
 status={state:'idle',message:'Ready',installed:'1',latest:'2',available:true};await runInNewContext('updatePoll()',ctx);await elements.updateCheck.onclick();
 now=11000;await runInNewContext('updatePoll()',ctx);assert.equal(elements.updateCheck.disabled,false);assert.match(elements.updateStatus.textContent,/Ready/);
});
test('the Updates page lists the changelog entries between the installed and newest versions',async()=>{
 const start=app.indexOf('// Updates controller'),end=app.indexOf('// End updates controller');
 const elements=Object.fromEntries(['updateStatus','updateInstalled','updateLatest','updateCheck','updateInstall','radio','updateChanges','updateChangesTitle','updateChangesList','updateHelp','updatePrerelease','updatePrereleaseHelp'].map(id=>[id,{dataset:{page:'updates'},open:true,hidden:true,replaceChildren(...c){this.children=c;}}]));
 const node=tag=>({tag,textContent:'',children:[],append(...c){this.children.push(...c);}});
 let status={state:'ready',message:'Update available',installed:'1',installedCommit:'c1',latest:'2',available:true,changesFrom:'c1',changes:[{title:'2026-12-07',items:['Newest <b>thing</b>.','Another.']},{title:'2026-12-06',items:['Older.']}]};
 const ctx={$:id=>elements[id],document:{createElement:node},confirm:()=>true,setInterval:()=>0,fetch:async()=>({ok:true,json:async()=>status})};
 runInNewContext(app.slice(start,end),ctx);await runInNewContext('updatePoll()',ctx);
 const list=elements.updateChangesList.children;
 assert.equal(elements.updateChanges.hidden,false);assert.match(elements.updateChangesTitle.textContent,/since your version/);
 assert.deepEqual(list.map(n=>n.tag),['h4','ul','h4','ul']);assert.equal(list[0].textContent,'2026-12-07');
 assert.deepEqual(list[1].children.map(li=>li.textContent),['Newest <b>thing</b>.','Another.'],'entries are shown as text, never markup');
 status={...status,installed:'2',installedCommit:'c2',available:false,message:'Farscape was updated'};await runInNewContext('updatePoll()',ctx);
 assert.match(elements.updateChangesTitle.textContent,/update you installed/);
 status={state:'ready',message:'Farscape is up to date.',installed:'2',installedCommit:'c2',latest:'2',available:false};await runInNewContext('updatePoll()',ctx);
 assert.equal(elements.updateChanges.hidden,true);
});

test('the status shows the message alone, and checking is off where updates are unsupported',async()=>{
 const source=app.slice(app.indexOf('// Updates controller'),app.indexOf('// End updates controller'));
 const elements=Object.fromEntries(['updateStatus','updateInstalled','updateLatest','updateCheck','updateInstall','radio','updateChanges','updateChangesTitle','updateChangesList','updateHelp','updatePrerelease','updatePrereleaseHelp'].map(id=>[id,{dataset:{page:'updates'},open:true,replaceChildren(...c){this.children=c;}}]));
 let status={state:'ready',message:'Farscape is up to date.',installed:'v0.9.6',installedCommit:'a',latest:'v0.9.6',available:false};
 const ctx={$:id=>elements[id],confirm:()=>true,setInterval:()=>0,fetch:async url=>({ok:true,json:async()=>url==='/api/update'?status:{}})};
 runInNewContext(source,ctx);await runInNewContext('updatePoll()',ctx);
 assert.equal(elements.updateStatus.textContent,'Farscape is up to date.');assert.equal(elements.updateCheck.disabled,false);
 status={state:'unsupported',message:'This copy of Farscape wasn’t installed with its installer',installed:'source build',available:false};await runInNewContext('updatePoll()',ctx);
 assert.equal(elements.updateCheck.disabled,true);assert.equal(elements.updateLatest.textContent,'Not checked yet');
});

test('a copy installed from a git clone says its updates are built on the computer',async()=>{
 const source=app.slice(app.indexOf('// Updates controller'),app.indexOf('// End updates controller'));
 const elements=Object.fromEntries(['updateStatus','updateInstalled','updateLatest','updateCheck','updateInstall','radio','updateChanges','updateChangesTitle','updateChangesList','updateHelp','updatePrerelease','updatePrereleaseHelp'].map(id=>[id,{dataset:{page:'updates'},open:true,replaceChildren(...c){this.children=c;}}]));
 let from='git';
 const ctx={$:id=>elements[id],confirm:()=>true,setInterval:()=>0,fetch:async url=>({ok:true,json:async()=>url==='/api/update'?{state:'ready',message:'Update available',installed:'source build · aaaaaaa',latest:'main · bbbbbbb',available:true,from}:{}})};
 runInNewContext(source,ctx);
 await runInNewContext('updatePoll()',ctx);
 assert.match(elements.updateHelp.textContent,/installed from a git clone, so Farscape fetches each update, builds it on this computer/);
 assert.match(elements.updatePrereleaseHelp.textContent,/every change to EastMesh main/);
 assert.equal(elements.updateLatest.textContent,'main · bbbbbbb');
 // The click reads the status line before its own poll replaces it.
 let shown='';Object.defineProperty(elements.updateStatus,'textContent',{set(v){if(!shown)shown=v;},get(){return shown;},configurable:true});
 await elements.updateInstall.onclick();
 assert.equal(shown,'Starting the update…');
 from=undefined;delete elements.updateStatus.textContent;
 runInNewContext('updateStarting=null',ctx);await runInNewContext('updatePoll()',ctx);
 assert.match(elements.updateHelp.textContent,/downloaded ready-built/);
 assert.match(elements.updatePrereleaseHelp.textContent,/builds of EastMesh main, made now and then between releases, and releases marked as pre-releases/);
});
test('the Pre-releases switch shows the saved choice, saves a change and checks again',async()=>{
 const source=app.slice(app.indexOf('// Updates controller'),app.indexOf('// End updates controller'));
 const elements=Object.fromEntries(['updateStatus','updateInstalled','updateLatest','updateCheck','updateInstall','radio','updateChanges','updateChangesTitle','updateChangesList','updateHelp','updatePrerelease','updatePrereleaseHelp'].map(id=>[id,{dataset:{page:'updates'},open:true,replaceChildren(...c){this.children=c;}}]));
 let status={state:'ready',message:'Farscape is up to date.',installed:'v1.0',latest:'v1.0',available:false,prerelease:false,run:1};
 const posts=[];let refuse=null;
 const ctx={$:id=>elements[id],confirm:()=>true,setInterval:()=>0,Date,fetch:async(url,options)=>{
  if(url==='/api/update')return {ok:true,json:async()=>status};
  const body=JSON.parse(options.body);posts.push(body);
  if(body.op==='update-channel'){
   if(refuse)return {ok:false,status:409,json:async()=>({error:refuse})};
   status={...status,state:'idle',message:'Check for updates.',latest:null,prerelease:body.prerelease};
  }
  if(body.op==='check-update')status={...status,state:'checking',message:'Checking for updates…',busy:true,run:status.run+1};
  return {ok:true,json:async()=>({accepted:true})};
 }};
 runInNewContext(source,ctx);
 await runInNewContext('updatePoll()',ctx);
 assert.equal(elements.updatePrerelease.checked,false,'releases only by default');
 assert.equal(elements.updatePrerelease.disabled,false);
 elements.updatePrerelease.checked=true;await elements.updatePrerelease.onchange();
 assert.deepEqual(posts,[{op:'update-channel',prerelease:true},{op:'check-update'}],'saved, then checked again');
 assert.equal(elements.updatePrerelease.checked,true);
 assert.equal(elements.updatePrerelease.disabled,true,'not while checking');
 assert.equal(elements.updateStatus.textContent,'Checking for updates…');
 // A refused change puts the switch back and says why.
 status={...status,state:'ready',message:'Update available: main · bbbbbbb.',busy:false};
 runInNewContext('updateStarting=null',ctx);await runInNewContext('updatePoll()',ctx);
 posts.length=0;refuse='An update check or install is already running';
 elements.updatePrerelease.checked=false;await elements.updatePrerelease.onchange();
 assert.deepEqual(posts,[{op:'update-channel',prerelease:false}]);
 assert.equal(elements.updatePrerelease.checked,true);
 assert.equal(elements.updatePrerelease.disabled,false);
 assert.match(elements.updateStatus.textContent,/Couldn’t change this: An update check or install is already running/);
 // Where updates are unsupported there is nothing to choose.
 status={state:'unsupported',message:'Not installed',installed:'x',available:false,prerelease:false};
 await runInNewContext('updatePoll()',ctx);
 assert.equal(elements.updatePrerelease.disabled,true);
});
test('the Pre-releases switch is on the Updates page with its explanation',()=>{
 assert.match(html,/<input id="updatePrerelease" type="checkbox" disabled> Pre-releases<\/label><small id="updatePrereleaseHelp" class="setting-help">/);
});
