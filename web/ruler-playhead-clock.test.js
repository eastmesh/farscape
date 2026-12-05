const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');

test('playhead clock moves to the ruler only when enabled and the toolbar is collapsed',()=>{
 const code=app.slice(app.indexOf('let rulerPlayheadClock=false;'),app.indexOf('let actionBubbleMessage='));
 const node=(id)=>({id,parentElement:null,nextElementSibling:null,lastElementChild:null,
  append(c){c.parentElement=this;this.lastElementChild=c;},after(c){c.parentElement=this.parentElement;this.nextElementSibling=c;}});
 const transport={},clock=node('playheadClock'),home=node('previousMessage'),host=node('host');home.parentElement=transport;home.after(clock);
 const classes=new Set(),values=new Map();
 const ctx={localStorage:{getItem:k=>values.get(k)??null},$:id=>({playheadClock:clock,previousMessage:home})[id],
  document:{body:{classList:{contains:c=>classes.has(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c)}}}};
 vm.createContext(ctx);vm.runInContext(code+';this.set=v=>rulerPlayheadClock=v;',ctx);
 classes.add('toolbar-collapsed');ctx.syncRulerPlayheadClock(host);assert.equal(clock.parentElement,transport,'off by default');
 ctx.set(true);ctx.syncRulerPlayheadClock(host);assert.equal(clock.parentElement,host);assert.ok(classes.has('ruler-playhead-clock'));
 classes.delete('toolbar-collapsed');home.nextElementSibling=null;ctx.syncRulerPlayheadClock(host);assert.equal(clock.parentElement,transport);assert.equal(home.nextElementSibling,clock);assert.ok(!classes.has('ruler-playhead-clock'));
 values.set('rulerPlayheadClock','on');const ctx2={...ctx};vm.createContext(ctx2);vm.runInContext(code,ctx2);assert.equal(vm.runInContext('rulerPlayheadClock',ctx2),true,'restores the saved choice');
});

test('ruler clock option is in Display settings and keeps clock styles on the ruler',()=>{
 assert.match(html,/data-settings-page="display"[\s\S]*?id="rulerPlayheadClock" type="checkbox"/);
 assert.match(html,/\.ruler-collapse-controls #playheadClock\{/);
 assert.match(html,/html :is\(#controls,\.ruler-collapse-controls\) #playheadClock:has\(#playheadTimeDisplay\[data-clock-style="led"\]\)/);
 assert.match(app,/localStorage\.setItem\('rulerPlayheadClock'/);
 const sync=app.slice(app.indexOf('function syncCollapseControlPlacement('),app.indexOf('let rulerPlayheadClock=false;'));assert.match(sync,/syncRulerPlayheadClock\(host\)/);
});
