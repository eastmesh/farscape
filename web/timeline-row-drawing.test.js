import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8'),html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const code=app.slice(app.indexOf('const ROW_DRAW_MARGIN='),app.indexOf('function moveCachedTimelinePan()'));
const row=(id,top,height=100)=>({i:id,lane:{isConnected:true,parentElement:{getBoundingClientRect:()=>({top,bottom:top+height})}}});
function harness({observer=true,selected=null}={}) {
 const observers=[];
 class IntersectionObserver {constructor(callback){this.callback=callback;this.watching=new Set();observers.push(this);} observe(el){this.watching.add(el);} unobserve(el){this.watching.delete(el);} disconnect(){this.watching.clear();}}
 const ctx={selected,...(observer?{IntersectionObserver}:{})};
 runInNewContext(code+'\nthis.waiting=waitingTimelineRows;',ctx);
 return {ctx,observers};
}
const board={scrollTop:0,clientHeight:500,getBoundingClientRect:()=>({top:50})};
test('only rows on screen, or nearly, are drawn, with the selected one',()=>{
 const rows=[row(1,60),row(2,700),row(3,900),row(4,2000)];
 assert.deepEqual([...harness().ctx.timelineRowsInView(rows,board,0)],[true,true,false,false]);
 assert.deepEqual([...harness({selected:[4]}).ctx.timelineRowsInView(rows,board,0)],[true,true,false,true]);
 // The board is about to be scrolled back to 1500.
 assert.deepEqual([...harness().ctx.timelineRowsInView(rows,board,1500)],[false,false,false,true]);
});
test('a group bar is drawn when it holds the selected message',()=>{
 const bar={...row(null,5000),trackIds:[7,8]};
 assert.deepEqual([...harness({selected:[8]}).ctx.timelineRowsInView([bar],board,0)],[true]);
 assert.deepEqual([...harness({selected:[9]}).ctx.timelineRowsInView([bar],board,0)],[false]);
});
test('browsers without IntersectionObserver draw every row',()=>{
 assert.deepEqual([...harness({observer:false}).ctx.timelineRowsInView([row(1,0),row(2,9000)],board,0)],[true,true]);
});
test('a waiting row is drawn once, when scrolled to or when one of its messages is selected',()=>{
 const {ctx,observers}=harness(),drawn=[],a={isConnected:true},b={isConnected:true},gone={isConnected:false};
 const wait=(lane,name,ids)=>ctx.waiting.set(lane,{ids,draw(){drawn.push(name);return {measure:()=>name,position:heights=>drawn.push('placed '+heights)};}});
 wait(a,'a',[1]);wait(b,'b',[2,3]);wait(gone,'gone',[4]);
 ctx.awaitTimelineRows(board);assert.equal(observers[0].watching.size,3);
 observers[0].callback([{isIntersecting:true,target:a},{isIntersecting:false,target:b}]);
 assert.deepEqual(drawn,['a','placed a']);
 observers[0].callback([{isIntersecting:true,target:a}]);
 ctx.drawTimelineRowOf([3]);ctx.drawTimelineRowOf([3]);ctx.drawTimelineRowOf(null);ctx.drawTimelineRowOf([4]);
 assert.deepEqual(drawn,['a','placed a','b','placed b']);
 assert.equal(ctx.waiting.size,0);
});
test('bubbles do not glide when the time scale changes',()=>{
 // Zooming sets `span` before the redraw, so the span last drawn has to come from somewhere else.
 assert.match(app,/previousSpan=board\.drawnSpan\?\?span/);
 assert.match(app,/board\.drawnSpan=span;board\.classList\.toggle\('timeline-rescaled',previousSpan!==span\)/);
 assert.match(html,/#board\.timeline-rescaled \.clip\{transition:none\}/);
});
test('a track header is kept only when nothing it shows has changed',()=>{
 assert.match(app,/keepHeader=change==='pan' && !!keptHeader && keptHeader\.about===about/);
});
