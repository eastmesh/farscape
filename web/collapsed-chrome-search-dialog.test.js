const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/index.html','utf8');

test('timeline reaches the viewport top when both header and toolbar are collapsed',()=>{
  assert.match(html,/body\.header-collapsed\.toolbar-collapsed main\s*\{[^}]*padding-top:\s*0/);
  assert.match(html,/body\.header-collapsed\.toolbar-collapsed #timeline\s*\{[^}]*height:\s*100dvh/);
  assert.match(html,/body\.header-collapsed\.toolbar-collapsed #board\s*\{[^}]*margin-top:\s*0/);
});

test('search dialog uses a defined opaque theme surface rather than an undefined panel token',()=>{
  const rule=html.match(/#globalSearchDialog\s*\{([^}]*)\}/);
  assert.ok(rule,'search dialog base rule exists');
  assert.match(rule[1],/background-color:\s*var\(--theme-surface\)/);
  assert.doesNotMatch(rule[1],/background:\s*var\(--theme-panel\)/);
});
