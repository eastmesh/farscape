const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8');

test('mobile ruler uses one shared row with toolbar expanded or collapsed', () => {
  const mobile = html.slice(html.indexOf('@media(max-width:580px), (max-height:500px) and (orientation:landscape){', html.indexOf('.ruler-collapse-controls{position:sticky')));
  const block = mobile.slice(0, mobile.indexOf('\n}'));
  assert.match(block, /#board \.row:first-child\{grid-template-rows:52px\}/);
  assert.match(block, /#board \.row:first-child \.lane\{grid-column:2;grid-row:1;overflow:hidden\}/);
  assert.doesNotMatch(block, /grid-template-rows:52px 40px|grid-row:2/);
});
