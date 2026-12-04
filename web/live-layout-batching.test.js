import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const code=app.slice(app.indexOf('let lastLiveFrameAt='),app.indexOf('function moveComposerTo('));
test('live frame measures clip geometry before ruler writes',()=>{
 let wrote=false, readAfterWrite=false;
 const clip={classList:{toggle(){}},messages:[[0,99,'a','x']],hidden:false,dataset:{visibleCount:'1'},style:{},renderedMessage:null,title:'',get offsetWidth(){if(wrote)readAfterWrite=true;return 100}};
 const lane={clientWidth:500,style:{setProperty(){}},querySelectorAll:()=>[clip]};
 const ruler={};const board={querySelector:()=>ruler,querySelectorAll:()=>[lane]};
 const ctx={trackKind:()=> 'channel',contactPreferenceIds:new Map(),setSenderBubbleColor(){},liveTrack:true,mode:'timeline',liveFrame:0,start:0,span:600,liveMarkerFraction:.5,liveLastSecond:-1,clockLayout:'seconds',Date:{now:()=>100000},$:()=>board,requestAnimationFrame:()=>1,cancelAnimationFrame(){},syncRulerTicks(){wrote=true},renderTimelineClipContent(c,m){c.renderedMessage=m},updateTimeReadout(){}};
 runInNewContext(code,ctx);ctx.updateLiveFrame();assert.equal(readAfterWrite,false);
});
