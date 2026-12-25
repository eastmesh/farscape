const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');

// Every `selector { declarations }` in the page, as [whole, selector, declarations]. Split rather than matched: a pattern
// for this rescans the page's long stretches without braces and took over ten seconds.
const allRules=html.split('}').slice(0,-1).flatMap(part=>{
  const pieces=part.split('{');
  return pieces.length>1 && pieces.at(-2)?[[part,pieces.at(-2),pieces.at(-1)]]:[];
});

test('theme signatures do not override sticky toolbar positioning', () => {
  for (const theme of ['original', 'logic', 'logic-vivid', 'studio80']) {
    const selector = `html[data-theme="${theme}"] .timeline-toolbar`;
    const rules = allRules.filter(m => m[1].trim() === selector);
    assert.ok(rules.length, `missing toolbar rules for ${theme}`);
    assert.ok(rules.every(m => !/\bposition\s*:\s*relative\b/.test(m[2])), `${theme} overrides sticky`);
  }
});

test('palette surface rules preserve themed toolbar background images', () => {
  const rules = allRules.filter(m => m[1].includes(':is(.timeline-toolbar,dialog,#radioTabs,.settings-header,#roomControls)'));
  assert.ok(rules.length >= 2, 'expected palette and studio surface rules');
  for (const [, selector, declarations] of rules) {
    assert.doesNotMatch(declarations, /(?:^|;)\s*background\s*:/, `${selector.trim()} resets texture`);
    assert.match(declarations, /(?:^|;)\s*background-color\s*:/);
  }
});
