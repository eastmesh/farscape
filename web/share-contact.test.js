// Sharing a contact (or this companion) gives the same share code and meshcore://contact/add link Farscape reads, from
// Chat's hold menu, Settings → Contacts and the Contacts page's Share this companion button.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
const ctx={URLSearchParams,TextEncoder,TextDecoder};vm.createContext(ctx);
vm.runInContext(source.slice(source.indexOf('function parseContactCard('),source.indexOf('// Message text with its links made live')),ctx);
const k='cbba1f78b16ebd33f85796aaadc533e7519582df7c77bdbc178a0ae5d323d4e1';
test('a shared contact reads back as the same contact, as a share code and as a link',()=>{
  for(const [type,name,expected] of [['dm','Ann Smith','dm'],['companion','Ann','dm'],['repeater','Hill rptr','repeater'],['room','Base & co','room'],['sensor','Weather','sensor']]){
    const code=ctx.contactShareCode(k.toUpperCase(),type,name),link=ctx.contactShareLink(k,type,name);
    assert.deepEqual({...ctx.parseContactKeyInput(code)},{link:true,key:k,name,type:expected},code);
    assert.deepEqual({...ctx.parseContactKeyInput(link)},{link:true,key:k,name,type:expected},link);
  }
  assert.equal(ctx.contactShareCode(k,'repeater','Hill'),`<${k}:2:Hill>`);
  assert.equal(ctx.contactShareCode(k,'channel','Public'),'','channels are not contacts');
  assert.equal(ctx.contactShareCode(k.slice(2),'dm','Ann'),'','short key');
  assert.equal(ctx.contactShareCode('0'.repeat(64),'dm','Ann'),'','empty key');
  assert.equal(ctx.contactShareLink(k,'dm',' '),'','no name');
  assert.equal(ctx.contactShareCode(k,'dm','a<b>'),`<${k}:1:a b>`,'the code stays one share code');
});
test('the share dialog and where it opens from',()=>{
  assert.match(html,/<button id="chatRowMenuShare" type="button" hidden>Share contact<\/button>/);
  assert.match(html,/<dialog id="shareContactDialog"[^>]*>.*<input id="shareContactCode" type="text" readonly/);
  assert.match(html,/<button type="button" id="contactsShareSelf" disabled>Share this companion…<\/button>/);
  assert.match(source,/\$\('chatRowMenuShare'\)\.hidden=!shareTargetOf\(target\);/);
  assert.match(source,/actions\.append\(contactButton\('Share',\(\)=>openShareContact\(\{key:c\.key,type:c\.type,name:c\.name\}\)/);
  assert.match(source,/\$\('shareContactSystem'\)\.hidden=typeof navigator\.share!=='function';/,'the share sheet only where the browser has one');
});
