import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
test('theme offers independent persisted message and button border preferences',()=>{
 assert.match(html,/id="messageOutlines"[^>]*type="checkbox"|type="checkbox"[^>]*id="messageOutlines"/);
 assert.match(html,/id="buttonOutlines"[^>]*type="checkbox"|type="checkbox"[^>]*id="buttonOutlines"/);
 assert.match(app,/localStorage\.setItem\('messageOutlines'/);
 assert.match(app,/localStorage\.setItem\('buttonOutlines'/);
 assert.match(html,/data-message-outlines="off"/);
 assert.match(html,/data-button-outlines="off"/);
});
test('failed messages retain a visible non-border cue when bubble outlines are off',()=>{
 assert.match(html,/html\[data-message-outlines="off"\]\s+#board\s+\.clip\.dm-failed\s*\{[^}]*background:/);
 assert.match(app,/status\?\[document\.createTextNode\(`\$\{status\} · `\)\]/);
});
test('message edge highlights have their own persisted setting and ignore the bubble-outline switch',()=>{
 assert.match(html,/id="messageEdgeHighlights"[^>]*type="checkbox"|type="checkbox"[^>]*id="messageEdgeHighlights"/);
 assert.match(app,/localStorage\.setItem\('messageEdgeHighlights',value\)/);
 assert.match(html,/html\[data-message-edge-highlights="off"\] #board :is\(\.row\[data-track-key\],\.row\.group-message-row\) \.clip\{[^}]*border-left-color:var\(--theme-border\)!important\}/);
 assert.match(html,/html\[data-message-outlines="off"\]\[data-message-edge-highlights="on"\] #board :is\(\.row\[data-track-key\],\.row\.group-message-row\) \.clip\{[^}]*border-left-color:var\(--bubble-color,var\(--track\)\)!important\}/);
 assert.match(html,/html\[data-message-outlines="off"\]\[data-message-edge-highlights="off"\] #board :is\(\.row\[data-track-key\],\.row\.group-message-row\) \.clip\{[^}]*border-left-color:transparent!important\}/);
});
test('theme controls remain accessible when the radio is disconnected',()=>{
 assert.match(app,/hardwareSettingsPage\(page\) && !radioReady/);
 assert.match(app,/!radioReady && hardwareSettingsPage\(tab\.dataset\.settingsTab\)/);
 assert.match(app,/!radioReady && hardwareSettingsPage\(\$\('radio'\)\.dataset\.page\)/);
});
test('live frames batch measurements before positioning bubbles',()=>{
 assert.match(app,/const measuredLanes\s*=/);
 assert.match(app,/measuredLanes[\s\S]*clip\.offsetWidth[\s\S]*for\(const \{lane,width,clips\} of measuredLanes\)/);
});
test('timeline batches bubble creation before measuring their heights',()=>{
 assert.match(app,/const clipFragment=document\.createDocumentFragment\(\)/);
 assert.match(app,/lane\.replaceChildren\(clipFragment\)/);
 assert.match(app,/lane\.replaceChildren\(clipFragment\)[\s\S]*clip\.offsetHeight/);
});
