import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
function loadHelpers(){const source=['normalizeTrackHeight','resolveTrackHeight','resetTrackHeightOverrides'].map(name=>{const match=app.match(new RegExp(`function ${name}\\([^]*?\\n\\}`));assert.ok(match,name);return match[0];}).join('\n'),ctx={Math};runInNewContext(source,ctx);return ctx;}
test('individual track heights clamp independently and default to saved baseline',()=>{
 const h=loadHelpers(),overrides={};
 assert.equal(h.resolveTrackHeight(overrides,'channel:a',5),5);
 overrides['channel:a']=9;
 assert.equal(h.resolveTrackHeight(overrides,'channel:a',5),9);
 assert.equal(h.resolveTrackHeight(overrides,'channel:b',5),5);
 assert.equal(h.normalizeTrackHeight(99),99);assert.equal(h.normalizeTrackHeight(0),1);
});
test('single-line reset clears all per-track overrides',()=>{
 const h=loadHelpers();assert.deepEqual(Object.keys(h.resetTrackHeightOverrides({'channel:a':5,'dm:b':8})),[]);
});
test('individual track settings are keyed by stable track preference identity and saved',()=>{
 assert.match(app,/function trackHeightKey\(kind,id\)/);assert.match(app,/TRACK_HEIGHT_OVERRIDES_STORAGE/);assert.match(app,/function resetAllTrackHeights\(/);
});
test('each rendered track exposes labelled decrease and increase controls',()=>{
 assert.ok(app.includes('Decrease ${label} track height; currently ${trackLines} lines'));
 assert.ok(app.includes('Increase ${label} track height; currently ${trackLines} lines'));
 assert.match(app,/setTrackHeight\(kind,i,trackLines-1\)/);assert.match(app,/setTrackHeight\(kind,i,trackLines\+1\)/);
});
test('single-line reset is the toolbar control and the global slider is gone',()=>{
 assert.match(html,/id="singleLineTracks"/);assert.equal((html.match(/id="trackHeightSlider"/g)||[]).length,1);assert.match(app,/\$\('singleLineTracks'\)\.onclick=resetAllTrackHeights/);
});
test('individual line heights remain supported and preserve mobile line sizing',()=>{
 const height=app.match(/function trackHeightForLines\(lines,mobile\)\s*\{[^}]+\}/)?.[0];assert.ok(height);
 const ctx={};runInNewContext(`${height};this.h=trackHeightForLines`,ctx);
 assert.equal(ctx.h(3,false),96);assert.equal(ctx.h(3,true),132);
});
