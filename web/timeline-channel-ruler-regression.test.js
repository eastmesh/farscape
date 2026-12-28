import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
test('configured empty channels remain visible as timeline tracks',()=>{
 assert.match(app,/return kind\s*===\s*'channel'\s*\|\|\s*trackMessages\(id\)\.length/);
});
test('ruler refreshes when the clock format changes',()=>{
 assert.match(app,/dataset\.tickTimeFormat\s*=\s*timeFormat/);
 assert.match(app,/dataset\.tickTimeFormat\s*!==\s*timeFormat/);
});
test('ruler panning does not animate out of sync with clips',()=>{
 assert.match(html,/#board \.row:first-child \.lane \.tick\s*\{\s*transition\s*:\s*none/);
 assert.match(html,/\.playback-ruler \.tick\s*\{\s*transition\s*:\s*none/);
 assert.match(app,/requestAnimationFrame\(updatePlaybackRulerFrame\)/);
});
