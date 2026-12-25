const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/index.html','utf8'),app=fs.readFileSync(__dirname+'/app.js','utf8'),keys=fs.readFileSync(__dirname+'/button-shortcuts.js','utf8');
test('header uses labelled icons without the timeline search bar',()=>{for(const [id,label] of [['chatTab','Chat'],['timelineTab','Timeline'],['mixerTab','Mixer'],['kindleTab','E-reader \\(Kindle\\) view'],['radioButton','Settings']]){assert.match(html,new RegExp(`<button[^>]*id="${id}"[^>]*aria-label="${label}"[^>]*>[\\s\\S]*?<svg`));}assert.doesNotMatch(html,/id="trackSearch"/);assert.doesNotMatch(app,/\$\('trackSearch'\)/);});
test('single-click selects the message rather than opening the reader',()=>{assert.match(app,/function selectTimelineMessage\(/);assert.match(app,/clickTimer=0;selectTimelineMessage\(b\.renderedMessage\);\},280\)/);});
test('floating and reply text bubbles have no send or close buttons',()=>{assert.doesNotMatch(html,/id="timelineComposeSend"|id="timelineComposeClose"/);assert.doesNotMatch(app,/id='messageReplySend'/);assert.match(keys,/handleComposerShortcut/);assert.match(html,/id="timelineComposeInput"[^>]*enterkeyhint="send"/i);});
test('the e-reader view sits with the Chat and Timeline buttons and opens its /eink copy',()=>{
  const nav=html.slice(html.indexOf('<nav aria-label="View"'),html.indexOf('</nav>',html.indexOf('<nav aria-label="View"')));
  assert.deepEqual([...nav.matchAll(/<button id="(\w+)"/g)].map(m=>m[1]),['chatTab','timelineTab','mixerTab','kindleTab','mixerEmergency','globalSearchButton','colorModeToggle']);
  assert.match(app,/\$\('kindleTab'\)\.onclick = \(\) => \{ location\.href = '\/eink'; \};/);
  // Styled with the other header buttons in every rule that lists them.
  assert.equal((html.match(/#timelineTab,/g)||[]).length,(html.match(/#timelineTab,#mixerTab,#kindleTab,/g)||[]).length);
});
test('touch screens get a new-line button beside each message box, since their keyboard key is Send',()=>{
  for(const id of ['draft','messageZoomReplyInput','timelineComposeInput'])assert.match(html,new RegExp(`id="${id}"[^>]*enterkeyhint="send"[^>]*></textarea><button class="newline-button" type="button" data-newline-for="${id}"`));
  assert.match(html,/\.newline-button\{display:none\}\n@media\(pointer:coarse\)\{\.newline-button\{display:inline-flex/);
  assert.match(app,/button\.addEventListener\('mousedown',e=>e\.preventDefault\(\)\);/,'pressing it keeps focus, and the keyboard, in the box');
  assert.match(app,/box\.setRangeText\('\\n',box\.selectionStart,box\.selectionEnd,'end'\);\n  box\.dispatchEvent\(new Event\('input',\{bubbles:true\}\)\);/);
});
