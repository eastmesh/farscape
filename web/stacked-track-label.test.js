const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
test('emoji-and-name labels on tracks taller than one line put the name under the emoji when it fits',()=>{
 assert.match(app,/title\.classList\?\.add\('emoji-with-name'\);title\.append\(element\('span',name,'track-name'\)\)/);
 assert.match(app,/toggle\.classList\?\.add\('emoji-with-name'\);toggle\.append\(element\('span',group\.name,'track-group-name'\)\)/);
 const fit=app.slice(app.indexOf('function fitAutoTrackEmojis('),app.indexOf('function refitAutoTrackEmojis('));
 assert.match(fit,/if\(stacking && !compact && name && label\.classList\.contains\('emoji-with-name'\)\)/);
 assert.match(fit,/if\(height-below>=nameHeight\)\{stacked=true;height-=below;\}\s*else label\.classList\.remove\('stacked-track-label'\);/);
 assert.match(html,/:not\(\.compact-track-row\) \.track-header \.name\.has-track-emoji\.stacked-track-label\{[^}]*flex-direction:column/);
});
test('emojis are fitted to the row, not to a header the label has stretched past it',()=>{
 const fit=app.slice(app.indexOf('function fitAutoTrackEmojis('),app.indexOf('function refitAutoTrackEmojis('));
 assert.match(fit,/headerLimit=Math\.min\(header\.clientHeight,header\.parentElement\.clientHeight\|\|header\.clientHeight\)/);
 assert.match(fit,/header\.scrollHeight-headerLimit/);
});
