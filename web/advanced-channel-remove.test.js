const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');

test('advanced channels offer removal from the radio behind a typed confirmation',()=>{
  assert.match(source,/button\(row,'Remove from radio',async\(\)=>\{if\(ask\('REMOVE',[^)]*\)\) await queue\('channel',\{slot,remove:true,confirm:'REMOVE'\}\)/);
});

test('advanced settings refresh after a button press but not while typing',()=>{
  const guard=source.match(/if \(signature===settingsSignature \|\|[^\n]*return;/)[0];
  assert.match(guard,/document\.activeElement\.matches\?\.\('input,select,textarea'\)/);
});

test('the connect-a-companion note hides once the settings it stands in for are shown',()=>{
  assert.match(html,/section:not\(\[hidden\]\)\+\.settings-unavailable\{display:none\}/);
  for(const id of ['radioSettings','deviceSettings','advanced'])assert.match(html,new RegExp(`<section id="${id}"[^]*?</section><p class="muted settings-unavailable">`));
});

test('a channel slot keeps its buttons together in one action group',()=>{
  assert.match(source,/element\('div','','channel-slot'\)/);
  assert.match(source,/const actions=element\('div','','channel-slot-actions'\);actions\.append\(\.\.\.row\.querySelectorAll\(':scope>button'\)\);row\.append\(actions\);/);
  assert.match(html,/#advanced \.channel-slot\{display:flex;flex-wrap:wrap;align-items:flex-end/);
});
