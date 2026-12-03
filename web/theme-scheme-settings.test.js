import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
function apply(theme,scheme) {
 const match=app.match(/function applyAppearance\([^]*?\n\}/);assert.ok(match);
 const root={dataset:{}};
 runInNewContext(match[0]+'\napplyAppearance()', {themeStyle:theme,colorScheme:scheme,document:{documentElement:root}});
 return root.dataset;
}
test('display settings expose separate structural theme and color scheme controls',()=>{
 assert.match(html,/id="themeStyle"/);assert.match(html,/id="colorScheme"/);
 assert.doesNotMatch(html,/<select id="themeChoice"/);
});
test('legacy combined theme choices migrate to a theme and palette pair',()=>{
 const {legacyAppearance:migrate,storedAppearance:storedPair}=runInNewContext(app.slice(app.indexOf('const appearanceThemes='),app.indexOf('function applyAppearance'))+'\n({legacyAppearance,storedAppearance})',{});
 assert.deepEqual({...migrate('original-light')},{theme:'original',scheme:'standard-light'});
 assert.deepEqual({...migrate('aurora')},{theme:'modern',scheme:'aurora-dark'});
 assert.deepEqual({...migrate('field-light')},{theme:'modern',scheme:'field-light'});
 assert.deepEqual({...storedPair(null,null,'original-light')},{theme:'original',scheme:'standard-light'});
 assert.deepEqual({...storedPair('logic',null,'field-light')},{theme:'logic',scheme:'field-light'});
 assert.deepEqual({...storedPair(null,'amber-dark','original')},{theme:'original',scheme:'amber-dark'});
 assert.deepEqual({...storedPair('studio80','aurora-light','field')},{theme:'studio80',scheme:'aurora-light'});
});
test('color schemes preserve structural styles and select light native controls',()=>{
 assert.match(html,/html\[data-color-scheme\$="-light"\]\{color-scheme:light\}/);
 assert.match(html,/html\[data-theme="original"\].*border-radius:4px/);
 assert.match(html,/html\[data-theme="logic"\].*border-radius:3px/);
 assert.doesNotMatch(html,/html:is\(\[data-color-scheme\^="(?:aurora|field|amber)"\][^\n]*border-radius/);
});
test('all base styles can be paired with every palette scheme',()=>{
 for(const theme of ['modern','original','logic','mixer','studio80']) for(const scheme of ['standard-dark','standard-light','aurora-dark','aurora-light','field-dark','field-light','amber-dark','amber-light']) {
  const root=apply(theme,scheme);
  assert.equal(root.theme,theme);assert.equal(root.colorScheme,scheme);
 }
});
test('theme and palette changes persist independently',()=>{
 assert.match(app,/themeStyle/);assert.match(app,/colorScheme/);
 assert.match(app,/localStorage\.setItem\('themeStyle'/);
 assert.match(app,/localStorage\.setItem\('colorScheme'/);
});
