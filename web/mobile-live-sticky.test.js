import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
test('timeline rows contain the full scrolling grid so titles can stick',()=>{
 assert.match(html,/#board\s+\.row\s*\{[^}]*min-width:\s*100%[^}]*width:\s*max-content/);
});
test('sticky track headers remain above message bubbles',()=>{
 assert.match(html,/#board\s+\.row\[data-track-key\]\s+\.lane\s*\{[^}]*z-index:\s*0/);
 assert.match(html,/#board\s+\.row:first-child\s+\.lane\s*\{[^}]*z-index:\s*0/);
});
test('live tracking reveals its marker without scrolling away pinned titles',()=>{
 assert.match(app,/function revealLiveMarker\(/);
 assert.match(app,/if\s*\(liveTrack\)\s*revealLiveMarker\(board,ruler\)/);
 assert.doesNotMatch(app,/board\.scrollLeft\s*=\s*liveTrack\s*\?\s*board\.scrollWidth/);
 assert.doesNotMatch(app,/board\.scrollLeft\s*=\s*board\.scrollWidth/);
});
test('the live marker is moved into view only if obscured',()=>{
 let laneLeft=140;
 const board={clientLeft:0,clientWidth:372,scrollLeft:0,getBoundingClientRect:()=>({left:0})};
 const ruler={getBoundingClientRect:()=>({left:laneLeft,width:550}),previousElementSibling:{getBoundingClientRect:()=>({right:140})}};
 const code=app.slice(app.indexOf('function revealLiveMarker('),app.indexOf('function timeline(change)'));
 const context={liveMarkerFraction:.5,board,ruler};
 runInNewContext(code+'\nrevealLiveMarker(board,ruler);',context);
 assert.equal(board.scrollLeft,159);
 laneLeft=-19;runInNewContext('revealLiveMarker(board,ruler);',context);
 assert.equal(board.scrollLeft,159);
});
