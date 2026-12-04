const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync(require('node:path').join(__dirname,'index.html'),'utf8');

test('vivid timeline rules exclude only the two built-in high contrast palettes',()=>{
  const css=html.slice(html.indexOf('/* Vivid mode uses'),html.indexOf('</style>',html.indexOf('/* Vivid mode uses')));
  const selectors=[...css.matchAll(/html\[data-vivid-timeline="on"\][^{,]*/g)].map(m=>m[0]);
  assert.ok(selectors.length>=8);
  for(const selector of selectors){
    assert.match(selector,/:not\(\[data-color-scheme="contrast-dark"\]\)/);
    assert.match(selector,/:not\(\[data-color-scheme="contrast-light"\]\)/);
  }
});

test('Logic vivid surface overrides do not supersede high contrast',()=>{
  const css=html.slice(html.indexOf('/* ---- Logic · Vivid'),html.indexOf('/* Vivid mode uses'));
  const surface=css.split('\n').filter(line=>line.includes('html[data-theme="logic-vivid"]') && /(?:#board|chatlog)/.test(line));
  assert.ok(surface.length>0);
  for(const line of surface){
    for(const selector of line.matchAll(/html\[data-theme="logic-vivid"\]/g)){
      const following=line.slice(selector.index+selector[0].length);
      assert.match(following,/^:not\(\[data-color-scheme="contrast-dark"\]\):not\(\[data-color-scheme="contrast-light"\]\)/);
    }
  }
});
