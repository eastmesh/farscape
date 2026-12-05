const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8');

test('timeline track bubbles clip overflow instead of becoming scroll containers', () => {
  const rule = html.match(/#board \.row\[data-track-key\] \.clip\{([^}]*)\}/);
  assert.ok(rule, 'track bubble rule exists');
  assert.match(rule[1], /overflow\s*:\s*clip\s*(?:;|$)/);
  assert.doesNotMatch(rule[1], /overflow(?:-y|-x)?\s*:\s*(?:auto|scroll|hidden)/);
  const compact = html.match(/#board \.row\[data-track-key\]\.compact-message-row \.clip\s*\{([^}]*)\}/);
  assert.ok(compact, 'compact bubble rule exists');
  assert.match(compact[1], /overflow\s*:\s*clip\s*(?:;|$)/);
});

test('multi-line tracks size bubbles to their text and grow the row to fit', () => {
  const app = fs.readFileSync(__dirname + '/app.js', 'utf8');
  assert.match(app, /clipInset>0\?'none':`\$\{clipHeight\}px`/);
  assert.match(app, /const needed=Math\.ceil\(2\*clipInset\+stackHeights\.reduce/);
});
