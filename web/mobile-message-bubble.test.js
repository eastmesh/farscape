const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/app.js','utf8');
test('mobile message inspection opens an inline bubble instead of the full-page reader',()=>{
 const code=source.slice(source.indexOf('function openMessageReader(message) {'),source.indexOf('function navigateMessageReader('));
 let modal=0,bubble=0;const reader={open:false,showModal(){modal++}},message=[7,123,'Maya','Hello',55];
 const ctx={window:{matchMedia:()=>({matches:true})},showMobileMessageBubble(m){assert.equal(m,message);bubble++},$:id=>id==='reader'?reader:{querySelectorAll:()=>[]},selectTrack(){},renderMessageReader(){},syncReaderViewport(){},selected:null,readerMessage:null,readerAutoMention:'',start:0};
 vm.createContext(ctx);vm.runInContext(code,ctx);ctx.openMessageReader(message);assert.equal(bubble,1);assert.equal(modal,0);
});
test('mobile inspector displays message with Copy and Reply underneath',()=>{
 const section=source.slice(source.indexOf('let actionBubbleMessage='),source.indexOf('messageActionCopy.onclick='));
 function el(tag,text,cls){return {tag,textContent:text,className:cls,children:[],append(...c){this.children.push(...c)},addEventListener(){},setAttribute(k,v){this[k]=v}}}
 const message=[7,123,'Maya','Hello',55],clip={messages:[message],visibleMessages:[message],getBoundingClientRect:()=>({left:50,bottom:100})},bubble=el('div','','');bubble.style={};bubble.classList={toggle(){}};bubble.replaceChildren=function(...c){this.children=c};bubble.offsetWidth=250;bubble.offsetHeight=100;
 const copy=el('button','Copy'),reply=el('button','Reply'),favorite=el('button','Favourite'),close=el('button','Close');const doc={addEventListener(){},createTextNode:text=>el('#text',text)};
 const ctx={window:{matchMedia:()=>({matches:true}),innerWidth:390,innerHeight:844,scrollX:0,scrollY:0},document:doc,element:el,renderInviteText(target,text){target.append(doc.createTextNode(text))},styleTimelineComposer(){},$:id=>({messageActionsBubble:bubble,messageActionCopy:copy,messageActionReply:reply,messageActionFavorite:favorite,messageActionClose:close,board:{querySelectorAll:()=>[clip]}}[id]),Math,trackKind:()=>'channel',trackKey:(k,id)=>`${k}:${id}`,trackInk:()=>'#111111',isFavoriteMessage:()=>false,favoriteMarker:()=>null,favoriteEmoji:'⭐',mode:'timeline',toggleFavoriteMessage:()=>true,timeline(){},chat(){},showMessageActionsBubble(){}};
 vm.createContext(ctx);vm.runInContext(section,ctx);ctx.showMobileMessageBubble(message);
 assert.equal(bubble.hidden,false);assert.ok(bubble.children[0].children.some(c=>c.textContent==='Hello'));assert.ok(bubble.children[1].children.includes(copy));assert.ok(bubble.children[1].children.includes(reply));assert.ok(bubble.children[1].children.includes(favorite));assert.ok(!bubble.children[1].children.includes(close));
});
