const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
test('mobile header keeps brand, status, navigation and clock in one compact row',()=>{
 assert.match(html,/@media\(max-width:580px\)\{\s*\/\* Compact single-row header \*\/[\s\S]*?#pageHeader\{display:flex;flex-wrap:nowrap/);
 assert.match(html,/#pageHeader :is\(#chatTab,#timelineTab,#globalSearchButton,#radioButton,#collapseHeader\)\{width:36px;height:36px;min-width:36px;min-height:36px/);
});
