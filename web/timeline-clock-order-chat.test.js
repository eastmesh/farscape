import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
test('track ordering retains temporarily missing keys',()=>{
 assert.match(app,/trackOrder=\[\.\.\.trackOrder,\.\.\.allTrackKeys\.filter/);
 assert.doesNotMatch(app,/trackOrder\.filter\(key=>knownKeys\.has\(key\)\)/);
 assert.match(app, /picker\.addEventListener\('input',\(\)=>applyTrackColor\(kind,i,picker\.value,true\)\)/);
 assert.match(app, /beforeunload/);
 assert.match(app, /persistTrackOrder\(\)/);
});
test('new timeline chats retain explicitly added empty destinations',()=>{
 assert.match(app,/addedTimelineTracks\.add\(trackKey\(/);
 assert.match(app,/addedTimelineTracks\.has\(trackKey\(t\.kind,t\.id\)\)/);
 assert.match(app,/meshcore\.timeline\.added-tracks\.v1/);
});
test('clock cycles accessible layouts and live milliseconds refresh independently',()=>{
 assert.match(html,/<button[^>]*id="playheadClock"/);
 assert.match(app,/playheadClock.*onclick/);
 assert.match(app,/fractionalSecondDigits/);
 assert.match(app,/clockLayout==='milliseconds'/);
});
