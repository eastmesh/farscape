const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/index.html','utf8'),js=fs.readFileSync(__dirname+'/app.js','utf8');
test('floating composer derives its look from the destination timeline message bubble',()=>{
 assert.match(js,/function styleTimelineComposer\(/);
 assert.match(js,/getComputedStyle\(sample\)/);
 assert.match(js,/styleTimelineComposer\(activeChannel,bubble\)/);
 assert.match(html,/timeline-compose-bubble textarea\{[^}]*background:transparent/);
});
test('a growing composer remains visible near the bottom of the screen',()=>{
 const code=js.slice(js.indexOf('function keepTimelineComposerVisible('),js.indexOf('function openTimelineComposer('));const ctx={Math,Number};vm.createContext(ctx);vm.runInContext(code,ctx);
 const bubble={style:{top:'700px'},offsetHeight:180};ctx.keepTimelineComposerVisible(bubble,800);assert.equal(bubble.style.top,'612px');
});
test('sample uses the intended track and copies its computed appearance',()=>{
 const code=js.slice(js.indexOf('function styleTimelineComposer('),js.indexOf('function openTimelineComposer('));let appended=false,removed=false;const copied={};
 const sample={style:{setProperty(k,v){this[k]=v}},remove(){removed=true}};const lane={append(e){assert.equal(e,sample);appended=true}};
 const rows=[{dataset:{trackKey:'channel:4'},querySelector(){throw Error('wrong track')}},{dataset:{trackKey:'channel:7'},querySelector(){return lane}}];
 const ctx={document:{createElement:()=>sample},trackKind:()=> 'channel',trackKey:(kind,id)=>`${kind}:${id}`,$:id=>id==='board'?{querySelectorAll:()=>rows}:{value:'Alice'},data:[],live:true,contactPreferenceIds:new Map(),setSenderBubbleColor:(style)=>style.setProperty('--bubble-color','hsl(60 65% 50%)'),getComputedStyle:el=>({getPropertyValue:p=>`computed-${p}`})};vm.createContext(ctx);vm.runInContext(code,ctx);
 ctx.styleTimelineComposer(7,{style:{setProperty:(k,v)=>copied[k]=v}});assert.equal(sample.style['--bubble-color'],'hsl(60 65% 50%)');assert.equal(copied.background,'computed-background');assert.equal(copied['border-left'],'computed-border-left');assert.equal(copied['border-radius'],'computed-border-radius');assert.equal(copied.width,'computed-width');assert.ok(appended&&removed);
});
