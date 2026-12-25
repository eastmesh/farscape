import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
test('playhead clock falls back to the visible viewport midpoint',()=>{
 assert.match(app,/function visibleTimeMidpoint\(/);
 assert.match(app,/Number\.isFinite\(playheadTime\)\s*\?\s*playheadTime\s*:\s*visibleTimeMidpoint\(midpoint\)/);
 assert.match(app,/playheadClockText\(displayTime\)/);
 assert.match(app,/board.*addEventListener\('scroll'/);
});
test('midpoint follows the exposed lane, without setting a cue or playhead',()=>{
 const lane={clientWidth:550,getBoundingClientRect:()=>({left:140,right:690,width:550}),previousElementSibling:{getBoundingClientRect:()=>({right:140})}};
 const board={clientWidth:372,clientLeft:0,getBoundingClientRect:()=>({left:0}),querySelector:()=>lane};
 const display={textContent:'',dataset:{}},clock={title:'',dataset:{},setAttribute(){}};
 const context={start:100,span:600,liveTrack:false,playheadTime:null,cueTime:null,clockLayout:'seconds',playbackClockStyle:'classic',renderStyledPlayhead:(output,text)=>{output.textContent=text;},playheadClockText:t=>String(t),document:{querySelector:()=>({classList:{toggle(){}}})},$:id=>({board,playheadTimeDisplay:display,playheadClock:clock})[id]};
 const functions=app.slice(app.indexOf('function visibleTimeMidpoint('),app.indexOf('function updatePlaybackMarkers(midpoint)'));
 runInNewContext(functions+'\nupdateTimeReadout(999);',context);
 assert.equal(Number(display.textContent),100+600*((140+372)/2-140)/550);
 assert.equal(context.playheadTime,null);assert.equal(context.cueTime,null);
 context.playheadTime=123;runInNewContext('updateTimeReadout(999);',context);assert.equal(display.textContent,'123');
 context.liveTrack=true;runInNewContext('updateTimeReadout(999);',context);assert.equal(display.textContent,'999');
});
