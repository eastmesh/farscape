import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
test('phone and short-landscape reader fills the visible viewport and keeps controls reachable',()=>{
 const mobile=html.slice(html.indexOf('@media(max-width:680px), (max-height:500px) and (orientation:landscape)'));
 assert.match(mobile,/#reader\{[^}]*width:var\(--reader-visible-width,100%\);[^}]*height:var\(--reader-visible-height,100dvh\)/);
 assert.match(mobile,/#reader \.reader-message-area\{[^}]*min-height:0;[^}]*max-height:none/);
 assert.match(html,/#reader #close\{[^}]*width:44px;height:44px/);
});
