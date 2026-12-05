const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');

test('floating timeline logo sits beneath message bubbles and only shows with the header collapsed',()=>{
 const rule=html.match(/#board \.timeline-logo\{[^}]*\}/)?.[0]||'';
 assert.match(rule,/z-index:-1/,'logo paints below bubbles inside each lane');
 assert.match(rule,/pointer-events:none/,'logo never intercepts taps on the timeline');
 assert.match(html,/body:not\(\.header-collapsed\) #board \.timeline-logo\{display:none\}/);
 assert.match(html,/\.timeline-logo-wordmark\{[^}]*farscape-wordmark\.png/);assert.doesNotMatch(html+app,/timeline-logo-icon/,'watermark is the wordmark only');
 const collapse=app.slice(app.indexOf('function setHeaderCollapsed('),app.indexOf("$('collapseHeader').onclick"));
 assert.match(collapse,/scheduleTimelineLogo\(\)/,'collapsing or expanding the header updates the logo');
 const sync=app.slice(app.indexOf('function syncTimelineLogo('),app.indexOf('function setHeaderCollapsed('));
 assert.match(sync,/header-collapsed/);assert.match(sync,/mode!=='timeline'/);assert.match(sync,/aria-hidden/);
 assert.match(app,/board\.addEventListener\('scroll',scheduleTimelineLogo/);
});
