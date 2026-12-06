const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
const code=app.slice(app.indexOf("const TRACK_LAYOUT_FORMAT="),app.indexOf("$('trackLayoutExport').onclick"));
const consts="const TRACK_COLOR_STORAGE='c',HIDDEN_TRACKS_STORAGE='h',TRACK_ORDER_STORAGE='o',TRACK_HEIGHT_LINES_STORAGE='l',TRACK_HEIGHT_OVERRIDES_STORAGE='ho',ADDED_TRACKS_STORAGE='a',TRACK_GROUPS_STORAGE='g',TRACK_GROUP_ASSIGNMENTS_STORAGE='ga',COLLAPSED_TRACK_GROUPS_STORAGE='cg',COLLAPSED_GROUP_MESSAGES_STORAGE='cm';";
function storage(entries={}){const m=new Map(Object.entries(entries));return {m,getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};}
function load(){const ctx={localStorage:storage()};vm.createContext(ctx);vm.runInContext(consts+code+';this.api={trackLayoutExport,parseTrackLayout,applyTrackLayout,TRACK_LAYOUT_KEYS,sanitizeTrackLayoutEmojis};',ctx);return ctx.api;}

test('export collects only layout settings and import round-trips them',()=>{
 const api=load(),source=storage({c:'{"channel:0":"#123456"}',o:'["channel:1","channel:0"]',g:'[]',compactTrackColumn:'on',themeStyle:'leaf'});
 const file=JSON.stringify(api.trackLayoutExport(source));
 const parsed=JSON.parse(file);assert.equal(parsed.format,'farscape-track-layout');assert.equal(parsed.version,1);
 assert.deepEqual(Object.keys(parsed.settings).sort(),['c','compactTrackColumn','g','o'],'unrelated settings are not exported');
 const target=storage({c:'{}',h:'["channel:2"]',themeStyle:'modern'});
 api.applyTrackLayout(api.parseTrackLayout(file).settings,target);
 assert.equal(target.getItem('c'),'{"channel:0":"#123456"}');assert.equal(target.getItem('o'),'["channel:1","channel:0"]');
 assert.equal(target.getItem('h'),null,'layout settings missing from the file return to their defaults');
 assert.equal(target.getItem('themeStyle'),'modern','other settings are untouched');
});

test('import rejects files that are not track layouts and ignores unknown keys',()=>{
 const api=load();
 assert.throws(()=>api.parseTrackLayout('nope'),/not valid JSON/);
 assert.throws(()=>api.parseTrackLayout('{"format":"other","version":1,"settings":{}}'),/not a Farscape track layout/);
 assert.throws(()=>api.parseTrackLayout('{"format":"farscape-track-layout","version":2,"settings":{}}'),/not a Farscape track layout/);
 const {settings,emojis}=api.parseTrackLayout(JSON.stringify({format:'farscape-track-layout',version:1,settings:{c:'{}',o:5,themeStyle:'x'}}));
 assert.deepEqual({...settings},{c:'{}'});assert.equal(emojis,null,'older files without emojis leave emojis alone');
});

test('Groups settings offer export and import, and an import reload does not save over it',()=>{
 for(const id of ['trackLayoutExport','trackLayoutImport','trackLayoutStatus'])assert.ok(html.includes(`id="${id}"`),id);
 assert.match(html,/<input id="trackLayoutFile" type="file" accept="application\/json,\.json" hidden>/);
 assert.match(app,/window\.addEventListener\('beforeunload',\(\)=>\{if\(trackLayoutImportReloading\)return;/);
});

test('emojis are exported by stable key and imported without sounds',()=>{
 const api=load();
 const layout=api.trackLayoutExport(storage(),{abc:' 📡 ','dm:xyz':'🛰️',blank:'',bad:5,long:'x'.repeat(30)});
 assert.deepEqual({...layout.emojis},{abc:'📡','dm:xyz':'🛰️'});
 const parsed=api.parseTrackLayout(JSON.stringify(layout));assert.deepEqual({...parsed.emojis},{abc:'📡','dm:xyz':'🛰️'});
 assert.doesNotMatch(JSON.stringify(layout),/blob|sound/i,'sounds are not exported');
 const apply=app.slice(app.indexOf('async function applyTrackLayoutEmojis'),app.indexOf("$('trackLayoutExport').onclick"));
 assert.match(apply,/saveRecord\(key,record\.revision,\{blob:record\.blob\|\|null,mode:record\.mode,emoji:wanted\},record\.legacyKey\)/,'each record keeps its sound and only the emoji changes');
});
