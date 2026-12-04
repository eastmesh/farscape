const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');

test('small phones use progressively compact header and toolbar controls', () => {
  assert.match(html, /--compact-control-size:\s*clamp\(28px,\s*8vw,\s*36px\)/);
  assert.match(html, /#controls \.icon-button\s*\{[^}]*var\(--compact-control-size\)/);
  assert.match(html, /#pageHeader \.brand-wordmark\s*\{[^}]*aspect-ratio/);
});
