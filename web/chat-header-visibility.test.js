const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/app.js','utf8');

test('chat always shows the header and restores timeline collapse state',()=>{
  const classes=new Set(['header-collapsed']);
  const classList={contains:k=>classes.has(k),toggle(k,force){const on=force===undefined?!classes.has(k):force;on?classes.add(k):classes.delete(k);return on}};
  const elements={};
  function $(id){return elements[id]||(elements[id]={hidden:false,open:false,parentElement:null,setAttribute(){},before(){},prepend(){},append(){},click(){this.onclick()}})}
  const context={$,document:{body:{classList}},mode:'timeline',focusModeRestore:null,toggleFocusMode(){},showBottomComposer:true,closeMessageZoom(){},moveComposerTo(){},chat(){},syncChatComposerLift(){},syncComposer(){},timeline(){},syncCollapseControlPlacement(){}};
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('let timelineHeaderCollapsed=false;'),source.indexOf("$('collapseToolbar').onclick=")),context);
  context.view('chat');
  assert.equal(classes.has('header-collapsed'),false,'chat header must be visible');
  $('collapseHeader').click();
  assert.equal(classes.has('header-collapsed'),false,'chat cannot hide header');
  context.view('timeline');
  assert.equal(classes.has('header-collapsed'),true,'timeline collapse preference restored');
});

test('focus mode survives chat and exits to the original timeline chrome',()=>{
  for(const initial of [[],['header-collapsed'],['toolbar-collapsed'],['header-collapsed','toolbar-collapsed']]) {
    const classes=new Set(initial);
    const classList={contains:k=>classes.has(k),toggle(k,force){const on=force===undefined?!classes.has(k):force;on?classes.add(k):classes.delete(k);return on}};
    const elements={};
    function $(id){return elements[id]||(elements[id]={hidden:false,open:false,textContent:'focus',setAttribute(k,v){this[k]=v},before(){},prepend(){},append(){},click(){return this.onclick()}})}
    const context={$,document:{body:{classList},documentElement:{},addEventListener(){}},mode:'timeline',showBottomComposer:true,closeMessageZoom(){},moveComposerTo(){},chat(){},syncChatComposerLift(){},syncComposer(){},timeline(){},syncCollapseControlPlacement(){}};
    vm.createContext(context);
    vm.runInContext(source.slice(source.indexOf('let timelineHeaderCollapsed=false;'),source.indexOf("$('chatPickerOpen').onclick")),context);
    vm.runInContext(source.slice(source.indexOf("const fullscreenButton=$('fullscreenToggle');"),source.indexOf("const board = $('board');")),context);
    context.toggleFocusMode();
    assert.equal($('fullscreenToggle')['aria-pressed'],'true');
    context.view('chat');
    assert.equal(classes.has('header-collapsed'),false,'chat header visible');
    context.view('timeline');
    assert.equal(classes.has('header-collapsed'),true,'focus header restored');
    assert.equal(classes.has('toolbar-collapsed'),true,'focus toolbar restored');
    assert.equal($('fullscreenToggle')['aria-pressed'],'true','focus remains active');
    $('fullscreenToggle').click();
    assert.equal(classes.has('header-collapsed'),initial.includes('header-collapsed'),'exit restores original header');
    assert.equal(classes.has('toolbar-collapsed'),initial.includes('toolbar-collapsed'),'exit restores original toolbar');
    assert.equal($('fullscreenToggle')['aria-pressed'],'false');
  }
});
