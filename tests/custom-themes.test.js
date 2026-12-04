const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require('node:path').join(__dirname, '../web/app.js'), 'utf8');
const start = source.indexOf("fetch('custom-themes.json'");
const end = source.indexOf('\nlet vividTimeline=', start);
assert.ok(start >= 0 && end > start);

async function run(response) {
  const saved = {themeStyle: 'x-missing', colorScheme: 'x-night'};
  const state = {themeStyle: saved.themeStyle, colorScheme: saved.colorScheme};
  const select = values => ({ options: values.map(value => ({value})), _value: '',
    set value(value) { this._value = this.options.some(o => o.value === value) ? value : ''; },
    get value() { return this._value; }, append(group) { this.options.push(...group.options); } });
  const selects = {themeStyle: select(['modern', 'leaf']), colorScheme: select(['standard-dark', 'field-dark'])};
  const ctx = { ...state, customAppearance: id => /^x-[a-z0-9-]{1,38}$/.test(id || ''),
    $: id => selects[id], fetch: () => response(),
    document: {createElement: tag => tag === 'optgroup' ? {options: [], append(option) { this.options.push(option); }} : {}},
    localStorage: {setItem(key, value) { saved[key] = value; }},
    applyAppearance() { ctx.applied = [ctx.themeStyle, ctx.colorScheme]; }};
  vm.runInNewContext(source.slice(start, end), ctx);
  await new Promise(resolve => setImmediate(resolve));
  return {ctx, saved, selects};
}

test('missing custom selections fall back and persist after a valid manifest', async () => {
  const {ctx, saved, selects} = await run(() => Promise.resolve({ok: true, json: async () => ({styles: [], schemes: []})}));
  assert.deepEqual(ctx.applied, ['modern', 'standard-dark']);
  assert.equal(selects.themeStyle.value, 'modern');
  assert.equal(selects.colorScheme.value, 'standard-dark');
  assert.deepEqual(saved, {themeStyle: 'modern', colorScheme: 'standard-dark'});
});

for (const [name, response] of [
  ['network failure', () => Promise.reject(new Error('offline'))],
  ['HTTP failure', () => Promise.resolve({ok: false})],
  ['malformed JSON', () => Promise.resolve({ok: true, json: async () => { throw new Error('bad JSON'); }})],
  ['invalid manifest', () => Promise.resolve({ok: true, json: async () => null})],
]) {
  test(`${name} uses temporary defaults without erasing saved selections`, async () => {
    const {ctx, saved, selects} = await run(response);
    assert.deepEqual(ctx.applied, ['modern', 'standard-dark']);
    assert.equal(selects.themeStyle.value, 'modern');
    assert.equal(selects.colorScheme.value, 'standard-dark');
    assert.deepEqual(saved, {themeStyle: 'x-missing', colorScheme: 'x-night'});
  });
}

test('available custom selections remain active and saved', async () => {
  const {ctx, saved, selects} = await run(() => Promise.resolve({ok: true, json: async () => ({styles: [{id: 'x-missing', label: 'Mine'}], schemes: [{id: 'x-night', label: 'Night'}]})}));
  assert.equal(selects.themeStyle.value, 'x-missing');
  assert.equal(selects.colorScheme.value, 'x-night');
  assert.equal(ctx.themeStyle, 'x-missing');
  assert.equal(ctx.colorScheme, 'x-night');
  assert.deepEqual(saved, {themeStyle: 'x-missing', colorScheme: 'x-night'});
});
