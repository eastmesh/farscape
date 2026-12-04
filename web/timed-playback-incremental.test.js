import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const code=app.slice(app.indexOf('function moveTimedPlaybackTimeline('),app.indexOf('function tickTimedPlayback('));
test('timed movement reuses clips only within unchanged visibility bounds',()=>{
 const clip={style:{},messages:[[1,110]]};
 const lane={clientWidth:100,querySelectorAll:()=>[clip]};
 const board={clientWidth:200,isConnected:true};
 const ctx={timedPlaybackLayout:{board,span:60,start:100,nextBoundary:105,width:200,viewportWidth:900,lanes:[{lane,width:100}]},timelinePanLayout:{stale:true},$:()=>board,window:{innerWidth:900},liveTrack:false,followLive:false,span:60,start:102};
 runInNewContext(code,ctx);
 assert.equal(ctx.moveTimedPlaybackTimeline(),true);
 assert.equal(ctx.timelinePanLayout,null,'playback movement invalidates the previous manual-pan origin');
 assert.equal(clip.style.left,`${(110-102)/60*100}%`);
 ctx.start=105;assert.equal(ctx.moveTimedPlaybackTimeline(),false);
 ctx.start=99;assert.equal(ctx.moveTimedPlaybackTimeline(),false);
 ctx.start=102;lane.clientWidth=101;assert.equal(ctx.moveTimedPlaybackTimeline(),false);
});
