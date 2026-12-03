import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
test('theme button treatment defines feedback and respects reduced motion',()=>{
 assert.match(html,/\/\* Theme button feedback \*\//);
 for(const theme of ['modern','original','logic','mixer']) assert.ok(html.includes(`data-theme^="${theme}"`) || html.includes(`data-theme="${theme}"`),theme);
 assert.match(html,/button:active:not\(:disabled\)/);
 assert.match(html,/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*button/);
});
