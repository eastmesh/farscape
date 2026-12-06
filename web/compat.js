"use strict";
// Small polyfills for older browsers (e.g. Chrome/Brave before 97, Safari before 15.4)
// still found on older Macs and tablets. Each one only fills a gap; modern browsers
// keep their native implementations. Loaded before every other script.
(function(){
  const define=(target,name,value)=>{
    if(target && typeof target[name]!=='function') Object.defineProperty(target,name,{value,writable:true,configurable:true,enumerable:false});
  };
  const toIndex=(len,n)=>{n=Math.trunc(Number(n))||0;return n<0?len+n:n;};
  const typed=typeof Int8Array!=='undefined'?Object.getPrototypeOf(Int8Array.prototype):null;
  function at(n){const len=this.length>>>0,i=toIndex(len,n);return i<0||i>=len?undefined:this[i];}
  function findLastIndex(fn,thisArg){for(let i=(this.length>>>0)-1;i>=0;i--) if(fn.call(thisArg,this[i],i,this)) return i;return -1;}
  function findLast(fn,thisArg){for(let i=(this.length>>>0)-1;i>=0;i--) if(fn.call(thisArg,this[i],i,this)) return this[i];return undefined;}
  for(const proto of [Array.prototype,typed && typed.prototype ? typed.prototype : typed]) {
    if(!proto) continue;
    define(proto,'at',at);
    define(proto,'findLast',findLast);
    define(proto,'findLastIndex',findLastIndex);
  }
  define(String.prototype,'at',function(n){const s=String(this),i=toIndex(s.length,n);return i<0||i>=s.length?undefined:s[i];});
  define(Object,'hasOwn',(obj,key)=>Object.prototype.hasOwnProperty.call(Object(obj),key));
})();

// Detection and fallbacks for browsers of the iOS 15 era (Safari 15.0-16.1). Each fallback only
// runs where the feature is missing, so features keep working there, if a little less polished:
// - <dialog> (Safari 15.4): showModal/close/open, the close and cancel events, Escape, form
//   method="dialog", a click-blocking backdrop and focus kept inside the top modal.
// - color-mix() (Safari 16.2): each mix becomes var(--cm-N, <nearest colour>) and the colour is
//   computed here, on the root for the theme's colours and on any element whose own colour
//   (such as --track) is set from script. Plain-colour mixes are computed once, in the CSS text.
// - dvh/svh units (Safari 15.4): a --compat-vh property tracks the visible viewport height.
// - overflow:clip (Safari 16) becomes overflow:hidden; :focus-visible (Safari 15.4) becomes :focus.
// Add ?compat=legacy to the page address to force every fallback on a modern browser for testing.
(function(root){
  const doc=root.document;
  const api=root.FarscapeCompat={};

  // ---- Colours and CSS text rewriting (pure, so they can be unit tested) ----
  function splitTop(s){
    const out=[];let depth=0,cur='';
    for(const ch of s){
      if(ch==='(')depth++;else if(ch===')')depth--;
      if(ch===','&&depth===0){out.push(cur.trim());cur='';}else cur+=ch;
    }
    out.push(cur.trim());return out;
  }
  const NAMED={transparent:[0,0,0,0],black:[0,0,0,1],white:[255,255,255,1]};
  function hslToRgb(h,s,l){
    h=((h%360)+360)%360;s/=100;l/=100;
    const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l);
    return [0,8,4].map(n=>255*(l-a*Math.max(-1,Math.min(k(n)-3,9-k(n),1))));
  }
  function parseColor(text){
    const s=String(text).trim().toLowerCase();
    if(Object.prototype.hasOwnProperty.call(NAMED,s))return NAMED[s].slice();
    let m=/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
    if(m){
      let h=m[1];if(h.length<5)h=h.replace(/./g,c=>c+c);
      return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16)).concat(h.length===8?parseInt(h.slice(6),16)/255:1);
    }
    m=/^(rgba?|hsla?)\(([^()]*)\)$/.exec(s);
    if(!m)return null;
    const parts=m[2].split(/[\s,/]+/).filter(Boolean);
    if(parts.length<3||parts.length>4)return null;
    const nums=parts.map(p=>parseFloat(p));
    if(nums.some(n=>!Number.isFinite(n)))return null;
    const alpha=parts.length===4?(parts[3].endsWith('%')?nums[3]/100:nums[3]):1;
    if(m[1][0]==='h')return hslToRgb(nums[0],nums[1],nums[2]).concat(alpha);
    return nums.slice(0,3).map((n,i)=>parts[i].endsWith('%')?n*2.55:n).concat(alpha);
  }
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
  function formatColor(c){
    const [r,g,b]=c.slice(0,3).map(n=>Math.round(clamp(n,0,255))),a=Math.round(clamp(c[3],0,1)*1000)/1000;
    return a===1?`rgb(${r},${g},${b})`:`rgba(${r},${g},${b},${a})`;
  }
  // Weights for color-mix(): percentages default to the remainder; under 100% total scales alpha.
  function mixWeights(a,b){
    let pa=a.pct,pb=b.pct;
    if(pa==null&&pb==null)pa=pb=50;else if(pa==null)pa=100-pb;else if(pb==null)pb=100-pa;
    const sum=pa+pb;if(!(sum>0))return null;
    return {wa:pa/sum,wb:pb/sum,alphaScale:sum<100?sum/100:1};
  }
  // Premultiplied-alpha mixing in sRGB, as CSS Color 5 specifies.
  function mixColors(ca,cb,w){
    const alpha=ca[3]*w.wa+cb[3]*w.wb;
    const rgb=[0,1,2].map(i=>alpha?(ca[i]*ca[3]*w.wa+cb[i]*cb[3]*w.wb)/alpha:0);
    return formatColor(rgb.concat(alpha*w.alphaScale));
  }
  function parseMix(args){
    const parts=splitTop(args);
    if(parts.length!==3||!/^in\s/i.test(parts[0]))return null;
    const [a,b]=parts.slice(1).map(p=>{
      let m=/^([\s\S]*?)\s+(-?[\d.]+)%$/.exec(p);if(m)return {color:m[1].trim(),pct:parseFloat(m[2])};
      m=/^(-?[\d.]+)%\s+([\s\S]*)$/.exec(p);if(m)return {color:m[2].trim(),pct:parseFloat(m[1])};
      return {color:p,pct:null};
    });
    const w=mixWeights(a,b);
    return w&&{a,b,w};
  }
  const VAR_RE=/^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)$/;
  // Resolve a colour expression (a literal, or var() with optional fallback) to [r,g,b,a].
  function resolveColor(expr,lookup,toRgb){
    const m=VAR_RE.exec(expr.trim());
    if(!m)return toRgb(expr);
    const value=lookup(m[1]);
    if(value)return resolveColor(value,lookup,toRgb);
    return m[2]!=null?resolveColor(m[2],lookup,toRgb):null;
  }
  // Rewrites every color-mix() in text. Mixes of plain colours are computed; others become
  // var(--cm-N, nearest) when a registry is given (so script can supply the exact colour), else
  // just the colour with the larger share.
  function rewriteColorMix(text,registry){
    let out='',i=0;
    for(;;){
      const j=text.indexOf('color-mix(',i);
      if(j<0)return out+text.slice(i);
      let depth=0,k=j+9;
      for(;k<text.length;k++){if(text[k]==='(')depth++;else if(text[k]===')'&&--depth===0)break;}
      if(k>=text.length)return out+text.slice(i);
      const inner=rewriteColorMix(text.slice(j+10,k),registry),mix=parseMix(inner);
      let replacement='color-mix('+inner+')';
      if(mix){
        const ca=parseColor(mix.a.color),cb=parseColor(mix.b.color);
        const nearest=mix.w.wa>=mix.w.wb?mix.a.color:mix.b.color;
        if(ca&&cb)replacement=mixColors(ca,cb,mix.w);
        else if(registry)replacement=`var(${registry.add(inner,mix)}, ${nearest})`;
        else replacement=nearest;
      }
      out+=text.slice(i,j)+replacement;
      i=k+1;
    }
  }
  // Remembers each distinct var()-based mix and which custom properties it depends on.
  function mixRegistry(){
    const byText=new Map(),mixes=[],dependents=new Map();
    return {mixes,dependents,
      add(text,mix){
        const key=text.replace(/\s+/g,' ');
        if(byText.has(key))return byText.get(key);
        const name=`--cm-${mixes.length}`,deps=new Set();
        for(const m of text.matchAll(/--[\w-]+/g)){
          deps.add(m[0]);
          const nested=mixes.find(x=>x.name===m[0]);if(nested)nested.deps.forEach(d=>deps.add(d));
        }
        mixes.push({name,mix,deps});byText.set(key,name);
        for(const d of deps){if(!dependents.has(d))dependents.set(d,[]);dependents.get(d).push(mixes[mixes.length-1]);}
        return name;
      },
      // Computes the given mixes in order (nested ones come first); returns [[name,value|null]].
      compute(list,lookup,toRgb){
        const local=new Map(),get=n=>local.has(n)?local.get(n):lookup(n);
        return list.map(({name,mix})=>{
          const ca=resolveColor(mix.a.color,get,toRgb),cb=resolveColor(mix.b.color,get,toRgb);
          const value=ca&&cb?mixColors(ca,cb,mix.w):null;
          local.set(name,value||'');return [name,value];
        });
      }};
  }
  function rewriteCss(text,needs,registry){
    let css=String(text);
    if(needs.colorMix&&css.includes('color-mix('))css=rewriteColorMix(css,registry);
    if(needs.dvh)css=css.replace(/(^|[^\w#.-])(-?\d*\.?\d+)[ds]vh\b/g,(m,pre,n)=>`${pre}calc(var(--compat-vh,1vh)*${n})`).replace(/(^|[^\w#.-])(-?\d*\.?\d+)lvh\b/g,'$1$2vh');
    if(needs.overflowClip)css=css.replace(/(^|[^-\w])(overflow(?:-[xy])?\s*:\s*)clip\b/g,'$1$2hidden');
    if(needs.focusVisible)css=css.replace(/:focus-visible\b/g,':focus');
    return css;
  }
  Object.assign(api,{parseColor,rewriteColorMix,rewriteCss,mixRegistry});
  if(!doc)return;

  // ---- Detection ----
  let forced=false;
  try{forced=/[?&]compat=legacy\b/.test(root.location.search);}catch(e){}
  const supports=(prop,value)=>{try{return !!(root.CSS&&root.CSS.supports&&root.CSS.supports(prop,value));}catch(e){return false;}};
  const selectorWorks=s=>{try{doc.querySelector(s);return true;}catch(e){return false;}};
  const needs=api.needs={
    dialog:forced||typeof doc.createElement('dialog').showModal!=='function',
    colorMix:forced||!supports('color','color-mix(in srgb, red 50%, blue)'),
    dvh:forced||!supports('height','1dvh'),
    overflowClip:forced||!supports('overflow','clip'),
    focusVisible:forced||!selectorWorks(':focus-visible'),
  };
  const missing=Object.keys(needs).filter(k=>needs[k]);
  if(missing.length)doc.documentElement.setAttribute('data-compat',missing.join(' '));

  // ---- Stylesheets ----
  const html=doc.documentElement,registry=needs.colorMix?mixRegistry():null;
  let canvas=null;
  // Any colour syntax the browser itself understands (names, hsl(), ...), via a 2D canvas.
  function toRgb(value){
    const parsed=parseColor(value);if(parsed||!value)return parsed;
    try{
      canvas=canvas||doc.createElement('canvas').getContext('2d');
      canvas.fillStyle='#000';canvas.fillStyle=value;const a=canvas.fillStyle;
      canvas.fillStyle='#fff';canvas.fillStyle=value;
      return a===canvas.fillStyle?parseColor(a):null;
    }catch(e){return null;}
  }
  const setProp=CSSStyleDeclaration.prototype.setProperty,removeProp=CSSStyleDeclaration.prototype.removeProperty;
  function applyMixes(style,results){
    for(const [name,value] of results){if(value)setProp.call(style,name,value);else removeProp.call(style,name);}
  }
  const mixDeps=name=>registry&&typeof name==='string'&&name.startsWith('--')&&!name.startsWith('--cm-')?registry.dependents.get(name):null;
  // Recomputes, on one element's own style, the mixes that depend on the given custom properties,
  // against its own values and the root's for the rest. A mix none of whose inputs is set on the
  // element itself is removed instead, so it inherits the one computed where those inputs are set.
  function refreshElementMixes(style,names){
    const wanted=new Set();
    for(const n of names){const deps=mixDeps(n);if(deps)deps.forEach(m=>wanted.add(m));}
    if(!wanted.size)return;
    const list=registry.mixes.filter(m=>wanted.has(m)),own=n=>style.getPropertyValue(n).trim();
    const results=registry.compute(list,n=>own(n)||rootValues.get(n)||'',toRgb);
    applyMixes(style,results.map(([name,value],i)=>[name,[...list[i].deps].some(d=>!d.startsWith('--cm-')&&own(d))?value:null]));
  }
  // Theme colours live on the root: recompute every mix there when the theme changes, then the
  // mixes on every element that sets its own colours, since those also read the theme's values.
  // rootValues snapshots the root's values of every property a mix uses, so per-element updates
  // never force a style recalculation.
  let rootTimer=0,rootValues=new Map();
  function refreshRootMixes(){
    if(rootTimer)clearTimeout(rootTimer);
    rootTimer=0;if(!registry||!registry.mixes.length)return;
    const computed=root.getComputedStyle(html);
    rootValues=new Map([...registry.dependents.keys()].map(n=>[n,computed.getPropertyValue(n).trim()]));
    const results=registry.compute(registry.mixes,n=>rootValues.get(n)||'',toRgb);
    applyMixes(html.style,results);
    for(const [name,value] of results)rootValues.set(name,value||'');
    const inputs=[...registry.dependents.keys()].filter(n=>!n.startsWith('--cm-'));
    for(const el of doc.querySelectorAll('[style*="--"]')){
      if(el===html||!el.style)continue;
      const names=inputs.filter(n=>el.style.getPropertyValue(n));
      if(names.length)refreshElementMixes(el.style,names);
    }
  }
  const scheduleRootMixes=()=>{if(!rootTimer)rootTimer=setTimeout(refreshRootMixes,0);};
  api.refreshColorMixes=refreshRootMixes;
  if(missing.some(k=>k!=='dialog')){
    for(const style of doc.querySelectorAll('style')){
      const css=rewriteCss(style.textContent,needs,registry);
      if(css!==style.textContent)style.textContent=css;
    }
    // Same-origin linked sheets (custom themes) are fetched, rewritten and inlined in place.
    for(const link of doc.querySelectorAll('link[rel~="stylesheet"][href]')){
      let url;try{url=new URL(link.getAttribute('href'),root.location.href);}catch(e){continue;}
      if(url.origin!==root.location.origin||typeof root.fetch!=='function')continue;
      root.fetch(url.href,{cache:'no-store'}).then(r=>r.ok?r.text():null).then(text=>{
        if(text==null)return;const css=rewriteCss(text,needs,registry);if(css===text)return;
        const style=doc.createElement('style');style.textContent=css;
        link.parentNode.insertBefore(style,link.nextSibling);link.disabled=true;scheduleRootMixes();
      }).catch(()=>{});
    }
  }
  if(registry&&registry.mixes.length){
    refreshRootMixes();
    const themeObserver=new MutationObserver(scheduleRootMixes);
    themeObserver.observe(html,{attributes:true,attributeFilter:['data-theme','data-color-scheme','class']});
    root.addEventListener('load',scheduleRootMixes);
    // Colours the page sets from script (a track's --track, a sender's --bubble-color, ...) get
    // their mixes computed on the same element, against the root's values for everything else.
    // A theme change not yet applied to rootValues is applied first, so they use the new theme.
    const updateElement=(style,name)=>{
      if(style===html.style){scheduleRootMixes();return;}
      if(themeObserver.takeRecords().length||rootTimer)refreshRootMixes();
      refreshElementMixes(style,[name]);
    };
    CSSStyleDeclaration.prototype.setProperty=function(name,value,priority){
      const result=setProp.apply(this,arguments);
      if(mixDeps(name))updateElement(this,name);
      return result;
    };
    CSSStyleDeclaration.prototype.removeProperty=function(name){
      const result=removeProp.apply(this,arguments);
      if(mixDeps(name))updateElement(this,name);
      return result;
    };
  }
  if(needs.dvh){
    const setVh=()=>setProp.call(html.style,'--compat-vh',`${root.innerHeight/100}px`);
    setVh();root.addEventListener('resize',setVh);root.addEventListener('orientationchange',()=>setTimeout(setVh,250));
    if(root.visualViewport)root.visualViewport.addEventListener('resize',setVh);
  }

  // ---- <dialog> ----
  if(needs.dialog){
    const base=doc.createElement('style');
    // :where() keeps these at zero specificity so the page's own dialog styles win, as UA styles would.
    base.textContent=':where(dialog){display:block;position:absolute;left:0;right:0;width:-webkit-fit-content;width:fit-content;height:-webkit-fit-content;height:fit-content;margin:auto;border:solid;padding:1em;background:#fff;color:#000}'
      +':where(dialog:not([open])){display:none}'
      +':where(dialog[data-compat-modal]){position:fixed;top:0;bottom:0;max-width:calc(100% - 6px - 2em);max-height:calc(100% - 6px - 2em);overflow:auto}'
      +'.compat-dialog-backdrop{position:fixed;top:0;right:0;bottom:0;left:0;background:transparent}';
    doc.head.insertBefore(base,doc.head.firstChild);
    const stack=[],TOP_Z=2147483000;
    let backdrop=null,lastSubmitter=null;
    const focusable='button:not([disabled]),[href],input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
    function focusInside(dialog){
      const target=dialog.querySelector('[autofocus]')||[...dialog.querySelectorAll(focusable)].find(el=>el.getClientRects().length);
      try{(target||dialog).focus();}catch(e){}
    }
    function layer(){
      stack.forEach((d,i)=>{d.style.zIndex=String(TOP_Z+2*i+1);});
      if(!stack.length){if(backdrop)backdrop.hidden=true;return;}
      if(!backdrop){backdrop=doc.createElement('div');backdrop.className='compat-dialog-backdrop';
        // Clicks on the backdrop reach the dialog, as they do natively.
        backdrop.addEventListener('click',e=>{const top=stack[stack.length-1];if(top)top.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,clientX:e.clientX,clientY:e.clientY}));});
        doc.body.appendChild(backdrop);}
      backdrop.hidden=false;backdrop.style.zIndex=String(TOP_Z+2*stack.length-2);
    }
    function upgrade(dialog){
      if(dialog.__compatDialog)return;dialog.__compatDialog=true;
      let returnValue='',restoreFocus=null;
      Object.defineProperty(dialog,'open',{configurable:true,get(){return this.hasAttribute('open');},set(v){if(v)this.setAttribute('open','');else this.removeAttribute('open');}});
      Object.defineProperty(dialog,'returnValue',{configurable:true,get(){return returnValue;},set(v){returnValue=String(v);}});
      dialog.show=function(){if(this.open)return;this.setAttribute('open','');focusInside(this);};
      dialog.showModal=function(){
        if(this.open){if(stack.includes(this))return;throw new DOMException('The dialog is already open.','InvalidStateError');}
        if(!this.isConnected)throw new DOMException('The dialog is not connected.','InvalidStateError');
        restoreFocus=doc.activeElement;
        this.setAttribute('open','');this.setAttribute('data-compat-modal','');stack.push(this);layer();focusInside(this);
      };
      dialog.close=function(value){
        if(!this.open)return;
        if(value!==undefined)returnValue=String(value);
        this.removeAttribute('open');this.removeAttribute('data-compat-modal');
        const i=stack.indexOf(this);if(i>=0){stack.splice(i,1);this.style.zIndex='';layer();}
        const back=restoreFocus;restoreFocus=null;
        if(back&&back.isConnected&&typeof back.focus==='function'&&(!stack.length||stack[stack.length-1].contains(back)))try{back.focus();}catch(e){}
        setTimeout(()=>this.dispatchEvent(new Event('close')),0);
      };
    }
    api.upgradeDialog=upgrade;
    const upgradeAll=()=>doc.querySelectorAll('dialog').forEach(upgrade);
    upgradeAll();doc.addEventListener('DOMContentLoaded',upgradeAll);
    // Escape cancels the top modal unless a page handler dealt with the key first.
    let escapeTarget=null;
    root.addEventListener('keydown',e=>{escapeTarget=e.key==='Escape'?stack[stack.length-1]||null:null;},true);
    root.addEventListener('keydown',e=>{
      const top=stack[stack.length-1];
      if(e.key!=='Escape'||!top||top!==escapeTarget||e.defaultPrevented)return;
      e.preventDefault();
      const cancel=new Event('cancel',{cancelable:true});
      if(top.dispatchEvent(cancel))top.close();
    });
    // Keep focus inside the top modal, as the rest of the page would be inert.
    doc.addEventListener('focusin',e=>{const top=stack[stack.length-1];if(top&&!top.contains(e.target))focusInside(top);});
    // form method="dialog" closes its dialog instead of navigating.
    // Only submit buttons count: a type="button" clicked earlier must not lend its value to a later
    // Enter-key submission.
    doc.addEventListener('click',e=>{const b=e.target&&e.target.closest&&e.target.closest('button,input[type=submit],input[type=image]');if(b&&b.form&&(b.type==='submit'||b.type==='image'))lastSubmitter=b;},true);
    root.addEventListener('submit',e=>{
      const form=e.target,submitter=e.submitter||(lastSubmitter&&lastSubmitter.form===form?lastSubmitter:null);lastSubmitter=null;
      const method=((submitter&&submitter.getAttribute('formmethod'))||form.getAttribute('method')||'').toLowerCase();
      if(method!=='dialog')return;
      const prevented=e.defaultPrevented;e.preventDefault();
      if(prevented)return;
      const dialog=form.closest('dialog');
      if(dialog&&dialog.open)dialog.close(submitter&&submitter.value!=null?submitter.value:undefined);
    });
  }
})(typeof globalThis!=='undefined'?globalThis:this);
