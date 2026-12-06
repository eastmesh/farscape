const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const html=fs.readFileSync(__dirname+'/index.html','utf8');const js=fs.readFileSync(__dirname+'/app.js','utf8');
test('individual track height reset control and fullscreen are available',()=>{assert.match(html,/id="singleLineTracks"[^>]*type="button"/);assert.equal((html.match(/id="trackHeightSlider"/g)||[]).length,1);assert.match(html,/id="fullscreenToggle"/);for(const id of ['heightOut','heightIn','heightReset'])assert.doesNotMatch(html,new RegExp(`id="${id}"`));assert.match(js,/requestFullscreen/);assert.match(js,/exitFullscreen/);});
test('single-line reset uses a compact accessible icon',()=>{assert.match(html,/<button id="singleLineTracks"[^>]*aria-label="Set every timeline track to a single line"[^>]*>\s*<svg[^>]*aria-hidden="true"/);assert.doesNotMatch(html,/#singleLineTracks\{width:76px/);});
test('single-line toolbar button restores all per-track heights',()=>{assert.match(js,/function resetAllTrackHeights\(/);assert.match(js,/trackHeightOverrides=resetTrackHeightOverrides\(\)/);assert.match(js,/localStorage\.setItem\(TRACK_HEIGHT_LINES_STORAGE,'1'\)/);});
test('fullscreen control moves into the preserved ruler host',()=>{assert.match(js,/host\.prepend\(\$\('fullscreenToggle'\)\)/);assert.equal((html.match(/id="fullscreenToggle"/g)||[]).length,1);});
test('header collapse slot follows the clock and uses a consistent touch target',()=>{const header=html.match(/<header id="pageHeader">([\s\S]*?)<\/header>/)[1];assert.ok(header.indexOf('id="systemClock"')<header.indexOf('id="headerCollapseSlot"'));assert.equal((html.match(/id="collapseHeader"/g)||[]).length,1);assert.match(html,/body>header #headerCollapseSlot\{grid-column:4;grid-row:2/);assert.match(html,/body>header #systemClock\{grid-column:3;grid-row:2/);assert.match(html,/#collapseHeader\{width:44px;height:44px;min-width:44px;min-height:44px/);});
test('toolbar hide slot is a fixed trailing aligned control',()=>{assert.match(html,/\.timeline-toolbar #toolbarCollapseSlot\{order:3;margin-left:auto;flex:0 0 auto;align-self:center/);});
test('hidden mobile track labels keep the ruler zoom control usable',()=>{assert.match(html,/hide-channel-names-mobile #board \.ruler-zoom\{[^}]*width:140px/);assert.match(html,/hide-channel-names-mobile #board \.ruler-collapse-controls\{left:148px/);});
test('return controls sit at left edge of ruler lane and stay vertically aligned',()=>{assert.match(html,/\.ruler-collapse-controls\{position:sticky;left:8px;display:flex/);});

test('a collapsed toolbar puts a live-edge button on the ruler that mirrors the toolbar one',()=>{
 const app=require('node:fs').readFileSync(__dirname+'/app.js','utf8');
 assert.match(app,/if\(document\.body\.classList\.contains\('toolbar-collapsed'\)\)host\.append\(rulerLiveToggleButton\(\)\);else rulerLiveToggle\?\.remove\(\);/);
 assert.match(app,/new MutationObserver\(mirror\)\.observe\(source,\{attributes:true,attributeFilter:\['aria-pressed','aria-label','title','disabled'\]\}\);/);
 assert.match(app,/button\.onclick=\(\)=>source\.click\(\);/);
 assert.match(html,/#liveToggle\[aria-pressed=true\],#rulerLiveToggle\[aria-pressed=true\]\{/);
});
