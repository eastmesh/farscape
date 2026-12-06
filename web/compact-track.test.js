import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
test('each one-line track compacts its own header without compacting individual bubbles',()=>{assert.match(app,/trackRow\.classList\.toggle\('compact-track-row',compactTrackRow\)/);assert.match(app,/trackRow\.classList\.toggle\('compact-message-row',compactTrackRow&&messageStacking==='grouped'\)/);assert.match(html,/#board \.row\[data-track-key\]\.compact-track-row \.track-actions\s*\{display:none\}/);assert.match(html,/#board :is\(\.row\[data-track-key\],\.row\.group-message-row\)\.compact-message-row \.clip\s*\{top:0!important/);});
test('one-line track bubbles use compact two-line text spacing',()=>{assert.match(html,/#board :is\(\.row\[data-track-key\],\.row\.group-message-row\)\.compact-track-row \.clip\s*\{[^}]*padding:0 8px;line-height:14px;white-space:pre-wrap/);});
test('toolbar replaces global height slider with single-line reset and per-track controls',()=>{
 assert.equal((html.match(/id="trackHeightSlider"/g)||[]).length,1);assert.match(html,/id="singleLineTracks"/);assert.match(app,/track-height-controls/);assert.match(app,/setTrackHeight\(kind,i/);
});
