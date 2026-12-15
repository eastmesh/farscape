// The packet ruler sits at the top of the large writing and reply bubble: it shows how full the packet being typed is
// and has a marker to drag the packet margin. Settings → Messages turns it off, and a shortcut (Alt+R) toggles it.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
const shortcuts=require('./button-shortcuts.js');
test('the ruler is the first thing in the large bubble, and is redrawn with the text',()=>{
  assert.match(html,/<form id="messageZoomReply"[^>]*><div id="packetRuler" class="packet-ruler" aria-hidden="true" hidden><\/div><textarea id="messageZoomReplyInput"/);
  assert.match(app,/markMessageLength\(form,Number\(form\.dataset\.destination\),input\.value\);\n  renderPacketRuler\(\);/);
  assert.match(app,/const measure=zoomReplying && packetRulerShown\?messageLengthMeasure\(/,'hidden when turned off or no limit is known');
});
test('the ruler is a bar with a tick every 10 bytes: no caret or text labels',()=>{
  assert.match(app,/track\.append\(part\('packet-ruler-ticks'\),part\('packet-ruler-zone'\),part\('packet-ruler-fill'\)\);\n    ruler\.append\(track,part\('packet-ruler-handle'\)\);/);
  assert.match(app,/el\.ticks\.style\.backgroundSize=`\$\{10\/limit\*100\}% 100%`;/);
  assert.doesNotMatch(app+html,/packet-ruler-(caret|label|used|margin)/);
});
test('dragging the ruler does not swipe the bubble or take focus from its text',()=>{
  assert.match(app,/\$\('packetRuler'\)\.addEventListener\('pointerdown',e=>\{\n[^\n]*\n  e\.stopPropagation\(\);e\.preventDefault\(\);/);
  assert.match(app,/\$\('packetRuler'\)\.addEventListener\('mousedown',e=>e\.preventDefault\(\)\);/);
  assert.match(app,/\$\('packetRuler'\)\.addEventListener\('touchstart',e=>\{if\(e\.cancelable\)e\.preventDefault\(\);\},\{passive:false\}\);/);
});
test('the settings and their shortcut',()=>{
  assert.match(html,/<input id="packetMargin" type="range" min="5" max="60" step="1" value="15">/);
  assert.match(html,/<input id="packetRulerShown" type="checkbox" checked> Show the packet ruler above the large bubble/);
  assert.match(app,/'showBottomComposer',PACKET_MARGIN_STORAGE,'packetRulerShown',/,'both travel with profiles');
  assert.equal(shortcuts.defaults['reader:packetRuler'],'Alt+R');
  assert.equal(shortcuts.validateShortcut({},'reader:packetRuler','Alt+R'),'','no clash with the other big bubble keys');
  const src=fs.readFileSync(__dirname+'/button-shortcuts.js','utf8');
  assert.match(src,/effectiveBinding\(bindings,'reader:packetRuler'\) && \(shortcutMayActivate\(event\)\|\|\/\(\?:\^\|\\\+\)\(\?:Ctrl\|Alt\|Meta\)\\\+\/\.test\(chord\)\) && window\.togglePacketRuler\?\.\(\)/,'works while typing');
});
