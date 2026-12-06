import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./app.js',import.meta.url),'utf8');
test('track title selects while independent control changes color',()=>{
 assert.match(source,/title\.onclick=e=>trackEmojiClick\(e,\(\)=>selectTrack\(i\)/);
 assert.match(source,/colorButton\.onclick=.*openChannelSettings\(i,label,kind\)/);
 assert.match(source, /track-color-button/);
 assert.match(source, /paletteIcon/);
 assert.match(source,/header\.addEventListener\('click'/);
});
test('DM and room track names have accessible type icons',()=>{
 assert.match(source,/kind==='dm'.*kind==='room'/);
 assert.match(source,/track-type-icon/);
 assert.match(source,/row\(name,i,kind\)/);
});
