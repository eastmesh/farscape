const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/app.js','utf8');

test('action popup takes the channel track colour and a readable ink',()=>{
  const code=source.slice(source.indexOf('function styleMessageActionsForTrack('),source.indexOf('function showMessageActionsBubble('));
  assert.ok(code.length>0,'helper exists');
  function el(){return {style:{setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}},dataset:{}}}
  const row=el();row.dataset.trackKey='channel:3';row.style.getPropertyValue=()=>'#ff8800';
  const bubble=el();
  const ctx={$:id=>({board:{querySelectorAll:()=>[row]}})[id],trackKind:()=> 'channel',trackKey:(k,id)=>`${k}:${id}`,trackInk:()=>'#111111',document:{}};
  vm.createContext(ctx);vm.runInContext(code,ctx);
  ctx.styleMessageActionsForTrack([3,1,'Sam','hi',9],bubble);
  assert.equal(bubble.style.background,'#ff8800');
  assert.equal(bubble.style.color,'#111111');
  assert.equal(bubble.style['border-color'],'#ff8800');
});

test('action popup is styled from its channel after the reset and before it is positioned',()=>{
  const body=source.slice(source.indexOf('function showMessageActionsBubble('),source.indexOf('messageActionFavorite.onclick='));
  const reset=body.indexOf("bubble.style.cssText=''");
  const styled=body.indexOf('styleMessageActionsForTrack(message,bubble)');
  const positioned=body.indexOf('bubble.style.left=');
  assert.ok(reset>=0 && styled>reset && positioned>styled,'track colour applied after reset, before positioning');
});

test('reply text inherits the composer colour instead of the theme input colour',()=>{
  const fs=require('node:fs'),html=fs.readFileSync(__dirname+'/index.html','utf8');
  const rule=html.match(/\.timeline-compose-bubble textarea\{[^}]*\}/);
  assert.ok(rule,'composer textarea rule exists');
  assert.match(rule[0],/color:inherit/);assert.match(rule[0],/background:transparent/);
});

test('action popup icons take their ink from the background painted behind each button',()=>{
  const code=source.slice(source.indexOf('let colorProbe=null;'),source.indexOf('function styleMessageActionsForTrack('))+
    source.slice(source.indexOf('function readableInk('),source.indexOf('function trackInk('));
  const colours={'rgb(39, 39, 39)':[39,39,39,255],'rgb(121, 189, 242)':[121,189,242,255],'rgba(0, 0, 0, 0)':[0,0,0,0],'rgb(255, 250, 240)':[255,250,240,255]};
  const probe={fillStyle:'',clearRect(){},fillRect(){},getImageData(){return {data:colours[this.fillStyle]}}};
  const node=(bg,parent=null,kids=[])=>({nodeType:1,bg,parentElement:parent,style:{setProperty(k,v){this[k]=v}},querySelectorAll:()=>kids});
  const ctx={document:{createElement:()=>({getContext:()=>probe})},getComputedStyle:n=>({backgroundColor:n.bg})};
  vm.createContext(ctx);vm.runInContext(code,ctx);
  // A light track-coloured bubble with dark theme buttons: the icons sit on the dark button, so they get light ink.
  const bubble=node('rgb(121, 189, 242)'),dark=node('rgb(39, 39, 39)',bubble),clear=node('rgba(0, 0, 0, 0)',bubble);
  bubble.querySelectorAll=()=>[dark,clear];
  ctx.inkMessageActionsByBackground(bubble);
  assert.equal(dark.style.color,'#fff');
  assert.equal(clear.style.color,'#111','a transparent button reads against the bubble behind it');
  assert.equal(bubble.style.color,'#111');
  const light=node('rgb(255, 250, 240)',node('rgb(39, 39, 39)'));light.querySelectorAll=()=>[];
  ctx.inkMessageActionsByBackground(light);assert.equal(light.style.color,'#111');
});

test('action popup inks its icons once it is styled and shown',()=>{
  const body=source.slice(source.indexOf('function showMessageActionsBubble('),source.indexOf('messageActionFavorite.onclick='));
  const shown=body.indexOf('bubble.hidden=false'),inked=body.indexOf('inkMessageActionsByBackground(bubble)');
  assert.ok(shown>=0&&inked>shown,'ink computed after the bubble is visible');
});
