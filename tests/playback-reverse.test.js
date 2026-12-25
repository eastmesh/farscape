const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('web/app.js','utf8'),html=fs.readFileSync('web/index.html','utf8');
const fn=name=>source.match(new RegExp(`function ${name}\\([^]*?\\n\\}`))[0];
function harness(speed,{cue=100,playhead=cue,data}={}){
 const notices=[];
 const ctx={isOutgoingMessage:m=>!!m[7],soundSettings:{musicReplay:false},Math,Number,Infinity,playbackSpeed:speed,cueTime:cue,playheadTime:playhead,playbackQueue:[],playbackIndex:-1,playbackRunning:true,start:0,span:60,selected:null,
  data:data||[[1,40],[1,80],[1,100],[1,120],[1,160]],visibleTrackKeys:()=>({has:()=>true}),trackKey:()=>'k',trackKind:()=>'channel',
  timeline(){},read(){},updatePlaybackMarkers(){},moveTimedPlaybackTimeline:()=>true,pausePlayback(){ctx.playbackRunning=false},
  $:()=>({hidden:true,set textContent(t){notices.push(t)}})};
 vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf('const PLAYBACK_SPEEDS='),source.indexOf('function showPlaybackMessage'))+fn('tickTimedPlayback')+';this.PLAYBACK_SPEEDS=PLAYBACK_SPEEDS;',ctx);
 return {ctx,notices,tick(time){ctx.playbackClockTime=ctx.playheadTime;ctx.playbackClockAt=0;ctx.tickTimedPlayback(time*1000/Math.abs(Number(ctx.playbackSpeed)));}};
}
test('speed box runs from full reverse to 128x with Jump last',()=>{
 const values=[...html.match(/<select id="playbackSpeed"[^]*?<\/select>/)[0].matchAll(/value="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(values,['-128','-64','-32','-16','-8','-4','-2','-1','1','2','4','8','16','32','64','128','jump']);
 assert.match(html,/<option value="1" selected>1×<\/option>/,'the box starts on 1×, matching the default speed');assert.match(source,/let playbackSpeed='1',/);
 assert.doesNotMatch(html,/× reverse/,'negative speeds need no “reverse” label');
 assert.deepEqual([...harness('1').ctx.PLAYBACK_SPEEDS],values,'J / L step through the same order as the box');
});
test('reverse playback walks back from the cue through earlier messages and stops at the first',()=>{
 const h=harness('-2');
 h.ctx.playbackQueue=h.ctx.playbackMessagesFromCue();h.ctx.playbackIndex=h.ctx.playbackQueue.length-1;
 assert.deepEqual(h.ctx.playbackQueue.map(m=>m[1]),[40,80,100]);
 h.tick(0);assert.equal(h.ctx.selected[1],100,'a message at the cue plays first');
 h.tick(10);assert.equal(h.ctx.playheadTime,90);assert.equal(h.ctx.selected[1],100);
 h.tick(15);assert.equal(h.ctx.selected[1],80);assert.ok(h.ctx.playbackRunning);
 h.tick(100);assert.equal(h.ctx.playheadTime,40);assert.equal(h.ctx.selected[1],40);
 assert.equal(h.ctx.playbackRunning,false);assert.deepEqual(h.notices,['Playback reached the first visible message.']);
});
test('switching direction mid-playback rebuilds the queue around the playhead',()=>{
 const h=harness('4',{playhead:130});
 h.ctx.playbackQueue=h.ctx.playbackMessagesFromCue();h.ctx.playbackIndex=h.ctx.playbackIndexAtPlayhead(h.ctx.playbackQueue,1,130);
 assert.deepEqual(h.ctx.playbackQueue.map(m=>m[1]),[100,120,160]);
 h.ctx.playbackSpeed='-4';h.ctx.syncPlaybackDirection();
 assert.deepEqual(h.ctx.playbackQueue.map(m=>m[1]),[40,80,100,120]);
 h.tick(12);assert.equal(h.ctx.selected[1],120);
 h.ctx.playbackSpeed='8';h.ctx.syncPlaybackDirection();
 assert.deepEqual(h.ctx.playbackQueue.map(m=>m[1]),[100,120,160]);
 h.tick(45);assert.equal(h.ctx.selected[1],160);assert.deepEqual(h.notices,['Playback reached the last visible message.']);
});
