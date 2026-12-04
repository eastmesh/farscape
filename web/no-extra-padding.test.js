const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/app.js','utf8');
const html=fs.readFileSync(__dirname+'/index.html','utf8');

test('compact spacing defaults off, applies immediately and survives reload',()=>{
  assert.match(html,/<input id="noExtraPadding" type="checkbox">/);
  const start=source.indexOf('// No extra padding preference');
  const end=source.indexOf('// End no extra padding preference');
  assert.ok(start>=0&&end>start,'preference wiring exists');
  const storage={};
  function load(){
    const element={checked:false}, root={dataset:{}};
    const ctx={document:{documentElement:root},$(){return element},localStorage:{getItem:k=>storage[k]??null,setItem:(k,v)=>storage[k]=v}};
    vm.runInNewContext(source.slice(start,end),ctx);
    return {element,root};
  }
  let page=load();
  assert.equal(page.element.checked,false);
  assert.equal(page.root.dataset.noExtraPadding,'off');
  page.element.checked=true;page.element.onchange();
  assert.equal(page.root.dataset.noExtraPadding,'on');
  page=load();
  assert.equal(page.element.checked,true);
  assert.equal(page.root.dataset.noExtraPadding,'on');
  page.element.checked=false;page.element.onchange();
  assert.equal(load().root.dataset.noExtraPadding,'off');
});
