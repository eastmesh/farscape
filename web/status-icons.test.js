const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
const app=fs.readFileSync(__dirname+'/app.js','utf8');

test('header shows a green or red connection dot instead of status text',()=>{
  assert.match(html,/<small id="connection"[^>]*data-state="disconnected"[^>]*><\/small>/);
  assert.match(html,/#connection\[data-state="connected"\][^{]*\{[^}]*background:#2ea043/);
  assert.match(html,/#connection\[data-state="disconnected"\][^{]*\{[^}]*background:#e5534b/);
  assert.match(app,/function setConnectionIndicator\(/);
  assert.doesNotMatch(app,/\$\('connection'\)\.textContent=/);
  assert.match(app,/setConnectionIndicator\(state\.connection/);
});

test('double-tap bubble uses return, two-page copy and star icons with accessible names',()=>{
  const copy=html.match(/<button id="messageActionCopy"[^>]*>[\s\S]*?<\/button>/)[0];
  const reply=html.match(/<button id="messageActionReply"[^>]*>[\s\S]*?<\/button>/)[0];
  const fav=html.match(/<button id="messageActionFavorite"[^>]*>[\s\S]*?<\/button>/)[0];
  for(const [b,label] of [[copy,'Copy'],[reply,'Reply'],[fav,'Favourite']]){
    assert.match(b,new RegExp(`aria-label="${label}"`));
    assert.match(b,/<svg/);
    assert.equal(b.replace(/<[^>]*>/g,'').trim(),'','no visible text label');
  }
  assert.match(copy,/<rect[^>]*x="9"[^>]*>/);
  assert.match(reply,/<path[^>]*d="[^"]*M4 9/);
  assert.match(fav,/<path[^>]*d="M12 3\.5/);
});

test('favourite icon state is conveyed by aria-pressed, not text',()=>{
  assert.match(app,/messageActionFavorite\.setAttribute\('aria-pressed',String\(favourite\)\)/);
  assert.doesNotMatch(app,/textContent=favourite\?`Unfavourite/);
  assert.doesNotMatch(app,/textContent=wasFavorite\?`Unfavourite/);
});
