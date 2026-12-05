// Message size limits follow the MeshCore firmware: 160 bytes for a direct message, 151 kept by a room server,
// and 160 bytes for a channel's "<node name>: <text>", so channel text loses the name plus ": ".
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const js=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
function limits(contacts={}) {
  const code=js.slice(js.indexOf('let byteLimits ='),js.indexOf('function limitMessageInput('));
  const ctx={TextEncoder,trackKind:id=>contacts[id]||'channel'};vm.createContext(ctx);
  vm.runInContext(code+';this.set=v=>byteLimits=v;this.messageBytes=messageBytes;this.messageByteLimit=messageByteLimit;',ctx);
  return ctx;
}
test('each destination kind gets its firmware limit',()=>{
  const ctx=limits({5:'dm',6:'room'});ctx.set({dm:160,room:151,channel:149});
  assert.equal(ctx.messageByteLimit(0),149);assert.equal(ctx.messageByteLimit(5),160);assert.equal(ctx.messageByteLimit(6),151);
});
test('limits count UTF-8 bytes of the trimmed text that is actually sent',()=>{
  const ctx=limits({5:'dm'});ctx.set({dm:160,room:151,channel:149});
  assert.deepEqual({...ctx.messageBytes(5,'  '+'a'.repeat(160)+'\n')},{used:160,limit:160,left:0,over:false});
  assert.equal(ctx.messageBytes(5,'a'.repeat(161)).over,true);
  assert.equal(ctx.messageBytes(5,'🚲'.repeat(40)).used,160,'emoji are four bytes each');
  assert.equal(ctx.messageBytes(5,'🚲'.repeat(40)+'é').over,true);
  assert.equal(ctx.messageBytes(0,'x'.repeat(150)).over,true);
});
function input(value,caret=value.length){return {value,selectionEnd:caret,setSelectionRange(a){this.caret=a}};}
test('typing stops at the limit and an overlong paste is cut at its end, keeping later text',()=>{
  const ctx=limits({5:'dm'});ctx.set({dm:10,room:151,channel:149});
  const code=js.slice(js.indexOf('function limitMessageInput('),js.indexOf('function limitMessageInputOn('));vm.runInContext(code+';this.limit=limitMessageInput;',ctx);
  let box=input('hello world!');assert.equal(ctx.limit(box,5),true);assert.equal(box.value,'hello worl');assert.equal(box.caret,10);
  box=input('ab PASTED-TEXT cd',14);ctx.limit(box,5);assert.equal(box.value,'ab PAST cd','overflow comes out of the paste, text after the caret stays');assert.equal(box.caret,7);
  box=input('🚲🚲🚲');assert.equal(ctx.limit(box,5),true);assert.equal(box.value,'🚲🚲','never splits a character');
  box=input('  fits    ');assert.equal(ctx.limit(box,5),false,'surrounding spaces are not sent, so they do not count');
});
test('composers limit input instead of showing a counter',()=>{
  assert.match(js,/limitMessageInputOn\(\$\('draft'\),\(\)=>channel\(\)\)/);
  assert.match(js,/limitMessageInputOn\(\$\('timelineComposeInput'\),/);
  assert.match(js,/limitMessageInputOn\(input,\(\)=>message\[0\]\)/);
  assert.doesNotMatch(html,/byte-count/);
});
test('host limits from the state replace the defaults',()=>{
  assert.match(js,/if\(state\.limits\) byteLimits=\{\.\.\.byteLimits,\.\.\.state\.limits\}/);
});
