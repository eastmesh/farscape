import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
test('toolbar begins with new chat and show all',()=>{
 const controls=html.match(/<div class="tools" id="controls">([\s\S]*?)<\/div><\/div><p id="timelineNotice"/)?.[1]||'';
 const navigation=controls.match(/<div class="control-group control-group--navigation"[^>]*>([\s\S]*?)<\/div>/)?.[1]||'';
 assert.match(navigation,/^<button[^>]*id="timelineNewChat"[\s\S]*?id="showAll"[\s\S]*?data-op="earlier"/);
 assert.doesNotMatch(controls,/data-op="day"/);
 assert.doesNotMatch(controls,/<label for="playbackSpeed">Speed<\/label>/);
 assert.match(controls,/<select id="playbackSpeed"[^>]*title="Playback speed/);
 assert.doesNotMatch(controls,/id="playheadTimeLabel"/);
});
test('system clock and horizontal modifier zoom are wired',()=>{
 assert.match(html,/id="radioButton"[^>]*aria-label="Settings"[^>]*><svg[\s\S]*?<\/svg><\/button><time id="systemClock"/);
 assert.match(app,/function updateSystemClock\(/);
 assert.match(app,/Math\.abs\(e\.deltaX\)\s*>\s*Math\.abs\(e\.deltaY\)/);
 assert.match(html,/Ctrl.*horizontal.*scroll/i);
 assert.match(app,/selectedAnchor=horizontal/);
 assert.doesNotMatch(app,/if\(liveTrack\)\{liveTrack=false;liveLastSecond=-1;\}\n    zoom\(/,'zooming keeps live tracking on');
 assert.doesNotMatch(app,/\brender\(\)/);
 assert.match(app,/playToggle'\)\.title=.*Space \/ K/);
 assert.match(app,/liveToggle'\)\.title=.*· T/);
 assert.match(app,/followToggle'\)\.title=.*· F/);
});
