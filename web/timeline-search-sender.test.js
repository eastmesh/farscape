import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
test('header search was removed while the chat conversation search remains',()=>{
 assert.doesNotMatch(app,/\$\('trackSearch'\)/);
 assert.doesNotMatch(html,/id="trackSearch"/);
 assert.match(html,/id="search" type="search" aria-label="Search conversations"/);
});
test('message sender is rendered as a separately shaded element',()=>{
 assert.match(app,/function renderTimelineClipContent\(/);
 assert.match(app,/clip-sender/);
 assert.match(html,/\.clip-sender\s*\{/);
 assert.doesNotMatch(app,/clip\.textContent=timelineMessageText\(message\)/);
});
