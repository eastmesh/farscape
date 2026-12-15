// A second Enter or tap on Send while the first send is still in flight must not send the message twice:
// the box empties as sending starts, and a send already in flight blocks another.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const js=fs.readFileSync(__dirname+'/app.js','utf8');
function harness(answer){
  const sent=[],els={};const el=id=>els[id]??={id,open:false,disabled:false,textContent:'',focus(){}};
  const ctx={live:true,drafts:{0:'hello mesh'},channel:()=>0,readerMessage:null,readerAutoMention:'',readerHasReplyText:()=>true,
    splitMessage:t=>[t],messageByteLimit:()=>160,sendProgress:()=>()=>{},packetDotsSending:()=>Object.assign(()=>{},{done(){}}),sendMessageParts:(destination,text)=>ctx.action('send',{destination,text}),syncComposer(){},refresh:async()=>{},$:el,
    action:(op,body)=>{sent.push(body.text);return answer();}};
  vm.createContext(ctx);
  vm.runInContext(js.slice(js.indexOf('let composerSending'),js.indexOf("$('playheadClock').onclick"))+';this.submit=$("composer").onsubmit;',ctx);
  return {ctx,sent,submit:()=>ctx.submit({preventDefault(){}})};
}
test('a second submit while sending does not send the message again',async()=>{
  let release;const h=harness(()=>new Promise(r=>release=r));
  const first=h.submit(),second=h.submit();await second;
  assert.deepEqual(h.sent,['hello mesh']);assert.equal(h.ctx.drafts[0],'','the box empties as sending starts');release();await first;
  assert.equal(h.ctx.drafts[0],'');
});
test('after a failed send the kept draft can be sent again',async()=>{
  let fail=true;const h=harness(async()=>{if(fail){fail=false;throw Error('Radio is not ready');}});
  await h.submit();assert.equal(h.ctx.drafts[0],'hello mesh');assert.equal(h.ctx.$('demoNotice').textContent,'Radio is not ready');
  await h.submit();assert.deepEqual(h.sent,['hello mesh','hello mesh']);assert.equal(h.ctx.drafts[0],'');
});
test('an unavailable conversation keeps its draft even on a form submit',async()=>{
  const h=harness(async()=>{});
  h.ctx.$('draft').disabled=true;
  await h.submit();
  assert.deepEqual(h.sent,[]);
  assert.equal(h.ctx.drafts[0],'hello mesh');
});
test('Send and New line follow the draft as the radio connects and disconnects',()=>{
  const elements={},newline={};
  const $=id=>elements[id]??={value:''};
  $('composer').querySelector=selector=>selector==='.newline-button'?newline:null;
  const ctx={$,contacts:new Map(),channel:()=>0,title:()=>'Public',drafts:[],live:true,
    document:{documentElement:{style:{setProperty(){}}}},trackColor(){},markMessageLength(){},
    syncMessageZoomReplyHint(){},syncByteNotice(){}};
  vm.runInNewContext(js.slice(js.indexOf('function syncComposer()'),js.indexOf('function selectTrack(')),ctx);
  for(const ready of [false,true,false]){
    ctx.radioReady=ready;
    ctx.syncComposer();
    for(const control of [$('draft'),$('demoMessageSend'),newline])assert.equal(control.disabled,!ready);
  }
});
