import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
test('time scale is hard limited and adjusted by a slider in the ruler',()=>{
 assert.match(app,/MIN_TIME_SPAN\s*=\s*60/);
 assert.match(app,/MAX_TIME_SPAN\s*=\s*86400/);
 assert.match(app,/zoomSlider/);
 assert.match(app,/Math\.max\(MIN_TIME_SPAN,\s*Math\.min\(MAX_TIME_SPAN/);
 assert.doesNotMatch(html, /data-op="(?:in|out|day)"/);
 assert.match(app,/const target = Math\.max\(MIN_TIME_SPAN, Math\.min\(MAX_TIME_SPAN/);
 assert.match(app,/existingRuler\?\.querySelector\('#zoomSlider'\)/);
 const shortcuts=readFileSync(new URL('./button-shortcuts.js',import.meta.url),'utf8');
 assert.match(shortcuts,/'context:zoomIn':'\+'/);
 assert.match(shortcuts,/zoom\(span\/1\.5\);timeline\(\)/);
});
test('ruler ticks are timestamp anchored and move in live mode',()=>{
 assert.match(app,/data-tick-time|dataset\.tickTime/);
 assert.match(app,/function positionRulerTicks\(lane,at=start\)/);
 assert.match(app,/tickTime\s*-\s*at/);
});
