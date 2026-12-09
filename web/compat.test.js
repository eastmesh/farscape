const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(__dirname+'/compat.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');

test('compat.js loads before every other script',()=>{
  const scripts=[...html.matchAll(/<script src="([^"?]+)/g)].map(m=>m[1]);
  assert.equal(scripts[0],'compat.js');
  assert.doesNotMatch(html,/<script src="compat\.js"[^>]*(defer|async)/);
});

test('polyfills fill in findLast, findLastIndex, at and Object.hasOwn on an older engine',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(`delete Array.prototype.findLast;delete Array.prototype.findLastIndex;delete Array.prototype.at;
    delete String.prototype.at;delete Object.hasOwn;delete Object.getPrototypeOf(Int8Array.prototype).at;
    delete Object.getPrototypeOf(Int8Array.prototype).findLast;delete Object.getPrototypeOf(Int8Array.prototype).findLastIndex;`,ctx);
  vm.runInContext(src,ctx);
  const r=vm.runInContext(`({fl:[1,5,2,7].findLast(n=>n<6),fli:[1,5,2,7].findLastIndex(n=>n>4),miss:[1].findLast(n=>n>9),
    at:[1,2,3].at(-1),at0:[1,2,3].at(0),out:[1].at(5),sat:'abc'.at(-2),tat:new Uint8Array([4,9]).at(-1),
    tfl:new Uint8Array([4,9,1]).findLast(n=>n>3),own:Object.hasOwn({a:1},'a'),notOwn:Object.hasOwn({},'toString'),
    enumerable:Object.keys(Array.prototype).length})`,ctx);
  assert.deepEqual({...r},{fl:2,fli:3,miss:undefined,at:3,at0:1,out:undefined,sat:'b',tat:9,tfl:9,own:true,notOwn:false,enumerable:0});
});

test('native implementations are left untouched',()=>{
  const ctx=vm.createContext({});
  const before=vm.runInContext('Array.prototype.findLast',ctx);
  vm.runInContext(src,ctx);
  assert.equal(vm.runInContext('Array.prototype.findLast',ctx),before);
});

// ---- iOS 15 era fallbacks ----
const css=html.slice(html.indexOf('<style>'),html.indexOf('</style>'));
function pure(){const ctx=vm.createContext({});vm.runInContext(src,ctx);return ctx.FarscapeCompat;}

test('color-mix of plain colours is computed exactly, with premultiplied alpha',()=>{
  const c=pure();
  assert.equal(c.rewriteColorMix('a{color:color-mix(in srgb, #ff0000 50%, #0000ff)}'),'a{color:rgb(128,0,128)}');
  assert.equal(c.rewriteColorMix('color-mix(in srgb,#f00 25%,transparent)'),'rgba(255,0,0,0.25)');
  assert.equal(c.rewriteColorMix('color-mix(in srgb,#000 30%,rgba(255,255,255,.5) 20%)'),'rgba(64,64,64,0.4)');
});

test('color-mix with custom properties becomes a computed variable with the nearest colour as fallback',()=>{
  const c=pure(),registry=c.mixRegistry();
  const out=c.rewriteColorMix('x{background:color-mix(in srgb,var(--track) 18%,transparent);border-color:color-mix(in srgb,var(--track) 70%,var(--theme-border))}',registry);
  assert.equal(out,'x{background:var(--cm-0, transparent);border-color:var(--cm-1, var(--track))}');
  const values={'--track':'#336699','--theme-border':'hsl(0 0% 100%)'};
  const result=Object.fromEntries(registry.compute(registry.mixes,n=>values[n]||'',c.parseColor));
  assert.deepEqual({...result},{'--cm-0':'rgba(51,102,153,0.18)','--cm-1':'rgb(112,148,184)'});
  assert.deepEqual([...registry.dependents.get('--track').map(m=>m.name)],['--cm-0','--cm-1']);
});

test('nested color-mix is rewritten inside out and depends on the inner variables',()=>{
  const c=pure(),registry=c.mixRegistry();
  const out=c.rewriteColorMix('color-mix(in srgb,color-mix(in srgb,var(--a) 50%,#fff) 50%,transparent)',registry);
  assert.equal(out,'var(--cm-1, var(--cm-0, var(--a)))');
  const result=Object.fromEntries(registry.compute(registry.mixes,n=>({'--a':'#000'})[n]||'',c.parseColor));
  assert.equal(result['--cm-1'],'rgba(128,128,128,0.5)');
  assert.deepEqual([...registry.dependents.get('--a').map(m=>m.name)],['--cm-0','--cm-1']);
});

test('dvh, overflow:clip and :focus-visible are rewritten only where needed',()=>{
  const c=pure(),all={dvh:true,overflowClip:true,focusVisible:true};
  assert.equal(c.rewriteCss('a{height:calc(100dvh - 4px);max-height:30svh;min-height:50lvh}',all),'a{height:calc(calc(var(--compat-vh,1vh)*100) - 4px);max-height:calc(var(--compat-vh,1vh)*30);min-height:50vh}');
  assert.equal(c.rewriteCss('a{overflow:clip;overflow-x:clip;text-overflow:clip}',all),'a{overflow:hidden;overflow-x:hidden;text-overflow:clip}');
  assert.equal(c.rewriteCss('a:focus-visible,b:hover{outline:1px solid}',all),'a:focus,b:hover{outline:1px solid}');
  assert.equal(c.rewriteCss('a{height:100dvh;overflow:clip}',{}),'a{height:100dvh;overflow:clip}');
});

test('the whole page stylesheet is free of color-mix and dvh once rewritten',()=>{
  const c=pure(),out=c.rewriteCss(css,{colorMix:true,dvh:true,overflowClip:true,focusVisible:true},c.mixRegistry());
  assert.doesNotMatch(out,/color-mix\(|\ddvh|:focus-visible|[^-]overflow:clip/);
});

test('properties iOS 15 only knows prefixed carry a -webkit- twin in the same rule',()=>{
  for(const prop of ['backdrop-filter','user-select','mask','appearance']){
    for(const m of css.matchAll(new RegExp(`(?:^|[;{\\s])${prop}:`,'g'))){
      const rule=css.slice(css.lastIndexOf('{',m.index),css.indexOf('}',m.index));
      assert.ok(rule.includes(`-webkit-${prop}:`),`${prop} without -webkit- in ${rule.slice(0,80)}`);
    }
  }
});

test('clock face and invite bubble styles do not depend on :has()',()=>{
  const app=fs.readFileSync(__dirname+'/app.js','utf8');
  // :has() needs Safari 15.4; nothing in the page stylesheet may depend on it.
  assert.doesNotMatch(css,/:has\(/);
  assert.match(css,/#playheadClock#playheadClock\[data-clock-style="led"\]/);
  // The LED colon is one lens wide: it is marked with a class rather than found with :has().
  assert.match(css,/\[data-clock-style="led"\] \.clock-digit\.led-colon\{aspect-ratio:1\/7\}/);
  assert.match(app,/node\.classList\.toggle\('led-colon',ch===':'\)/);
  assert.match(app,/\$\('playheadClock'\)\.dataset\.clockStyle=playbackClockStyle/);
  assert.match(app,/bubble\.classList\.toggle\('has-invite',invite\)/);
});

function dialogHarness(){
  const listeners={},on=(store,type,fn,capture)=>{(store[type+(capture?'!':'')]??=[]).push(fn);};
  const fire=(store,type,ev,capture)=>(store[type+(capture?'!':'')]||[]).forEach(fn=>fn(ev));
  class Event{constructor(type,init={}){this.type=type;this.cancelable=!!init.cancelable;this.defaultPrevented=false;}preventDefault(){if(this.cancelable)this.defaultPrevented=true;}}
  let active=null;
  function el(tag){
    const attrs=new Map(),own={};
    const e={tagName:tag.toUpperCase(),style:{zIndex:''},isConnected:true,children:[],
      hasAttribute:k=>attrs.has(k),setAttribute:(k,v)=>attrs.set(k,String(v)),removeAttribute:k=>attrs.delete(k),getAttribute:k=>attrs.has(k)?attrs.get(k):null,
      addEventListener:(t,fn)=>on(own,t,fn),dispatchEvent(ev){fire(own,ev.type,ev);return !ev.defaultPrevented;},
      contains(x){return x===e||e.children.includes(x);},querySelector:()=>null,querySelectorAll:()=>[],getClientRects:()=>[1],
      focus(){active=e;},closest(){return null;}};
    return e;
  }
  const dialog=el('dialog'),button=el('button'),outside=el('button');dialog.children.push(button);
  dialog.querySelectorAll=()=>[button];
  const doc={documentElement:Object.assign(el('html'),{style:{}}),head:{firstChild:null,insertBefore(){}},body:{appendChild(){}},
    get activeElement(){return active;},createElement:el,querySelector:()=>null,
    querySelectorAll:s=>s==='dialog'?[dialog]:[],addEventListener:(t,fn,c)=>on(listeners,'doc:'+t,fn,c)};
  const win={document:doc,location:{search:''},CSS:{supports:()=>true},addEventListener:(t,fn,c)=>on(listeners,'win:'+t,fn,c),
    setTimeout:(fn)=>{queueMicrotask(fn);return 1;},Event,DOMException:class extends Error{},CSSStyleDeclaration:function(){}};
  win.CSSStyleDeclaration.prototype={setProperty(){},removeProperty(){}};
  const ctx=vm.createContext(win);vm.runInContext(src,ctx);
  const key=k=>{const ev=new Event('keydown',{cancelable:true});ev.key=k;fire(listeners,'win:keydown',ev,true);fire(listeners,'win:keydown',ev);return ev;};
  return {ctx,dialog,button,outside,key,listeners,fire,Event,get active(){return active;}};
}

test('dialog fallback: showModal, Escape cancels and closes, close event follows',async()=>{
  const h=dialogHarness();
  assert.equal(h.ctx.FarscapeCompat.needs.dialog,true);
  let closed=0,cancelled=0;h.dialog.addEventListener('close',()=>closed++);h.dialog.addEventListener('cancel',()=>cancelled++);
  h.outside.focus();h.dialog.showModal();
  assert.equal(h.dialog.open,true);assert.ok(h.dialog.hasAttribute('data-compat-modal'));assert.equal(h.active,h.button);
  h.key('Escape');
  assert.equal(cancelled,1);assert.equal(h.dialog.open,false);assert.equal(h.active,h.outside);
  await new Promise(r=>setTimeout(r,0));assert.equal(closed,1);
});

test('dialog fallback: a cancelled cancel event or a handled Escape keeps the dialog open',()=>{
  const h=dialogHarness();h.dialog.showModal();
  h.dialog.addEventListener('cancel',e=>e.preventDefault());h.key('Escape');assert.equal(h.dialog.open,true);
  const h2=dialogHarness();h2.dialog.showModal();
  const ev=new h2.Event('keydown',{cancelable:true});ev.key='Escape';h2.fire(h2.listeners,'win:keydown',ev,true);ev.preventDefault();h2.fire(h2.listeners,'win:keydown',ev);
  assert.equal(h2.dialog.open,true);
});

test('dialog fallback: form method="dialog" closes with the submitter value instead of navigating',()=>{
  const h=dialogHarness();h.dialog.showModal();
  const form={getAttribute:k=>k==='method'?'dialog':null,closest:()=>h.dialog};
  const ev=new h.Event('submit',{cancelable:true});ev.target=form;ev.submitter={value:'ok',getAttribute:()=>null};
  h.fire(h.listeners,'win:submit',ev);
  assert.equal(ev.defaultPrevented,true);assert.equal(h.dialog.open,false);assert.equal(h.dialog.returnValue,'ok');
});

test('?compat=legacy forces the fallbacks for testing and the page records what it fell back on',()=>{
  assert.match(src,/compat=legacy/);
  assert.match(src,/setAttribute\('data-compat'/);
});
