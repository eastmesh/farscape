import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
test('double-clicking a track emoji opens the palette button settings dialog',()=>{
 assert.match(app,/title\.addEventListener\('dblclick',e=>\{if\(!e\.target\.closest\?\.\('\.track-emoji'\)\)return;[^\n]*colorButton\.onclick\(e\);\}\);/);
});
