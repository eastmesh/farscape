const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
test('vivid tracks distinguish the header from its lane without changing the track colour',()=>{
 assert.match(html,/html\[data-vivid-timeline="on"\]:not\(\[data-color-scheme="contrast-dark"\]\):not\(\[data-color-scheme="contrast-light"\]\)\[data-theme\] #board \.row\[data-track-key\] \.track-header\{background:var\(--track\);color:var\(--track-ink,#111\);border-right:2px solid color-mix\(in srgb,var\(--track-ink,#111\) 25%,transparent\)/);
});
