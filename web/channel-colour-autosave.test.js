const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const app=fs.readFileSync(__dirname+'/app.js','utf8');
test('channel colour picker applies and saves on every change without Save',()=>{
  const start=app.indexOf("$('channelSettingsColor').addEventListener('input'");
  assert.ok(start>=0,'colour input handler exists');
  const handler=app.slice(start,app.indexOf('});',start)+3);
  assert.match(handler,/const target=channelSettingsTarget;if\(!target\)return;/);
  assert.match(handler,/applyTrackColor\(target\.kind,target\.id,\$\('channelSettingsColor'\)\.value,true\)/);
});
