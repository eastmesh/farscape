const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/app.js','utf8');
test('dragging the timeline in live mode moves the now point with the time',()=>{
  const live=source.slice(source.indexOf('  if(liveTrack) {\n    drag.liveFraction'),source.indexOf('  if(followLive)setFollow(false);'));
  assert.match(live,/liveMarkerFraction=Math\.max\(\.05,Math\.min\(1,drag\.liveFraction\+delta\/drag\.width\)\);/);
  assert.match(live,/updateLiveFrame\(\);\n    return;/);
});
test('a live-mode drag redraws when it ends so newly visible bubbles appear',()=>{
  assert.match(source,/if\(liveTrack && drag\.moved\) timeline\(\);/);
});
