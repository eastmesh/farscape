import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const code=app.slice(app.indexOf('let lastLiveFrameAt='),app.indexOf('function moveComposerTo('));

test('live animation bounds layout work at high refresh rates while direct updates remain immediate',()=>{
 let callback, nextId=0, measurements=0, wall=100000;
 const clip={classList:{toggle(){}},messages:[[1,99,'a','hello']],hidden:false,dataset:{visibleCount:'1'},style:{},renderedMessage:null,title:'',get offsetWidth(){measurements++;return 100;}};
 const lane={clientWidth:500,style:{setProperty(){}},querySelectorAll:()=>[clip]};
 const board={querySelector:()=>null,querySelectorAll:()=>[lane]};
 const ctx={trackKind:()=> 'channel',contactPreferenceIds:new Map(),setSenderBubbleColor(){},liveTrack:true,mode:'timeline',liveFrame:0,start:0,span:600,liveMarkerFraction:.5,liveLastSecond:-1,clockLayout:'seconds',Date:{now:()=>wall},$:()=>board,requestAnimationFrame:fn=>(callback=fn,++nextId),cancelAnimationFrame(){},renderTimelineClipContent(c,m){c.renderedMessage=m},updateTimeReadout(){}};
 runInNewContext(code,ctx);
 ctx.scheduleLiveFrame();
 for(let i=0;i<=120;i++){wall=100000+i*1000/120;const frame=callback;frame(i*1000/120);}
 assert.ok(measurements<=31,`expected at most 31 measured frames, got ${measurements}`);
 assert.ok(measurements>=29,`expected smooth updates, got ${measurements}`);
 const before=measurements;ctx.liveMarkerFraction=.7;ctx.updateLiveFrame();
 assert.equal(measurements,before+1,'dragging updates immediately');
 assert.equal(clip.style.left,`${(99-(wall/1000-600*.7))/600*500}px`);
});
