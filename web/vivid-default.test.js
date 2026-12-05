const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const js=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
test('new browser defaults to Leaf and Field Notes Dark while saved themes remain',()=>{const code=js.slice(js.indexOf('const appearanceThemes='),js.indexOf('let themeStyle='));const ctx={};vm.createContext(ctx);vm.runInContext(code+';this.read=storedAppearance',ctx);assert.deepEqual(JSON.parse(JSON.stringify(ctx.read(null,null,null))),{theme:'leaf',scheme:'field-dark'});assert.deepEqual(JSON.parse(JSON.stringify(ctx.read('logic','amber-light',null))),{theme:'logic',scheme:'amber-light'});assert.deepEqual(JSON.parse(JSON.stringify(ctx.read(null,null,'original-light'))),{theme:'original',scheme:'standard-light'});});
test('vivid timeline tracks and message surfaces do not mix in theme colours',()=>{const css=html.slice(html.indexOf('/* Vivid mode uses'),html.indexOf('</style>',html.indexOf('/* Vivid mode uses')));assert.match(css,/\.lane\{/);assert.match(css,/\.track-header\{/);assert.doesNotMatch(css,/var\(--theme-|var\(--scene-/);});
test('vivid timeline preserves the exact selected track and bubble colours',()=>{const css=html.slice(html.indexOf('/* Vivid mode uses'),html.indexOf('</style>',html.indexOf('/* Vivid mode uses')));assert.match(css,/\.lane\{background-color:var\(--track\)/);assert.match(css,/\.name\{background:color-mix\(in srgb,var\(--track\) 86%,var\(--track-shade,#000\)\)/);assert.match(css,/\.clip:not\(\.dm-failed\)\{background:var\(--bubble-color,var\(--track\)\)/);});
test('vivid labels contrast against bright yellow and dark blue',()=>{const code=js.slice(js.indexOf('function readableInk('),js.indexOf('function trackKey('));const ctx={};vm.createContext(ctx);vm.runInContext(code+';this.trackInk=trackInk;this.hueInk=hueInk',ctx);assert.equal(ctx.trackInk('#ffff00'),'#111');assert.equal(ctx.trackInk('#000080'),'#fff');assert.equal(ctx.hueInk(60),'#111');assert.equal(ctx.hueInk(240),'#fff');});
test('vivid timeline setting is independent and persists',()=>{assert.match(html,/id="vividTimeline"/);assert.match(js,/localStorage\.setItem\('vividTimeline'/);assert.match(html,/data-vivid-timeline="on"/);});

test('vivid track labels are shaded away from their ink, so the label never loses contrast',()=>{
 const code=js.slice(js.indexOf('function readableInk('),js.indexOf('function trackKey('));const ctx={};vm.createContext(ctx);vm.runInContext(code+';this.trackInk=trackInk;this.trackShade=trackShade',ctx);
 const rgb=h=>{if(h.length===4)h='#'+[...h.slice(1)].map(c=>c+c).join('');return [1,3,5].map(i=>parseInt(h.slice(i,i+2),16));};
 const lum=c=>c.map(v=>{v/=255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[0.2126,0.7152,0.0722][i],0);
 const ratio=(a,b)=>{const[x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+0.05)/(y+0.05);};
 for(let g=0;g<256;g+=5)for(const color of [`#${g.toString(16).padStart(2,'0').repeat(3)}`,'#3c9b3c','#d9534f','#4a90d9','#ff4081','#808080','#777777']){
  const ink=rgb(ctx.trackInk(color)),shade=rgb(ctx.trackShade(color)),base=rgb(color);
  const label=base.map((v,i)=>v*0.86+shade[i]*0.14);
  assert.ok(ratio(ink,label)>=ratio(ink,base)-1e-9,`${color} label keeps contrast`);
  assert.ok(ratio(ink,label)>=4.5,`${color} label text reaches 4.5:1 (got ${ratio(ink,label).toFixed(2)})`);
 }
 assert.match(js,/setProperty\('--track-shade',trackShade\(color\)\)/);
});
