import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
test('pan crossing one track edge reconciles only that track',()=>{
 const begin=source.indexOf('function moveCachedTimelinePan()'),end=source.indexOf('\nfunction ',begin+1);
 const board={clientWidth:1000}, renders=[];
 const lane=()=>({clientWidth:1000,style:{setProperty(){}},querySelectorAll:()=>[]});
 const a={lane:lane(),width:1000,lower:0,upper:50,reconcile:()=>{renders.push('a');}};
 const b={lane:lane(),width:1000,lower:0,upper:200,reconcile:()=>{renders.push('b');}};
 const ctx={timelinePanLayout:{board,ruler:{},span:100,width:1000,viewportWidth:1000,lanes:[a,b]},$:()=>board,window:{innerWidth:1000},liveTrack:false,followLive:false,start:60,span:100,syncRulerTicks(){},updatePlaybackMarkers(){},updateZoomLevel(){},visibleMidpointFraction:()=>.5};
 runInNewContext(source.slice(begin,end),ctx);
 assert.equal(ctx.moveCachedTimelinePan(),true);
 assert.deepEqual(renders,['a']);
});
