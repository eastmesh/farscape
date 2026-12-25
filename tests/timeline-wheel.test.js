const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function harness(){
 const source=fs.readFileSync('web/app.js','utf8');
 const section=source.slice(source.indexOf('let wheelPanFrame='),source.indexOf('let drag,reorderDrag,trackResize;'));
 const handlers={},frames=new Map(),renders=[];let id=0,heights=[],zooms=[];
 const row={dataset:{trackKey:'channel:1'}};
 const lane={clientWidth:100,closest:()=>row,getBoundingClientRect:()=>({left:0,width:100})};
 const board={addEventListener:(name,fn)=>handlers[name]=fn};
 const ctx={board,mode:'timeline',start:1000,span:100,followLive:false,liveTrack:false,liveLastSecond:0,selected:null,channel:()=>1,Math,Number,
   timeline:()=>renders.push(ctx.start),syncTrackingControls(){},setTrackHeight:(...a)=>heights.push(a),getTrackHeightLines:()=>2,zoom:(...a)=>zooms.push(a),
   requestAnimationFrame:fn=>{frames.set(++id,fn);return id},cancelAnimationFrame:n=>frames.delete(n)};
 vm.createContext(ctx);vm.runInContext(section,ctx);
 function wheel(props={}){const e={deltaX:0,deltaY:0,clientX:50,altKey:false,ctrlKey:false,metaKey:false,shiftKey:false,target:{closest:()=>lane},preventDefault(){this.prevented=true},...props};handlers.wheel(e);return e;}
 return {ctx,frames,renders,heights,zooms,wheel,frame(){const work=[...frames.values()];frames.clear();work.forEach(fn=>fn())}};
}
test('wheel pans sum precisely while coalescing redraws',()=>{const h=harness();assert.equal(h.wheel({deltaX:10}).prevented,true);h.wheel({shiftKey:true,deltaY:15});assert.equal(h.ctx.start,1025);assert.equal(h.frames.size,1);assert.deepEqual(h.renders,[]);h.frame();assert.deepEqual(h.renders,[1025]);});

test('a later position change makes a pending redraw obsolete',()=>{const h=harness();h.wheel({deltaX:10});h.ctx.start=1200;h.frame();assert.deepEqual(h.renders,[]);});
test('a later scale change makes a pending redraw obsolete',()=>{const h=harness();h.wheel({deltaX:10});h.ctx.span=200;h.frame();assert.deepEqual(h.renders,[]);});
test('vertical wheel remains native and modifiers retain their behavior',()=>{const h=harness();assert.equal(h.wheel({deltaY:20}).prevented,undefined);assert.equal(h.frames.size,0);assert.equal(h.wheel({altKey:true,deltaY:-1}).prevented,true);assert.deepEqual(h.heights,[["channel",1,3]]);assert.equal(h.wheel({ctrlKey:true,deltaY:1}).prevented,true);assert.equal(h.zooms.length,1);});
test('zooming redraws once per frame, and not once another view is open',()=>{const h=harness();h.wheel({ctrlKey:true,deltaY:1});h.wheel({ctrlKey:true,deltaY:1});assert.equal(h.zooms.length,2);assert.deepEqual(h.renders,[]);assert.equal(h.frames.size,1);h.frame();assert.equal(h.renders.length,1);h.wheel({ctrlKey:true,deltaY:1});h.ctx.mode='chat';h.frame();assert.equal(h.renders.length,1);});
test('panning ends live following immediately',()=>{const h=harness();h.ctx.liveTrack=true;h.ctx.followLive=true;h.wheel({deltaX:10});assert.equal(h.ctx.liveTrack,false);assert.equal(h.ctx.followLive,false);assert.equal(h.ctx.start,1010);});
