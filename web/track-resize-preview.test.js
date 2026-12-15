const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(__dirname+'/app.js','utf8');
test('drag resize updates bubble heights and stacked positions during preview',()=>{
 const clips=[0,1].map(stack=>({dataset:{stack:String(stack)},style:{}}));
 const lane={style:{setProperty(){}},querySelectorAll(){return clips;}};
 const row={style:{setProperty(k,v){this[k]=v;}},classList:{toggle(k,v){this[k]=v;}},
   querySelector(selector){return selector==='.lane'||selector==='.track-group-bar'?lane:null;}};
 const code=src.slice(src.indexOf('function previewTrackResize('),src.indexOf("board.addEventListener('pointerdown'",src.indexOf('function previewTrackResize(')));
 const ctx={compactTrackColumn:false,lastTrackMobile:false,window:{},focusedTrackKey:null,trackHeightForLines:n=>n*32,messageStacking:'individual',timelineClipMaxHeight:(height,inset,count,gap,overlay)=>overlay?height:Math.min(height-2*inset,Math.max(32,Math.floor((height-2*inset-(count-1)*gap)/count))),$:()=>({})};
 vm.createContext(ctx);vm.runInContext(code,ctx);ctx.previewTrackResize({row},5);
 assert.equal(clips[0].style.height,'');assert.equal(clips[1].style.height,'');assert.equal(clips[0].style.top,'3px');assert.equal(clips[1].style.top,'80px');
 assert.equal(row.style.height,'');
 assert.equal(row.style.minHeight,'160px');
 assert.equal(row.classList['compact-track-row'],false);
 ctx.previewTrackResize({row},1);assert.equal(clips[0].style.height,'');assert.equal(clips[1].style.top,'0px');
 assert.equal(row.classList['compact-track-row'],true);
 ctx.previewTrackResize({row,kind:'group'},2);
 assert.equal(row.classList['compact-track-row'],false);
 assert.equal(lane.style.minHeight,'66px');
 assert.equal(lane.style.height,undefined,'the group background can stretch to the header height');
 assert.equal(row.style['--group-bar-height'],'66px');
 ctx.compactTrackColumn=true;
 ctx.previewTrackResize({row},2);
 assert.equal(row.style.height,'64px');
});
