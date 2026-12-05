const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
test('message actions have no close button; clicking off closes the bubble',()=>{
 assert.doesNotMatch(html,/id="messageActionClose"/);
 assert.ok(!app.includes('messageActionClose'));
 assert.match(app,/document\.addEventListener\('click',e=>\{const bubble=\$\('messageActionsBubble'\)/);
});
test('bubble reply prefills the sender mention and refuses a mention-only reply', () => {
  const app = require('node:fs').readFileSync(__dirname + '/app.js', 'utf8');
  require('node:assert/strict').match(app, /const initialReply=readerReplyDraft\(''/);
  require('node:assert/strict').match(app, /!readerHasReplyText\(original,initialReply\.autoPrefix\)/);
});
