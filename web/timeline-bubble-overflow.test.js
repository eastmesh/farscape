const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8');

test('timeline track bubbles clip overflow instead of becoming scroll containers', () => {
  const rule = html.match(/#board :is\(\.row\[data-track-key\],\.row\.group-message-row\) \.clip\{([^}]*)\}/);
  assert.ok(rule, 'track bubble rule exists');
  assert.match(rule[1], /overflow\s*:\s*clip\s*(?:;|$)/);
  assert.doesNotMatch(rule[1], /overflow(?:-y|-x)?\s*:\s*(?:auto|scroll|hidden)/);
  const compact = html.match(/#board :is\(\.row\[data-track-key\],\.row\.group-message-row\)\.compact-message-row \.clip\s*\{([^}]*)\}/);
  assert.ok(compact, 'compact bubble rule exists');
  assert.match(compact[1], /overflow\s*:\s*clip\s*(?:;|$)/);
});

test('track height is a fixed limit; bubbles fit text, stack while there is room, then overlap', () => {
  const app = fs.readFileSync(__dirname + '/app.js', 'utf8');
  assert.match(app, /clipInset>0\?Math\.max\(1,rowHeight-2\*clipInset\):clipHeight/);
  assert.doesNotMatch(app, /const needed=Math\.ceil\(2\*clipInset/);
  assert.match(app, /spacingScale=Math\.min\(spacingScale/);
});
