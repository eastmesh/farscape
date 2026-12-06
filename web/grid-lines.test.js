const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/index.html','utf8');

test('turning grid lines off also removes the lines between channel tracks but keeps the ruler edge',()=>{
  assert.match(html,/html\[data-grid-lines="off"\] #board \.lane\{--timeline-grid-spacing:0px\}/);
  const rule=html.match(/html\[data-grid-lines="off"\] #board \.row:not\(:first-child\),[^{]*\{[^}]*\}/)?.[0]||'';
  assert.match(rule,/:is\(\.lane,\.track-header\)/);
  assert.match(rule,/border-bottom:0!important/);
});
