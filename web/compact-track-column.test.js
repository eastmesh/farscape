import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
test('compact track width fits labels and controls without exceeding the normal width',()=>{
 const match=app.match(/function compactTrackColumnWidth\([^]*?\n\}/);assert.ok(match);
 const ctx={Math};runInNewContext(match[0],ctx);
 assert.equal(ctx.compactTrackColumnWidth([40,65],108),108);
 assert.equal(ctx.compactTrackColumnWidth([120,130],108),130);
 assert.equal(ctx.compactTrackColumnWidth([220],108,140),140);
 assert.equal(ctx.compactTrackColumnWidth([],140,140),140);
});
test('ruler geometry is refreshed after compact column sizing',()=>{
 const start=app.indexOf('function timeline(change) {'),end=app.indexOf('function schedulePlaybackRulerFrame()',start),body=app.slice(start,end);
 const width=body.indexOf("board.style.setProperty('--compact-track-width'");
 const ruler=body.indexOf('syncRulerTicks(ruler);');
 assert.ok(width>=0 && ruler>width,'ruler sizing must follow compact-width update');
});
test('Display exposes a persisted compact track column option',()=>{
 assert.match(html,/id="compactTrackColumn" type="checkbox"/);
 assert.match(app,/localStorage\.getItem\('compactTrackColumn'\)/);
 assert.match(app,/localStorage\.setItem\('compactTrackColumn'/);
 assert.match(html,/body\.compact-track-column #board \.row\{grid-template-columns:var\(--compact-track-width(?:,[^)]+)?\)/);
});
test('minimised column reserves room for about four letters regardless of name length',()=>{
 assert.match(app,/context\.measureText\('abcd'\)\.width/);
 assert.match(app,/labelWidths\.push\(fourLetters\+chrome\)/);
});
test('minimised column wraps track controls so only the widest single control must fit',()=>{
 assert.match(app,/let controlsWidth=0;/);
 assert.match(app,/Math\.max\(0,\.\.\.children\.map\(child=>child\.getBoundingClientRect\(\)\.width\)\)/);
 assert.match(html,/body\.compact-track-column #board :is\(\.track-actions,\.track-height-controls\)\{flex-wrap:wrap/);
 assert.match(html,/body\.compact-track-column #board \.ruler-zoom\{position:sticky;left:0;width:140px;z-index:30\}/);
});
