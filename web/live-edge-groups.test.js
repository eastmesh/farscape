const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
test('the live edge is drawn over group bars as well as track lanes',()=>{
  assert.match(html,/#board\.live-tracking \.lane::after,#board\.live-tracking \.track-group-bar::after\{content:"";[^}]*right:var\(--live-marker-right,var\(--live-edge-gap\)\)/);
});
test('live frames position the marker and bubbles on group bars too',()=>{
  const frame=source.slice(source.indexOf('function updateLiveFrame()'),source.indexOf('function updateLiveFrame()')+1400);
  assert.match(frame,/board\.querySelectorAll\('\.lane,\.track-group-bar'\)/);
});
