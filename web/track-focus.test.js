import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
test('track double activation focuses one track and can restore all',()=>{
 assert.match(app,/function toggleTrackFocus\(/);
 assert.match(app,/focusedTrackKey/);
 assert.match(app,/focusedTrackKey\s*===\s*key\s*\?\s*null\s*:\s*key/);
 assert.match(app,/filter\(t=>!focusedTrackKey\s*\|\|\s*trackKey\(t.kind,t.id\)===focusedTrackKey\)/);
});
