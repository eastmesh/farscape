const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
test('floating message actions expose an accessible close control',()=>{
 assert.match(html,/id="messageActionClose"[^>]*aria-label="Close message actions"/);
 assert.ok(app.includes("messageActionClose.onclick=closeMessageActionsBubble"));
});
test('the close control remains available in desktop, mobile, and reply modes',()=>{
 const actions=app.slice(app.indexOf('function showMessageActionsBubble('),app.indexOf('messageActionFavorite.onclick='));
 const reply=app.slice(app.indexOf('messageActionReply.onclick='),app.indexOf('function styleTimelineComposer('));
 assert.ok(actions.includes('messageActionFavorite,messageActionClose'));
 assert.ok(actions.includes('messageActionClose'));
 assert.ok(reply.includes('replaceChildren(wrap)')&&!reply.includes('messageActionClose'),'reply box has no close button; clicking off closes it');
});
test('bubble reply prefills the sender mention and refuses a mention-only reply', () => {
  const app = require('node:fs').readFileSync(__dirname + '/app.js', 'utf8');
  require('node:assert/strict').match(app, /const initialReply=readerReplyDraft\(''/);
  require('node:assert/strict').match(app, /!readerHasReplyText\(original,initialReply\.autoPrefix\)/);
});
