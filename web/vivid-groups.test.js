// With vivid track colours on, group headers and bars are filled with the group colour, as tracks are.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
const P='html[data-vivid-timeline="on"]:not([data-color-scheme="contrast-dark"]):not([data-color-scheme="contrast-light"])[data-theme] #board .row.track-group-row';
const rule=sel=>{const i=html.indexOf(P+sel+'{');assert.ok(i>=0,sel);return html.slice(html.indexOf('{',i),html.indexOf('}',i));};
test('vivid groups use their own colour with no pattern, shading or theme colour',()=>{
  assert.match(rule(' .track-header'),/background:var\(--track\);color:var\(--track-ink,#111\)/);
  assert.match(rule(' .track-header .name'),/background:transparent/);
  const bar=rule(' .track-group-bar');
  assert.match(bar,/background:var\(--track\)/);
  assert.doesNotMatch(bar,/theme|gradient|track-shade/);
  assert.match(rule('.active .track-group-bar'),/inset 0 0 0 2px var\(--track-ink/);
});
