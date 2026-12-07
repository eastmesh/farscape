// The page opens on the timeline the first time, and afterwards on whichever of Chat and Timeline was used last.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(__dirname+'/app.js','utf8');
const storage=(values=new Map())=>({values,getItem:k=>values.has(k)?values.get(k):null,setItem(k,v){values.set(k,String(v));}});
test('first load shows the timeline; a refresh returns to the view last used',()=>{
  const ctx={};vm.createContext(ctx);
  vm.runInContext(app.slice(app.indexOf("const VIEW_KEY="),app.indexOf('function view(next)')),ctx);
  const s=storage();
  assert.equal(ctx.savedView(s),'timeline','nothing saved yet');
  s.setItem('farscape.view.v1','chat');assert.equal(ctx.savedView(s),'chat');
  s.setItem('farscape.view.v1','timeline');assert.equal(ctx.savedView(s),'timeline');
  s.setItem('farscape.view.v1','nonsense');assert.equal(ctx.savedView(s),'timeline');
  assert.equal(ctx.savedView({getItem(){throw Error('storage blocked');}}),'timeline','private browsing that blocks storage');
});
test('every change of view is remembered, and startup opens the remembered one',()=>{
  const fn=app.slice(app.indexOf('function view(next)'),app.indexOf("$('chatTab').onclick"));
  assert.match(fn,/mode = next;\n[^\n]*\n  try\{localStorage\.setItem\(VIEW_KEY,mode\);\}catch\{\}/);
  assert.match(app,/\nview\(savedView\(localStorage\)\);\n/);
  assert.doesNotMatch(app,/\nview\('timeline'\);\n/);
});
