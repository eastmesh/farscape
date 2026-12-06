import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
test('theme surfaces declare coordinated light palette after component styles',()=>{
  const last=html.lastIndexOf('/* Theme surface tokens */');
  assert.ok(last>html.indexOf('#board :is(.row[data-track-key],.row.group-message-row) .clip.dm-failed'));
  const css=html.slice(last,html.indexOf('</style>',last));
  for(const selector of ['#controls .icon-button','#draft','dialog','#radioTabs','.chatlog article','#board :is(.row[data-track-key],.row.group-message-row) .clip']) assert.ok(css.includes(selector),selector);
  assert.match(css,/color-scheme:\s*light/);
  assert.match(css,/--theme-ink/);
});
