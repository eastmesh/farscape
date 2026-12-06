import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
function load(name,extra={}) {
 const match=app.match(new RegExp(`function ${name}\\([^]*?\\n\\}`));
 assert.ok(match,`${name} must exist`);
 const context={...extra};runInNewContext(match[0],context);return context[name];
}
test('message reader is a dialog with scoped navigation and a shared reply host',()=>{
 assert.match(html,/<dialog id="reader"/);
 for(const id of ['readerPrevious','readerNext','readerComposer','readerMessageArea','copyMessage','reply','close']) assert.match(html,new RegExp(`id="${id}"`));
 assert.match(app,/moveComposerTo\(\$\('readerComposer'\)\)/);
 assert.match(app,/longPressTimer/);
 assert.match(app,/navigator\.clipboard/);
 assert.match(app,/touchDoubleTapTimer/);
 assert.match(app,/pointerType==='touch'/);
});
test('reader navigation stays in the selected channel and respects boundaries',()=>{
 const adjacent=load('readerAdjacentMessage');
 const a=[1,20,'A','a',10],b=[1,20,'B','b',11],c=[1,30,'C','c',12],other=[2,21,'X','x',13];
 const rows=[c,other,b,a];
 assert.equal(adjacent(rows,b,-1),a);assert.equal(adjacent(rows,b,1),c);
 assert.equal(adjacent(rows,a,-1),null);assert.equal(adjacent(rows,c,1),null);
 assert.equal(adjacent(rows,[...b],1),c);
});
test('polling leaves a focused composer in place when its host has not changed',()=>{
 let calls=0;const host={append(node){calls++;node.parentElement=this}};
 const nodes={composer:{parentElement:host},demoNotice:{parentElement:host}};
 const move=load('moveComposerTo',{$:id=>nodes[id]});
 move(host);assert.equal(calls,0);
 const other={append:host.append};move(other);assert.equal(calls,2);
});
test('mobile reader follows the visible viewport for on-screen keyboards',()=>{
 assert.match(app,/function syncReaderViewport\(/);
 assert.match(app,/visualViewport/);
 assert.match(html,/--reader-visible-height/);
});
test('horizontal swipes navigate without hijacking vertical scrolling',()=>{
 const direction=load('readerSwipeDirection');
 assert.equal(direction(-90,10),1);assert.equal(direction(90,10),-1);
 assert.equal(direction(40,0),0);assert.equal(direction(-90,100),0);
});
test('an automatic mention alone is not a sendable reply',()=>{
 const hasText=load('readerHasReplyText');
 assert.equal(hasText('@[Maya] ','@[Maya] '),false);
 assert.equal(hasText('@[Maya]   ','@[Maya] '),false);
 assert.equal(hasText('@[Maya] hello','@[Maya] '),true);
 assert.equal(hasText('hello',''),true);
});
test('channel reply mentions the sender without losing draft; DM reply stays private',()=>{
 const reply=load('readerReplyDraft');
 assert.deepEqual({...reply('hello','','Maya','channel',false)},{text:'@[Maya] hello',autoPrefix:'@[Maya] '});
 assert.deepEqual({...reply('@[Maya] hello','@[Maya] ','Lee','channel',false)},{text:'@[Lee] hello',autoPrefix:'@[Lee] '});
 assert.deepEqual({...reply('hello','','Maya','dm',false)},{text:'hello',autoPrefix:''});
 assert.deepEqual({...reply('hello','','You','channel',true)},{text:'hello',autoPrefix:''});
});
test('double-clicking a timeline message enlarges it into a large swipeable bubble scoped to its channel',()=>{
 for(const id of ['messageZoomDialog','messageZoomBubble','messageZoomBody','messageZoomPrevious','messageZoomNext']) assert.match(html,new RegExp(`id="${id}"`));
 assert.equal((app.match(/if\(doubleClickEnabled\)\{[^\n]*?openMessageZoom\(b\.renderedMessage\);/g)||[]).length,2,'dblclick and the second click both open the enlarged bubble');
 assert.doesNotMatch(app.slice(app.indexOf("b.addEventListener('dblclick'"),app.indexOf('orderedClips.push(b);')),/showMessageActionsBubble|openMessageReader/,'double-click no longer opens the actions bubble or reader');
 assert.doesNotMatch(html+app,/messageActionEnlarge/,'the actions bubble has no Enlarge button');
 assert.match(app,/const buttons=\[messageActionCopy,messageActionReply,messageActionFavorite\];/);
 const nav=app.slice(app.indexOf('function navigateMessageZoom('),app.indexOf('function closeMessageZoom('));
 assert.match(nav,/readerAdjacentMessage\(data,zoomMessage,direction\)/);
 assert.match(app,/readerSwipeDirection\(e\.clientX-zoomSwipe\.x,e\.clientY-zoomSwipe\.y\)/);
 assert.match(html,/\.message-zoom-bubble p\{[^}]*font-size:clamp\(/);
 const position=load('messageZoomPosition');
 const news='NEWS\n\nROGUE REPEATER UPDATE 🚨 \n\nBreaking news! One of the prime suspects in the case of the Rogue Repeater has been switched';
 const a=[1,20,'A','a',10],b=[1,20,'Reporter',news,11],c=[1,30,'C','c',12],other=[2,21,'X','x',13];
 assert.equal(position([c,other,b,a],b),'2 of 3');
 assert.equal(load('readerAdjacentMessage')([c,other,b,a],b,1),c);assert.equal(position([c,other,b,a],other),'1 of 1');
});
test('enlarged message arrows are a saved option and press-and-hold opens the actions without Enlarge',()=>{
 assert.match(html,/id="zoomArrowsEnabled" type="checkbox" checked/);
 assert.match(app,/zoomArrowsEnabled=localStorage\.getItem\('zoomArrowsEnabled'\)!=='off'/);
 assert.match(html,/\.message-zoom\.no-arrows \.message-zoom-stage>button\{display:none!important\}/);
 assert.match(app,/classList\.toggle\('no-arrows',!zoomArrowsEnabled\)/);
 assert.match(app,/zoomHoldTimer=window\.setTimeout\(\(\)=>\{[^}]*showMessageZoomActions\(\);\},500\)/);
 assert.match(app,/messageZoomBubble'\)\.addEventListener\('contextmenu'/);
 const show=app.slice(app.indexOf('function showMessageActionsBubble('),app.indexOf('messageActionFavorite.onclick='));
 assert.match(show,/inZoom=zoom\.open,host=inZoom\?zoom:messageActionsHome/);
 const reply=app.slice(app.indexOf('messageActionReply.onclick='));
 assert.match(reply,/if\(\$\('messageZoomDialog'\)\.open\)closeMessageZoom\(\);\n  openTimelineComposer/);
});
test('the enlarged message has no header, backdrop or hint, and a click off the bubble closes it',()=>{
 const dialog=html.slice(html.indexOf('<dialog id="messageZoomDialog"'),html.indexOf('</dialog>',html.indexOf('<dialog id="messageZoomDialog"')));
 assert.doesNotMatch(dialog,/<header|messageZoomClose|messageZoomChannel|message-zoom-hint/);
 assert.match(html,/\.message-zoom::backdrop\{background:transparent\}/);
 assert.match(html,/#messageZoomDialog\.message-zoom\{background:transparent!important;/,'themes cannot paint a background behind it');
 assert.match(app,/e\.target===\$\('messageZoomDialog'\)\|\|e\.target\.classList\.contains\('message-zoom-stage'\)\)closeMessageZoom\(\)/);
 assert.match(app,/\$\('messageZoomDialog'\)\.setAttribute\('aria-label',/);
});
