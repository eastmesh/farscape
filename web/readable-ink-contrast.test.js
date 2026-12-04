const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(__dirname + '/app.js', 'utf8');
const start = source.indexOf('function readableInk(');
const end = source.indexOf('function trackInk(', start);
assert.ok(start >= 0 && end > start);
const context = {};
vm.runInNewContext(source.slice(start, end) + '\nthis.readableInk = readableInk;', context);

test('middle gray selects the higher-contrast white ink', () => {
  assert.equal(context.readableInk(118, 118, 118), '#fff');
});

function luminance(rgb) {
  const linear = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return rgb.map(linear).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
}
function contrast(a, b) {
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (hi + 0.05) / (lo + 0.05);
}
test('overlap edges use black only where both normal inks fail', () => {
  for (const [v, expected] of [[0, '#fff'], [118, '#fff'], [119, '#000'], [123, '#000'], [124, '#111'], [255, '#111']]) {
    assert.equal(context.readableInk(v, v, v), expected, `gray ${v}`);
  }
  assert.equal(context.readableInk(255, 255, 0), '#111');
  assert.equal(context.readableInk(0, 0, 128), '#fff');
});
test('sampled sRGB colors always use an eligible highest-preference ink', () => {
  for (let r = 0; r < 256; r += 5) for (let g = 0; g < 256; g += 5) for (let b = 0; b < 256; b += 5) {
    const rgb = [r, g, b], ink = context.readableInk(...rgb);
    const dark = contrast(rgb, [17, 17, 17]), light = contrast(rgb, [255, 255, 255]);
    const expected = Math.max(dark, light) < 4.5 ? '#000' : dark >= light ? '#111' : '#fff';
    assert.equal(ink, expected, `rgb ${rgb}`);
    const component = parseInt(ink.slice(1, 2), 16) * 17;
    assert.ok(contrast(rgb, [component, component, component]) >= 4.5, `rgb ${rgb}, ink ${ink}`);
  }
});
