const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(__dirname+'/app.js','utf8');
test('drag resize updates bubble heights and stacked positions during preview',()=>{
 const clips=[0,1].map(stack=>({dataset:{stack:String(stack)},style:{}}));
 const lane={style:{setProperty(){}},querySelectorAll(){return clips;}};
 const row={style:{},querySelector(selector){return selector==='.lane'?lane:null;}};
 const code=src.slice(src.indexOf('function previewTrackResize('),src.indexOf("board.addEventListener('pointerdown'",src.indexOf('function previewTrackResize(')));
 const ctx={lastTrackMobile:false,window:{},focusedTrackKey:null,trackHeightForLines:n=>n*32,messageStacking:'individual',timelineClipMaxHeight:(height,inset,count,gap,overlay)=>overlay?height:Math.min(height-2*inset,Math.max(32,Math.floor((height-2*inset-(count-1)*gap)/count))),$:()=>({})};
 vm.createContext(ctx);vm.runInContext(code,ctx);ctx.previewTrackResize({row},5);
 assert.equal(clips[0].style.height,'77px');assert.equal(clips[1].style.height,'77px');assert.equal(clips[0].style.top,'3px');assert.equal(clips[1].style.top,'80px');
 ctx.previewTrackResize({row},1);assert.equal(clips[0].style.height,'32px');assert.equal(clips[1].style.top,'0px');
});
