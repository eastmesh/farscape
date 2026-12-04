const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('web/index.html','utf8');
const js=fs.readFileSync('web/app.js','utf8');
test('Display offers persistent playback clock styles while retaining precision',()=>{
  assert.match(html, /id="playbackClockStyle"/);
  for(const style of ['classic','seven-segment','led','flip','terminal','minimal']) assert.match(html,new RegExp(`value="${style}"`));
  assert.match(js,/meshcore\.timeline\.clock-style\.v1/);
  assert.match(js,/playbackClockStyle'\)\.onchange/);
  assert.match(js,/clockLayout='seconds'/);
  assert.match(js,/playhead-milliseconds/);
});
