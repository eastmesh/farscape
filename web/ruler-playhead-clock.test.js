const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');

test('playhead clock moves to the ruler only when enabled and the toolbar is collapsed',()=>{
 const code=app.slice(app.indexOf('let rulerPlayheadClock=false;'),app.indexOf('let actionBubbleMessage='));
 const node=(id)=>({id,parentElement:null,nextElementSibling:null,lastElementChild:null,isConnected:true,offsetWidth:120,style:{setProperty(k,v){this[k]=v;}},
  append(c){c.parentElement=this;this.lastElementChild=c;},after(c){c.parentElement=this.parentElement;this.nextElementSibling=c;},remove(){this.isConnected=false;},
  getBoundingClientRect:()=>({left:0,top:0,right:id==='host'?200:1000}),querySelector:()=>null});
 const transport={},clock=node('playheadClock'),home=node('previousMessage'),host=node('host');home.parentElement=transport;home.after(clock);
 const classes=new Set(),values=new Map(),timeline=node('timeline'),board=node('board');
 board.clientWidth=1000;board.clientLeft=0;board.clientTop=0;const ruler={offsetHeight:44};board.querySelector=sel=>sel==='.row:first-child'?ruler:null;
 const ctx={localStorage:{getItem:k=>values.get(k)??null},$:id=>({playheadClock:clock,previousMessage:home,timeline,board})[id],element:(t,x,c)=>({...node(c),className:c}),window:{addEventListener(){}},
  document:{body:{classList:{contains:c=>classes.has(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c)}}}};
 vm.createContext(ctx);vm.runInContext(code+';this.set=v=>rulerPlayheadClock=v;',ctx);
 classes.add('toolbar-collapsed');ctx.syncRulerPlayheadClock(host);assert.equal(clock.parentElement,transport,'off by default');
 ctx.set(true);ctx.syncRulerPlayheadClock(host);assert.equal(clock.parentElement.className,'ruler-clock-slot');assert.equal(timeline.lastElementChild,clock.parentElement);assert.equal(clock.parentElement.style.left,'500px','centred over the visible board');assert.equal(clock.parentElement.style.top,'22px','vertically centred on the ruler');assert.ok(classes.has('ruler-playhead-clock'));
 classes.delete('toolbar-collapsed');home.nextElementSibling=null;ctx.syncRulerPlayheadClock(host);assert.equal(clock.parentElement,transport);assert.equal(home.nextElementSibling,clock);assert.ok(!classes.has('ruler-playhead-clock'));
 values.set('rulerPlayheadClock','on');const ctx2={...ctx};vm.createContext(ctx2);vm.runInContext(code,ctx2);assert.equal(vm.runInContext('rulerPlayheadClock',ctx2),true,'restores the saved choice');
});

test('ruler clock option is in Display settings and keeps clock styles on the ruler',()=>{
 assert.match(html,/data-settings-page="display"[\s\S]*?id="rulerPlayheadClock" type="checkbox"/);
 assert.match(html,/\.ruler-clock-slot\{position:absolute;left:50%[^}]*translate\(-50%,-50%\) scale\(var\(--ruler-clock-scale/);
 assert.match(html,/html :is\(#controls,\.ruler-clock-slot\) #playheadClock:has\(#playheadTimeDisplay\[data-clock-style="led"\]\)/);
 assert.match(app,/localStorage\.setItem\('rulerPlayheadClock'/);
 const sync=app.slice(app.indexOf('function syncCollapseControlPlacement('),app.indexOf('let rulerPlayheadClock=false;'));assert.match(sync,/syncRulerPlayheadClock\(host\)/);
});
