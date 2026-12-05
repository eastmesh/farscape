const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(__dirname+'/app.js','utf8');
const code=app.slice(app.indexOf('function playbackIndexAfterRebuild('),app.indexOf('function refreshPlaybackQueue('));
const ctx={messageKey:m=>`${m[0]}:${m[4]}`};vm.createContext(ctx);vm.runInContext(code,ctx);
const m=(id,time,n)=>[id,time,'s','t',n];

test('timed playback resumes after the playhead when tracks are hidden or shown',()=>{
 const queue=[m(0,10,0),m(2,12,0),m(0,20,1),m(2,22,1)];
 assert.equal(ctx.playbackIndexAfterRebuild(queue,{jump:false,playhead:15}),1);
 assert.equal(ctx.playbackIndexAfterRebuild(queue,{jump:false,playhead:20}),2,'a message at the playhead has already played');
 assert.equal(ctx.playbackIndexAfterRebuild(queue,{jump:false,playhead:5}),-1);
 assert.equal(ctx.playbackIndexAfterRebuild(queue,{jump:false,playhead:99}),3);
});

test('jump playback keeps the current message, or continues after it when its track is hidden',()=>{
 const queue=[m(0,10,0),m(2,12,0),m(0,20,1)];
 assert.equal(ctx.playbackIndexAfterRebuild(queue,{jump:true,current:m(2,12,0)}),1);
 assert.equal(ctx.playbackIndexAfterRebuild(queue,{jump:true,current:m(1,11,0)}),0,'hidden current message: next play is the one after it');
 assert.equal(ctx.playbackIndexAfterRebuild(queue,{jump:true,current:m(1,30,0)}),2);
});

test('hiding, showing all and collapsing groups rebuild the queue instead of pausing',()=>{
 assert.doesNotMatch(app,/invalidatePlaybackQueue/);
 assert.match(app,/hide\.onclick=e=>\{e\.stopPropagation\(\);hideTrack\(kind,i\);refreshPlaybackQueue\(\);\};/);
 assert.match(app,/function showAllTracks\(\) \{\n  showAllOverride=!showAllOverride;\n  timeline\(\);refreshPlaybackQueue\(\);/);
 assert.match(app,/persistTrackGroups\(\);timeline\(\);refreshPlaybackQueue\(\);/);
});
