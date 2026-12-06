const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
const fn=name=>{const start=app.indexOf(`function ${name}(`);let depth=0,i=app.indexOf('{',start);for(;i<app.length;i++){if(app[i]==='{')depth++;else if(app[i]==='}'&&--depth===0)break;}return app.slice(start,i+1);};

test('holding or right-clicking the playhead clock opens a jump-to-time box; a plain click still cycles precision',()=>{
 assert.match(html,/<form id="clockJump" class="clock-jump" hidden novalidate><label for="clockJumpInput">Jump to<\/label><input id="clockJumpInput" type="datetime-local" step="1">/);
 assert.match(app,/clockHoldTimer=setTimeout\(\(\)=>\{clockHoldTimer=0;clockHoldFired=true;openClockJump\(\);\},500\);/);
 assert.match(app,/\$\('playheadClock'\)\.addEventListener\('contextmenu',e=>\{e\.preventDefault\(\);/);
 assert.match(app,/\$\('playheadClock'\)\.onclick=\(\)=>\{ if\(clockHoldFired\)\{clockHoldFired=false;return;\}/,'the click ending a hold does not change precision');
 assert.match(html,/#playheadClock\{-webkit-touch-callout:none;/,'no callout or text selection while holding on touch screens');
});

test('the jump box round-trips local date and times and centres the timeline on the chosen time',()=>{
 const c={live:true};vm.createContext(c);vm.runInContext('const DEMO_CLOCK_BASE=Date.UTC(2000,0,1,14,0,0);'+fn('clockJumpValue')+fn('parseClockJumpValue'),c);
 const t=new Date(2026,11,6,14,5,9).getTime()/1000;
 assert.equal(c.clockJumpValue(t),'2026-12-06T14:05:09');
 assert.equal(c.parseClockJumpValue('2026-12-06T14:05:09'),t);
 assert.equal(c.parseClockJumpValue('2026-12-06T14:05'),t-9,'seconds are optional');
 assert.ok(Number.isNaN(c.parseClockJumpValue('')));
 c.live=false;assert.equal(c.clockJumpValue(103),'2000-01-01T14:01:43','demo times match the demo clock');
 assert.equal(c.parseClockJumpValue('2000-01-01T14:01:43'),103);
 const calls=[],j={span:600,start:0,playbackRunning:false,pausePlayback(){},setRulerPosition:x=>calls.push(x)};vm.createContext(j);vm.runInContext(fn('jumpToTime'),j);
 j.jumpToTime(t);assert.equal(j.start,t-300,'centred');assert.deepEqual(calls,[t],'cue and playhead move there');
});

test('message hover tooltips are drawn by the page in larger type',()=>{
 assert.match(html,/<div id="messageTooltip" class="message-tooltip" role="tooltip" hidden><\/div>/);
 assert.match(html,/\.message-tooltip\{[^}]*font-size:18px/);
 assert.doesNotMatch(app,/\bb\.title=group\.length|clip\.title=title/,'clips no longer set the native title');
 assert.match(app,/b\.dataset\.tip=group\.length>1\?/);assert.match(app,/if\(clip\.dataset\.tip!==title\) clip\.dataset\.tip=title;/);
 assert.match(app,/messageTooltipObserver\.observe\(clip,\{attributes:true,attributeFilter:\['data-tip'\]\}\)/,'an open tooltip follows live text changes');
 assert.match(app,/for\(const type of \['pointerdown','wheel','keydown'\]\)document\.addEventListener\(type,hideMessageTooltip/);
});
