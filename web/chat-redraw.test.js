import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const code=app.slice(app.indexOf('function firstUnreadIndex('),app.indexOf('function chatUnreadCount('))+app.slice(app.indexOf('let chatShownKeys='),app.indexOf('let chatScrollQueued'));
class El {
 constructor(tag,text='',cls=''){this.tag=tag;this.text=text;this.className=cls;this.children=[];this.parent=null;this.dataset={};this.style={setProperty:(k,v)=>{this.style[k]=v;}};this.classList={add:c=>{this.className+=` ${c}`;}};El.made++;}
 get textContent(){return this.text+this.children.map(c=>c.textContent??String(c)).join('');} set textContent(v){this.text=v;this.children=[];El.writes++;}
 get childElementCount(){return this.children.length;} get firstElementChild(){return this.children[0]??null;}
 get nextElementSibling(){const all=this.parent.children;return all[all.indexOf(this)+1]??null;}
 setAttribute(){} remove(){const all=this.parent.children;all.splice(all.indexOf(this),1);this.parent=null;El.writes++;}
 append(...els){for(const el of els){if(el instanceof El)el.parent=this;this.children.push(el);El.writes++;}}
 insertBefore(el,next){if(el.parent)el.remove();el.parent=this;this.children.splice(next?this.children.indexOf(next):this.children.length,0,el);El.writes++;}
 replaceChildren(...els){this.children=[];this.append(...els);}
 querySelector(){return this.children.find(c=>c.className==='unread-divider')??null;}
}
function harness(){
 const log=new El('div'),calls=[],title=new El('b');
 const ctx={log,calls,messages:[],record:{scroll:{bottom:true}},open:0,favourites:new Set(),chatDividerKey:null,chatShown:null,chatBubbleColors:true,chatArrivalAnimation:true,favoriteEmoji:'★',contacts:new Map(),contactPreferenceIds:new Map(),
  $:id=>id==='messages'?log:title,element:(...a)=>new El(...a),document:{createTextNode:t=>({textContent:t})},channel:()=>ctx.open,title:()=>'#mesh',trackMessages:()=>ctx.messages,chatRecord:()=>ctx.record,
  stableMessageKey:m=>`k${m[4]}`,isOutgoingMessage:m=>m[7]===true,isFavoriteMessage:m=>ctx.favourites.has(m[4]),clock:t=>`t${t}`,dmDelivery:s=>s==='Failed'?'Failed':'',canRetryMessage:m=>m[5]==='Failed',
  senderTrackEmoji:()=>'',companionIdsByName:()=>new Map(),setSenderBubbleColor:(style,kind,m)=>style.setProperty('--bubble-color',m[2]),trackColor:()=>'#123',trackInk:()=>'#fff',trackChosenEmoji:()=>'',nameBesideTrackEmoji:(k,i,n)=>n,
  renderInviteText:(el,text)=>{el.textContent=text;},restoreChatScroll:(l,position,divider)=>calls.push(['restore',position,divider?.textContent]),syncComposer:()=>calls.push(['composer'])};
 for(const name of ['sidebar','saveChatScroll','renderChatMute','renderChatFavourite','renderChatRegion','markVisibleChatRead','syncChatJumpBottom','renderChatSide'])ctx[name]=()=>{};
 runInNewContext(code,ctx);
 return {ctx,log,draw(){calls.length=0;El.made=El.writes=0;ctx.chat();const made=El.made;return {made,restored:calls.some(c=>c[0]==='restore'),shown:log.children.map(c=>c.className==='unread-divider'?c.textContent:c.dataset.key).join(' ')};}};
}
const m=(id,text='hi',extra=[])=>[0,id,'Maya',text,id,...extra];
test('a redraw with nothing new leaves the log alone',()=>{
 const h=harness();h.ctx.messages=[m(1),m(2)];
 assert.equal(h.draw().shown,'k1 k2');
 h.ctx.messages=[m(1),m(2)];const again=h.draw();
 assert.equal(again.made,0);assert.equal(again.restored,false);
});
test('a full conversation drops its oldest message without drawing the rest again',()=>{
 const h=harness();h.ctx.messages=[m(1),m(2),m(3)];h.draw();const [,two,three]=h.log.children;
 h.ctx.messages=[m(2),m(3),m(4)];const after=h.draw();
 assert.equal(after.shown,'k2 k3 k4');assert.equal(after.made,4,'one message: its box, author, time and text');
 assert.equal(h.log.children[0],two);assert.equal(h.log.children[1],three);
 assert.equal(after.restored,true,'what is being read stays where it is');
 assert.match(h.log.children[2].className,/arrived/);assert.doesNotMatch(two.className,/arrived/);
});
test('a message that changes is drawn again in its place, and older ones go in where they belong',()=>{
 const h=harness();h.ctx.messages=[m(2),m(3,'mine',['Sent',undefined,true]),m(4)];h.draw();const [two,,four]=h.log.children;
 h.ctx.messages=[m(1),m(2),m(3,'mine',['Failed',undefined,true]),m(4)];assert.equal(h.draw().shown,'k1 k2 k3 k4');
 assert.equal(h.log.children[1],two);assert.equal(h.log.children[3],four);
 assert.match(h.log.children[2].textContent,/Failed Retry/);
 h.ctx.favourites.add(4);h.draw();assert.match(h.log.children[3].textContent,/★/);
});
test('a kept message carries the newest copy of what it shows',()=>{
 const h=harness();h.ctx.messages=[m(1)];h.draw();const copy=m(1);h.ctx.messages=[copy];h.draw();assert.equal(h.log.children[0].message,copy);
});
test('the unread line stays in place and counts arrivals',()=>{
 const h=harness();h.ctx.record={read:{key:'k1',time:1},scroll:{bottom:false}};h.ctx.messages=[m(1),m(2)];
 assert.equal(h.draw().shown,'k1 1 unread message k2');
 h.ctx.messages=[m(1),m(2),m(3)];assert.equal(h.draw().shown,'k1 2 unread messages k2 k3');
});
test('opening another chat draws it afresh, with the composer settled before its scroll position is set',()=>{
 const h=harness();h.ctx.messages=[m(1)];h.draw();const one=h.log.children[0];
 h.ctx.open=1;h.draw();assert.notEqual(h.log.children[0],one);
 assert.deepEqual(h.ctx.calls.map(c=>c[0]),['composer','restore']);
});
