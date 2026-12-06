const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
const storeCode=app.slice(app.indexOf("const TRACK_GROUPS_STORAGE="),app.indexOf("try {\n  const saved=localStorage.getItem(TRACK_HEIGHT_LINES_STORAGE)"));
function load(values=new Map()){
 const localStorage={getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,v)};
 const ctx={localStorage,values,timeline(){},refreshPlaybackQueue(){},$:()=>({querySelector:()=>null})};
 vm.createContext(ctx);vm.runInContext(storeCode+';this.state=()=>({trackGroups,trackGroupAssignments,collapsedTrackGroups});',ctx);return ctx;
}
const order=units=>[...units].map(u=>u.group?`${u.group}[${u.items.join(',')}]`:u.items[0]);

test('groups sit at their first member and keep member order',()=>{
 const {timelineTrackUnits}=load(),groups={b:'g',d:'g'};
 assert.deepEqual(order(timelineTrackUnits(['a','b','c','d','e'],k=>groups[k]||null)),['a','g[b,d]','c','e']);
});

test('tracks move within their group, ungrouped tracks and groups move past whole units',()=>{
 const {moveTimelineUnit}=load(),groups={b:'g',d:'g'},of=k=>groups[k]||null,keys=['a','b','c','d','e'];
 assert.deepEqual([...moveTimelineUnit(keys,of,'d',-1)],['a','d','b','c','e']);
 assert.equal(moveTimelineUnit(keys,of,'b',-1),null,'a grouped track cannot leave its group');
 assert.deepEqual([...moveTimelineUnit(keys,of,'a',1)],['b','d','a','c','e']);
 assert.deepEqual([...moveTimelineUnit(keys,of,'c',-1)],['a','c','b','d','e']);
 assert.deepEqual([...moveTimelineUnit(keys,of,'group:g',1)],['a','c','b','d','e']);
 assert.equal(moveTimelineUnit(keys,of,'e',1),null);
});

test('groups, assignments and collapsed state persist and drop invalid data',()=>{
 const values=new Map();let ctx=load(values);
 const g=ctx.createTrackGroup('  Local nets  ','📡');ctx.setTrackGroup('channel:2',g.id);ctx.setTrackGroup('dm:4',g.id);ctx.toggleTrackGroupCollapsed(g.id);
 ctx=load(values);let s=ctx.state();
 assert.equal(s.trackGroups[0].name,'Local nets');assert.equal(s.trackGroups[0].emoji,'📡');
 assert.equal(ctx.trackGroupOf('channel:2'),g.id);assert.ok(s.collapsedTrackGroups.has(g.id));
 ctx.updateTrackGroup(g.id,{emoji:'🛰️',name:''});assert.equal(ctx.trackGroupById(g.id).name,'Local nets');assert.equal(ctx.trackGroupById(g.id).emoji,'🛰️');
 ctx.deleteTrackGroup(g.id);ctx=load(values);s=ctx.state();
 assert.equal(s.trackGroups.length,0);assert.equal(ctx.trackGroupOf('channel:2'),null);assert.equal(s.collapsedTrackGroups.size,0);
 values.set('farscape.track-groups.v1','[{"id":"ok1","name":"A"},{"id":"bad id","name":"B"},{"id":"ok1","name":"dup"}]');
 values.set('farscape.track-group-assignments.v1','{"channel:1":"ok1","channel:2":"missing","nonsense":"ok1"}');
 s=load(values).state();assert.deepEqual([...s.trackGroups.map(g=>g.id)],['ok1']);assert.deepEqual({...s.trackGroupAssignments},{'channel:1':'ok1'});
});

test('palette dialog offers none, existing and new groups; settings has a Groups page',()=>{
 assert.match(html,/<select id="channelSettingsGroup"><option value="">None<\/option><option value="__new">New group…<\/option><\/select>/);
 for(const id of ['channelSettingsNewGroupName','channelSettingsNewGroupEmoji','channelSettingsNewGroupCreate','trackGroupName','trackGroupEmoji','trackGroupAdd','trackGroupList'])assert.ok(html.includes(`id="${id}"`),id);
 assert.match(html,/data-settings-tab="groups"/);assert.match(html,/data-settings-page="groups"/);
 assert.match(app,/new Option\('None',''\),\.\.\.trackGroups\.map/);assert.match(app,/prepareChannelSettingsGroup\(kind,i\)/);
});

test('timeline renders each group bar before its tracks and skips collapsed tracks',()=>{
 assert.match(app,/if\(unit\.group\) displayRows\.push\(\{groupBar:unit\.group,items:unit\.items\}\);/);
 assert.match(app,/if\(!unit\.group \|\| !collapsedTrackGroups\.has\(unit\.group\)\)/);
 assert.match(app,/for\(const entry of displayRows\) \{\n    if\(entry\.groupBar\) \{\n      const bar=groupRow\(entry\.groupBar,entry\.items\);/);
});

test('groups keep a colour that can be set on creation and edited later',()=>{
 const values=new Map();let ctx=load(values);
 const g=ctx.createTrackGroup('Nets','','#AABBCC');assert.equal(g.color,'#aabbcc');
 assert.equal(ctx.createTrackGroup('Plain').color,'','no colour means the bar follows its first track');
 ctx.updateTrackGroup(g.id,{color:'#112233'});ctx=load(values);assert.equal(ctx.trackGroupById(g.id).color,'#112233');
 ctx.updateTrackGroup(g.id,{color:'red'});assert.equal(ctx.trackGroupById(g.id).color,'','invalid colours are dropped');
 values.set('farscape.track-groups.v1','[{"id":"a","name":"A","color":"#123456"},{"id":"b","name":"B","color":"url(x)"},{"id":"c","name":"C"}]');
 assert.deepEqual([...load(values).state().trackGroups.map(g=>g.color)],['#123456','','']);
 for(const id of ['trackGroupColor','channelSettingsNewGroupColor'])assert.match(html,new RegExp(`id="${id}" type="color"`),id);
 assert.match(app,/const color=group\.color\|\|trackColor\(items\[0\]\.kind,items\[0\]\.id\);/);
 assert.match(app,/updateTrackGroup\(group\.id,\{color:color\.value\}\)/);
});

test('collapsed group bars can show their tracks\' messages',()=>{
 const values=new Map();let ctx=load(values);
 assert.equal(vm.runInContext('showCollapsedGroupMessages',ctx),false,'off by default');
 ctx.setShowCollapsedGroupMessages(true);assert.equal(values.get('farscape.collapsed-group-messages.v1'),'on');
 ctx=load(values);assert.equal(vm.runInContext('showCollapsedGroupMessages',ctx),true);
 assert.match(html,/<input id="showCollapsedGroupMessages" type="checkbox"> Show messages in collapsed group bars/);
 assert.match(app,/if\(!collapsed \|\| !showCollapsedGroupMessages\) return null;/);
 assert.match(app,/trackRows\.push\(\{lane:bar,i:null,kind:null,trackIds:entry\.items\.map\(t=>t\.id\),rowHeight,clipInset:lines===1\?0:3\}\);/);
 assert.match(html,/:is\(\.row\[data-track-key\],\.row\.group-message-row\) \.clip\{/);
 const merged=app.slice(app.indexOf('function timelineRowMessages'),app.indexOf('function newestTime'));
 const c={trackMessages:id=>({1:[[1,10],[1,30]],2:[[2,20]]})[id]||[],compareMessages:(a,b)=>a[1]-b[1]};vm.createContext(c);vm.runInContext(merged,c);
 assert.deepEqual(c.timelineRowMessages({trackIds:[1,2]}).map(m=>m[1]),[10,20,30]);
 assert.deepEqual(c.timelineRowMessages({i:2}).map(m=>m[1]),[20]);
});

test('group bars showing messages keep their own resizable height',()=>{
 const values=new Map();let ctx=load(values);
 const g=ctx.createTrackGroup('Nets');assert.equal(g.lines,1,'new groups start at one line');
 ctx.updateTrackGroup(g.id,{lines:3});ctx=load(values);assert.equal(ctx.trackGroupById(g.id).lines,3);
 ctx.updateTrackGroup(g.id,{lines:0});assert.equal(ctx.trackGroupById(g.id).lines,1,'invalid heights fall back to one line');
 values.set('farscape.track-groups.v1','[{"id":"a","name":"A","lines":4},{"id":"b","name":"B","lines":"x"},{"id":"c","name":"C"}]');
 assert.deepEqual([...load(values).state().trackGroups.map(g=>g.lines)],[4,1,1]);
 assert.match(app,/resize\.setAttribute\('aria-label',`Resize group: \$\{group\.name\}`\)/);
 assert.match(app,/trackResize=\{id:e\.pointerId,row:groupRowEl,handle:resize,kind:'group',groupId/);
 assert.match(app,/setTrackGroupHeight\(state\.groupId,state\.currentLines\)/);
 assert.match(app,/const lines=trackGroupById\(entry\.groupBar\)\.lines\|\|1,rowHeight=trackHeightForLines\(lines,mobileTracks\);/);
});

test('group headers can hide their tracks and set the group colour',()=>{
 assert.match(app,/hide\.onclick=e=>\{e\.stopPropagation\(\);hideTrackGroup\(items\);\};/);
 assert.match(app,/function hideTrackGroup\(items\) \{\n  for\(const t of items\) hiddenTracks\.add\(trackKey\(t\.kind,t\.id\)\);/);
 assert.match(app,/picker\.addEventListener\('change',\(\)=>\{updateTrackGroup\(id,\{color:picker\.value\}\);/);
 assert.match(app,/header\.append\(reorder,toggle,hide,colorButton,picker\);/);
 assert.match(html,/body\.compact-track-column #board \.row\.track-group-row :is\(\.track-hide,\.track-color-button\)\{display:none\}/);
});
