'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
test('standard themes make DM and room sender fills prominent without overriding high contrast',()=>{
 const css=html.slice(html.indexOf('/* conversation sender visibility */'),html.indexOf('/* end conversation sender visibility */'));
 assert.ok(css.includes('[data-track-key^="dm:"]'));assert.ok(css.includes('[data-track-key^="room:"]'));
 assert.match(css,/not\(\[data-color-scheme\^="contrast-"\]\)/);assert.match(css,/var\(--bubble-color,var\(--track\)\) 36%/);assert.match(css,/aria-current=true/);assert.doesNotMatch(css,/\) 42%/);
});
