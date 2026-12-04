const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
const vividRules = html.split('\n').filter(line => line.startsWith('html[data-vivid-timeline="on"]'));
test('vivid separator uses the same translucent ink as the timeline markers', () => {
  const header = vividRules.find(line => line.includes('.track-header{'));
  const lane = vividRules.find(line => line.includes('.lane{'));
  assert.match(header, /border-right:2px solid color-mix\(in srgb,var\(--track-ink,#111\) 25%,transparent\)/);
  assert.ok(lane.includes('color-mix(in srgb,var(--track-ink,#111) 25%,transparent)'));
});
test('vivid sender alone has a subtle darker overlay and excludes high contrast', () => {
  const sender = vividRules.find(line => line.includes('.clip-sender{'));
  assert.match(sender, /not\(\[data-color-scheme="contrast-dark"\]\).*not\(\[data-color-scheme="contrast-light"\]\)/);
  assert.match(sender, /background:rgba\(0,0,0,\.08\)/);
});
