const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');

test('theme signatures do not override sticky toolbar positioning', () => {
  for (const theme of ['original', 'logic', 'logic-vivid', 'studio80']) {
    const selector = `html[data-theme="${theme}"] .timeline-toolbar`;
    const rules = [...html.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1].trim() === selector);
    assert.ok(rules.length, `missing toolbar rules for ${theme}`);
    assert.ok(rules.every(m => !/\bposition\s*:\s*relative\b/.test(m[2])), `${theme} overrides sticky`);
  }
});

test('palette surface rules preserve themed toolbar background images', () => {
  const rules = [...html.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1].includes(':is(.timeline-toolbar,dialog,#radioTabs,.settings-header,#reader,#roomControls)'));
  assert.ok(rules.length >= 2, 'expected palette and studio surface rules');
  for (const [, selector, declarations] of rules) {
    assert.doesNotMatch(declarations, /(?:^|;)\s*background\s*:/, `${selector.trim()} resets texture`);
    assert.match(declarations, /(?:^|;)\s*background-color\s*:/);
  }
});
