const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
const app=fs.readFileSync(__dirname+'/app.js','utf8');

test('toolbar has a vertical height slider with no adjacent value text',()=>{
  const group=html.match(/<div class="control-group control-group--track-height"[^>]*>[\s\S]*?<\/div>/);
  assert.ok(group,'track height control group exists');
  assert.match(group[0],/<input id="trackHeightSlider" type="range" min="1" max="15" step="1"[^>]*aria-label="Track height in lines"/);
  assert.match(html,/#trackHeightSlider\s*\{[^}]*padding:\s*0/);
  assert.doesNotMatch(group[0],/<output id="trackHeightLevel"/);
  assert.match(group[0],/class="track-height-icon"[^>]*>\s*<svg[^>]*aria-hidden="true"/);
  assert.doesNotMatch(group[0],/class="track-height-icon"[^>]*>[\s\S]*?<span class="sr-only">/);
  assert.equal((html.match(/id="trackHeightSlider"/g)||[]).length,1,'exactly one slider');
  assert.ok(html.indexOf('id="trackHeightSlider"')<html.indexOf('id="singleLineTracks"'),'slider precedes the reset icon');
});

test('dragging the track height slider sets every track height and persists it',()=>{
  assert.match(app,/function setGlobalTrackHeight\(lines\)\{/);
  assert.match(app,/\$\('trackHeightSlider'\)\.oninput=\(\)=>setGlobalTrackHeight\(Number\(\$\('trackHeightSlider'\)\.value\)\)/);
  const body=app.slice(app.indexOf('function setGlobalTrackHeight'),app.indexOf('function setGlobalTrackHeight')+400);
  assert.match(body,/trackHeightLines=normalizeTrackHeight\(lines\)/);
  assert.match(body,/trackHeightOverrides=resetTrackHeightOverrides\(\)/);
  assert.match(body,/localStorage\.setItem\(TRACK_HEIGHT_LINES_STORAGE,String\(trackHeightLines\)\)/);
});

test('slider shows and stays in step with the current global height',()=>{
  assert.match(app,/function syncTrackHeightSlider\(\)\{[\s\S]*?slider\.value=String\(trackHeightLines\)/);
  assert.match(app,/updateSingleLineButton\(\);/);
});
