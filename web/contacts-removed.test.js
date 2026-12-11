// Contacts the radio dropped: listed under Settings → Contacts with Add back, announced once per radio, and the
// activity log that records it.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
const between=(a,b)=>app.slice(app.indexOf(a),app.indexOf(b));
function element(){return {children:[],textContent:'',className:'',hidden:false,append(...c){this.children.push(...c)},setAttribute(k,v){this[k]=v},onclick:null};}
test('the page has a Removed from the radio list, a notice and an activity log',()=>{
  for(const id of ['contactsRemoved','contactsRemovedList','contactsRemovedRestoreAll','radioNotice','radioNoticeText','radioNoticeReview','radioNoticeClose','activityLog','activityLogList'])assert.match(html,new RegExp(`id="${id}"`),id);
  assert.ok(html.indexOf('id="contactsRemoved"')<html.indexOf('id="contactsHistories"'),'before the old conversations');
  assert.match(app,/renderConnectionNow\(state\);\n    syncRadioNotice\(state\);/,'checked with every state poll');
});
test('a removed contact says what it was, who removed it and when, and can be added back or forgotten',async()=>{
  const actions=[];
  const ctx={Date:{now:()=>1_000_000_000},Math,Number,document:{createElement:element},CONTACT_TYPES:{companion:'Companion',room:'Room server'},
    messageCount:n=>`${n} message${n===1?'':'s'}`,isOrAre:n=>n===1?'is':'are',confirmRemoval:async()=>true,
    contactAction:(op,f)=>actions.push([op,f.key]),contactButton:(label,onclick)=>({label,onclick})};
  vm.createContext(ctx);
  vm.runInContext(between('function agoText(','function historyRow(')+';this.api={removedRow};',ctx);
  const row=ctx.api.removedRow({key:'ab'.repeat(32),name:'Hilltop Room',type:'room',removedAt:1_000_000-7200,removedBy:'radio',messages:0});
  const [, main, buttons]=[null,...row.children];
  assert.equal(main.children[1].textContent,'Room server · removed by the radio 2 h ago · key abababab');
  assert.deepEqual(buttons.children.map(b=>b.label),['Add back','Forget']);
  buttons.children[0].onclick();await buttons.children[1].onclick();
  assert.deepEqual(actions,[['contact-restore','ab'.repeat(32)],['contact-forget','ab'.repeat(32)]]);
  const mine=ctx.api.removedRow({key:'cd'.repeat(32),name:'Sam',type:'companion',removedAt:1_000_000-60,removedBy:'you',messages:3});
  assert.equal(mine.children[0].children[1].textContent,'Companion · removed by you just now · 3 messages · key cdcdcdcd');
});
test('the notice names what the radio dropped and stays away once dismissed for that radio',()=>{
  const store=new Map(),ctx={JSON,Number,Math,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
    $:id=>ctx.els[id]||(ctx.els[id]=element()),els:{},lastState:null};
  vm.createContext(ctx);
  vm.runInContext(between('const RADIO_REMOVALS_SEEN_KEY','$(\'radioNoticeClose\')')+';this.api={syncRadioNotice,dismissRadioNotice,radioRemovalsText};',ctx);
  const {syncRadioNotice,dismissRadioNotice,radioRemovalsText}=ctx.api;
  assert.equal(radioRemovalsText([{name:'Al'}]),'The radio removed Al from its contacts, usually to make room for new ones. You can add it back, and star it as a favourite so the radio keeps it.');
  assert.match(radioRemovalsText([{name:'Al'},{name:'Bo'}]),/add them back, and star them as a favourite so the radio keeps them\.$/);
  assert.match(radioRemovalsText([{name:'Al'},{name:'Bo'}]),/removed Al and Bo from/);
  assert.match(radioRemovalsText([{name:'A'},{name:'B'},{name:'C'},{name:'D'},{name:'E'}]),/removed 5 contacts \(A, B and 3 more\)/);
  const state={radioIdentity:'r1',radioRemovals:[{at:10,name:'Al'},{at:20,name:'Bo'}]};
  ctx.lastState=state;syncRadioNotice(state);
  assert.equal(ctx.els.radioNotice.hidden,false);assert.match(ctx.els.radioNoticeText.textContent,/Al and Bo/);
  dismissRadioNotice();syncRadioNotice(state);assert.equal(ctx.els.radioNotice.hidden,true);
  state.radioRemovals.push({at:30,name:'Cy'});syncRadioNotice(state);
  assert.match(ctx.els.radioNoticeText.textContent,/removed Cy from/,'only what is new since');
  syncRadioNotice({radioIdentity:'r2',radioRemovals:[]});assert.equal(ctx.els.radioNotice.hidden,true);
});
