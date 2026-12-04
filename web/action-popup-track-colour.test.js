const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/app.js','utf8');

test('action popup takes the channel track colour and a readable ink',()=>{
  const code=source.slice(source.indexOf('function styleMessageActionsForTrack('),source.indexOf('function showMessageActionsBubble('));
  assert.ok(code.length>0,'helper exists');
  function el(){return {style:{setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}},dataset:{}}}
  const row=el();row.dataset.trackKey='channel:3';row.style.getPropertyValue=()=>'#ff8800';
  const bubble=el();
  const ctx={$:id=>({board:{querySelectorAll:()=>[row]}})[id],trackKind:()=> 'channel',trackKey:(k,id)=>`${k}:${id}`,trackInk:()=>'#111111',document:{}};
  vm.createContext(ctx);vm.runInContext(code,ctx);
  ctx.styleMessageActionsForTrack([3,1,'Sam','hi',9],bubble);
  assert.equal(bubble.style.background,'#ff8800');
  assert.equal(bubble.style.color,'#111111');
  assert.equal(bubble.style['border-color'],'#ff8800');
});

test('action popup is styled from its channel after the reset and before it is positioned',()=>{
  const body=source.slice(source.indexOf('function showMessageActionsBubble('),source.indexOf('function showMessageActionsBubble(')+2000);
  const reset=body.indexOf("bubble.style.cssText=''");
  const styled=body.indexOf('styleMessageActionsForTrack(message,bubble)');
  const positioned=body.indexOf('bubble.style.left=');
  assert.ok(reset>=0 && styled>reset && positioned>styled,'track colour applied after reset, before positioning');
});

test('reply input inside the action popup inherits the channel colour instead of the theme input colour',()=>{
  const html=fs.readFileSync(__dirname+'/index.html','utf8');
  const rule=html.match(/\.message-actions-bubble \.message-reply-compose textarea\{[^}]*\}/);
  assert.ok(rule,'reply textarea rule exists');
  assert.match(rule[0],/background:transparent/);
  assert.match(rule[0],/color:inherit/);
  assert.match(rule[0],/border:1px solid currentColor/);
  assert.doesNotMatch(rule[0],/var\(--theme-input\)/);
});
