const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(__dirname+'/app.js','utf8');
const code=app.slice(app.indexOf('function playbackQueueTrackIndex('),app.indexOf('function activeTrackJumpMessage('));
const load=extra=>{const ctx={...extra};vm.createContext(ctx);vm.runInContext(code+';this.q=playbackQueueTrackIndex;',ctx);return ctx;};
const m=(id,time,n)=>[id,time,'s','t',n];

test('during playback, previous and next skip messages from other tracks',()=>{
 const queue=[m(0,1,0),m(1,2,0),m(2,3,0),m(1,4,1),m(0,5,1)];
 const ctx=load({channel:()=>1,playbackQueue:queue,playbackIndex:0});
 assert.equal(ctx.q(1),1);ctx.playbackIndex=1;assert.equal(ctx.q(1),3);assert.equal(ctx.q(-1),-1);
 ctx.playbackIndex=4;assert.equal(ctx.q(-1),3);ctx.playbackIndex=3;assert.equal(ctx.q(1),-1,'no later message in the selected track');
});

test('outside playback, jumps stay in the selected track and start from the current position',()=>{
 const {activeTrackJumpTarget:jump}=load({});const list=[m(1,10,0),m(1,20,1),m(1,30,2)];
 assert.equal(jump(list,1,{selected:list[1],reference:20}),list[2]);
 assert.equal(jump(list,-1,{selected:list[0],reference:10}),null);
 assert.equal(jump(list,1,{selected:null,reference:15}),list[1],'a message in another track at 15s: next is this track’s next after it');
 assert.equal(jump(list,-1,{selected:null,reference:15}),list[0]);
 assert.equal(jump(list,1,{selected:null,reference:35}),null);
 assert.equal(jump(list,-1,{selected:null,reference:NaN}),list[2]);
 assert.equal(jump([],1,{selected:null,reference:0}),null);
});
