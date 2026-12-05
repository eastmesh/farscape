const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
test('message actions have no close button; clicking off closes the bubble',()=>{
 assert.doesNotMatch(html,/id="messageActionClose"/);
 assert.ok(!app.includes('messageActionClose'));
 assert.match(app,/document\.addEventListener\('click',e=>\{const bubble=\$\('messageActionsBubble'\)/);
});
test('bubble reply prefills the sender mention and refuses a mention-only reply', () => {
  const app = require('node:fs').readFileSync(__dirname + '/app.js', 'utf8');
  const assert = require('node:assert/strict');
  assert.match(app, /const initial=readerReplyDraft\(''/);
  assert.match(app, /\{text:initial\.text,autoPrefix:initial\.autoPrefix,draftKey:messageKey\(message\)\}/);
  assert.match(app, /!readerHasReplyText\(original,input\.dataset\.replyPrefix\|\|''\)/);
});
