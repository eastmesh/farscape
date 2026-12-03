import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
test('toolbar height control resets every track to one line',()=>{
 assert.match(html,/id="singleLineTracks"[^>]*aria-label="Set every timeline track to a single line"/);
 assert.match(html,/class="track-height-icon"/);assert.equal((html.match(/id="trackHeightSlider"/g)||[]).length,1);
});
