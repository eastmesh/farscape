import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const code=app.slice(app.indexOf('let lastLiveFrameAt='),app.indexOf('function moveComposerTo('));
test('idle empty lanes avoid redundant marker writes but drag and resize update immediately',()=>{
 let writes=0;const values={};
 const lane={clientWidth:500,style:{getPropertyValue:k=>values[k]||'',setProperty(k,v){writes++;values[k]=v}},querySelectorAll:()=>[]};
 const board={querySelector:()=>null,querySelectorAll:()=>[lane]};
 const ctx={liveTrack:true,mode:'timeline',liveFrame:0,start:0,span:600,liveMarkerFraction:.5,liveLastSecond:-1,clockLayout:'seconds',Date:{now:()=>100000},$:()=>board,requestAnimationFrame:()=>1,cancelAnimationFrame(){},updateTimeReadout(){}};
 runInNewContext(code,ctx);ctx.updateLiveFrame();ctx.updateLiveFrame();assert.equal(writes,1);
 ctx.liveMarkerFraction=.7;ctx.updateLiveFrame();assert.equal(writes,2);
 lane.clientWidth=400;ctx.updateLiveFrame();assert.equal(writes,3);
});
