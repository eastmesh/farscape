const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const js=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
function layout(){const ctx={Math};vm.createContext(ctx);vm.runInContext(js.slice(js.indexOf('function timelineClipMaxHeight('),js.indexOf('function selectTimelineMessage(')),ctx);return ctx;}
test('individual mode keeps every colliding message separate without increasing the chosen row height',()=>{const items=Array.from({length:12},(_,i)=>({message:[0,100,'Sender',`Message ${i}`,i],x:0,left:0,right:150}));const result=layout().layoutTimelineMessages(items,150,44,0,false);assert.equal(result.items.length,12);assert.ok(result.items.every(x=>x.messages.length===1));assert.equal(new Set(result.items.map(x=>x.stack)).size,12);assert.equal(result.rowHeight,44);});
test('dense tracks keep at least one readable line per message',()=>{const helpers=layout();assert.equal(helpers.timelineClipMaxHeight(32,0,12,0,true),32);assert.equal(helpers.timelineClipMaxHeight(64,3,12,0,false),32);assert.equal(helpers.timelineClipMaxHeight(160,3,2,0,false),77);});
test('grouped mode preserves existing compact grouping',()=>{const items=Array.from({length:4},(_,i)=>({message:[0,100,'S',`M${i}`,i],x:0,left:0,right:150}));const result=layout().layoutTimelineMessages(items,150,44,0,true);assert.equal(result.items.length,1);assert.equal(result.items[0].messages.length,4);assert.equal(result.rowHeight,44);});
test('individual rendering is the default while explicit grouped preference remains available',()=>{assert.match(js,/messageStacking='individual'/);assert.match(js,/localStorage\.getItem\('messageStacking'\)==='grouped'\?'grouped':'individual'/);});
test('display settings offer grouped and individual message modes',()=>{assert.match(html,/id="messageStacking"/);assert.match(html,/<option value="grouped">/);assert.match(html,/<option value="individual">/);});
test('rendered bubbles cap at the available slot height but size to their content',()=>{assert.ok(js.includes('clipHeight=timelineClipMaxHeight(rowHeight,clipInset,stackCount,stackGap,overlay)'));assert.ok(js.includes("b.style.height='';"));const h=layout().timelineClipMaxHeight;assert.equal(h(320,3,1,0,false),314);assert.equal(h(320,3,2,8, false),153);});
function scroll(times,width,start){
 // Bubbles 100px wide on a 1000px lane showing 1000 time units: one unit per pixel.
 const ctx=layout(),span=1000,bubbleSpan=100,messages=times.map((t,i)=>[0,t,'S',`M${i}`,i]);
 const visibleFrom=start-bubbleSpan,lead=ctx.timelineLeadInMessages(messages,visibleFrom,bubbleSpan);
 const shown=messages.filter(m=>m[1]>=visibleFrom&&m[1]<start+span);
 const placed=[...lead.map(message=>({message,leadIn:true})),...shown.map(message=>({message}))].map(item=>({...item,x:item.message[1]-start,left:item.message[1]-start,right:item.message[1]-start+width}));
 const result=ctx.layoutTimelineMessages(placed,width,400,0,false);
 return Object.fromEntries(result.items.map(item=>[item.message[3],item.stack]));
}
test('bubbles keep their stack when an earlier overlapping bubble scrolls off',()=>{
 // M0 and M1 overlap; M2 overlaps M1 but not M0, so first-fit puts it back in stack 0.
 const times=[0,50,120,170,240];
 const before=scroll(times,100,90);
 assert.deepEqual(before,{M0:0,M1:1,M2:0,M3:1,M4:0});
 const after=scroll(times,100,101);
 assert.ok(!('M0' in after),'M0 is off screen');
 for(const key of Object.keys(after))assert.equal(after[key],before[key],key);
});
test('lead-in stops at a gap a bubble wide and stays bounded',()=>{
 const ctx=layout(),m=t=>[0,t,'S','',t];
 assert.deepEqual(ctx.timelineLeadInMessages([m(0),m(200),m(250),m(320)],300,100).map(x=>x[1]),[200,250]);
 assert.deepEqual(ctx.timelineLeadInMessages([m(0),m(200)],1000,100).map(x=>x[1]),[]);
 assert.equal(ctx.timelineLeadInMessages(Array.from({length:2000},(_,i)=>m(i)),1999,100).length,500);
});
test('an emptied stack keeps its height so lower stacks do not move up',()=>{
 assert.match(js,/stackClips\[stack\]\?\.length\?height:\(remembered\[stack\]\|\|0\)/);
 assert.match(js,/Array\.from\(stackClips,clips=>/);
});
test('timeline bounds match full scans for ties, gaps, overlapping bubbles and playback edges',()=>{
 const ctx=layout();
 const messages=[0,10,10,11,20,20,50,100].map((t,id)=>[0,t,'S','M',id]);
 for(const start of [-30,0,10,12,15,15.5,20,30,60,105,200]){
  const span=10,bubbleSpan=5;
  const result=ctx.timelineWindow(messages,start,span,bubbleSpan);
  assert.deepEqual(result.messages,messages.filter(m=>m[1]>=start-bubbleSpan && m[1]<start+span));
  const crossings=messages.flatMap(m=>[m[1]-span,m[1]+bubbleSpan]);
  assert.equal(result.nextBoundary,Math.min(...crossings.filter(time=>time>=start)));
 }
 assert.equal(ctx.timelineWindow([],0,10,5).nextBoundary,Infinity);
});
