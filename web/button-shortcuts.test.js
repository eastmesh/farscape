const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/index.html','utf8'),server=fs.readFileSync(__dirname+'/../src/web.rs','utf8'),source=fs.readFileSync(__dirname+'/button-shortcuts.js','utf8');
const ctx={module:{exports:{}}};vm.createContext(ctx);vm.runInContext(source,ctx);const api=ctx.module.exports;
test('settings use direct toolbar hotkeys without numbered picker',()=>{assert.doesNotMatch(html,/id="buttonShortcutsDialog"|buttonShortcutQuery/);assert.match(html,/id="shortcutTarget"/);assert.match(server,/"\/button-shortcuts\.js"/);});
test('default timeline keys and alternatives can all be changed or cleared',()=>{const {defaults,effectiveBinding,validateShortcut}=api;assert.equal(defaults['id:playToggle'],'K');assert.equal(defaults['alternate:playToggle'],'Space');assert.equal(defaults['context:previous'],'J');assert.equal(defaults['id:previousMessage'],'ArrowLeft');assert.equal(effectiveBinding({'id:playToggle':'P'},'id:playToggle'),'P');assert.equal(effectiveBinding({'id:playToggle':''},'id:playToggle'),'');assert.equal(validateShortcut({'context:previous':''},'id:playToggle','J'),'');assert.match(validateShortcut({},'id:playToggle','J'),/already assigned/i);assert.equal(validateShortcut({},'id:playToggle','Alt+Shift+K'),'');});
test('key capture supports letters, modifiers, arrows and space',()=>{const {shortcutFromKey}=api;assert.equal(shortcutFromKey({code:'KeyQ',key:'q'}),'Q');assert.equal(shortcutFromKey({altKey:true,shiftKey:true,code:'KeyQ',key:'Q'}),'Alt+Shift+Q');assert.equal(shortcutFromKey({code:'ArrowLeft',key:'ArrowLeft'}),'ArrowLeft');assert.equal(shortcutFromKey({code:'Space',key:' '}),'Space');});
test('reader, track reorder and floating composer shortcuts are configurable in their own contexts',()=>{const {defaults,validateShortcut}=api;assert.equal(defaults['reader:previous'],'ArrowLeft');assert.equal(defaults['reader:close'],'Escape');assert.equal(defaults['track:up'],'Alt+ArrowUp');assert.equal(defaults['compose:send'],'Enter');assert.equal(defaults['compose:close'],'Escape');assert.equal(defaults['reply:send'],'Enter');assert.equal(validateShortcut({},'reader:previous','ArrowLeft'),'');assert.match(validateShortcut({},'reader:next','ArrowLeft'),/already assigned/i);});
test('composer shortcuts cannot send or close from normal typing',()=>{assert.match(api.validateShortcut({},'compose:send','Q'),/modifier|Ctrl|Alt|Meta/i);assert.match(api.validateShortcut({},'compose:close','Space'),/modifier|Ctrl|Alt|Meta/i);assert.equal(api.validateShortcut({},'compose:send','Ctrl+Enter'),'');assert.equal(api.validateShortcut({},'compose:close','Escape'),'');});
test('previous semantic button shortcuts keep their identity without a positional fallback',()=>{assert.equal(api.legacyButtonKey({id:'connect',dataset:{}}),'id:connect');assert.equal(api.legacyButtonKey({id:'',dataset:{shortcutAction:'channel-slot-2-remove'}}),'action:channel-slot-2-remove');assert.equal(api.legacyButtonKey({id:'',dataset:{},closest:()=>null}),null);});
test('buttonless composer send actions always keep a usable shortcut',()=>{assert.equal(api.requiresBinding('compose:send'),true);assert.equal(api.requiresBinding('reply:send'),true);assert.equal(api.requiresBinding('compose:close'),false);});
test('direct shortcuts never activate while editing',()=>{assert.equal(api.shortcutMayActivate({target:{closest:()=>({})}}),false);assert.equal(api.shortcutMayActivate({target:{closest:()=>null}}),true);});
test('tooltip shows configured direct shortcut and no numeric picker',()=>{assert.equal(api.shortcutHint('Play','P'),'Play\nShortcut: P');assert.equal(api.shortcutHint('Play',''),'Play');assert.doesNotMatch(api.shortcutHint('Play','P'),/Alt\+Shift\+K|Enter/);});

test('ruler mutations do not schedule a tooltip refresh',()=>{
  const start=source.indexOf('  const tooltipMutationSelector='),end=source.indexOf("  document.addEventListener('pointerover'",start);
  assert.ok(start>=0 && end>start);
  let callback,scheduled=0;
  const element={nodeType:1,observe(){},matches(){return false},querySelector(){return null}};
  const sandbox={MutationObserver:class{constructor(fn){callback=fn}observe(){}},toolbarButtons:()=>[],document:{getElementById:()=>element},setTimeout:()=>{scheduled++;return 1},refreshTooltips:()=>{}};
  vm.runInNewContext(source.slice(start,end),sandbox);
  callback([{type:'childList',addedNodes:[element],removedNodes:[]}]);
  assert.equal(scheduled,0);
});

test('observer refreshes for control additions, removals, descendants and title changes, coalescing bursts',()=>{
  const start=source.indexOf('  const tooltipMutationSelector='),end=source.indexOf("  document.addEventListener('pointerover'",start);
  let callback,scheduled=0,refreshes=0,pending;
  const host={};
  const sandbox={MutationObserver:class{constructor(fn){callback=fn}observe(){}},toolbarButtons:()=>[],document:{getElementById:()=>host},setTimeout:fn=>{scheduled++;pending=fn;return scheduled},refreshTooltips:()=>refreshes++};
  vm.runInNewContext(source.slice(start,end),sandbox);
  const direct={nodeType:1,matches:()=>true,querySelector:()=>null};
  const wrapped={nodeType:1,matches:()=>false,querySelector:()=>direct};
  for(const record of [{type:'childList',addedNodes:[direct],removedNodes:[]},{type:'childList',addedNodes:[],removedNodes:[wrapped]},{type:'attributes'}]) callback([record]);
  assert.equal(scheduled,1);pending();assert.equal(refreshes,1);
  callback([{type:'childList',addedNodes:[wrapped],removedNodes:[direct]}]);
  assert.equal(scheduled,2);pending();assert.equal(refreshes,2);
});
