import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8');
const source=app.slice(app.indexOf("let signature = '', refreshing = false;"),app.indexOf('async function devices()'));
const connectionIndicator=app.slice(app.indexOf('function setConnectionIndicator('),app.indexOf('const messageActionCopy='));
function harness(fetchImpl,view) {
 const elements=new Map();const element=id=>{if(!elements.has(id))elements.set(id,{textContent:'Loading…',hidden:false,value:'',dataset:{},querySelector:()=>({textContent:''}),querySelectorAll:()=>[],setAttribute(k,v){this[k]=v}});return elements.get(id)};
 const context={AbortController,setTimeout,clearTimeout,fetch:fetchImpl,view,document:{},$:element,live:false,latest:600,start:0,span:600,selected:null,readerMessage:null,activeChannel:0,drafts:[],radioReady:false,byteLimits:{dm:160,room:151,channel:0},syncByteNotice(){},channels:[],channelPreferenceIds:new Map(),contactPreferenceIds:new Map(),channelAudioDetector:{reset(){}},processChannelNotifications(){},contacts:new Map(),data:[],mode:'timeline',closeReader(){},syncComposer(){},hardwareSettingsPage(){return false},selectSettingsPage(){},title(){return ''}};
 runInNewContext(connectionIndicator+source,context);return {context,element};
}
test('initial API failure replaces loading with an actionable status',async()=>{
 const {context,element}=harness(async()=>({ok:false}),()=>{});await context.refresh();
 assert.equal(element('connection')['aria-label'],'Radio server unavailable');assert.equal(element('connection').dataset.state,'disconnected');
 assert.equal(element('connectionDetail').textContent,'Radio server unavailable');
});
test('removing an open message lets the reader clean up its draft',async()=>{
 const state={connection:'Connected',radio:null,remembered:false,limit:160,channels:[{id:0,name:'#test',messages:[]}],contacts:[]};
 const {context}=harness(async()=>({ok:true,json:async()=>state}),()=>{});
 const message=[0,100,'Maya','Old message',17];
 context.live=true;context.readerMessage=message;
 let closedMessage=null;context.closeReader=()=>{closedMessage=context.readerMessage;context.readerMessage=null};
 await context.refresh();
 assert.equal(closedMessage,message,'reader needs the original message when cleaning its draft');
 assert.equal(context.readerMessage,null);
});
test('identical state is retried if its first render throws',async()=>{
 let calls=0;const state={connection:'Connected',radio:null,remembered:false,limit:160,channels:[],contacts:[]};
 const {context,element}=harness(async()=>({ok:true,json:async()=>state}),()=>{calls++;if(calls===1)throw Error('fixture render failed')});
 await context.refresh();assert.equal(element('connection')['aria-label'],'fixture render failed');await context.refresh();assert.equal(calls,2);
});
test('a stalled state request times out so later polls can leave demo mode',async()=>{
 const state={connection:'Connected',radio:null,remembered:false,limit:160,channels:[],contacts:[]};
 let calls=0;
 const {context,element}=harness((url,{signal})=>{calls++;if(calls>1)return Promise.resolve({ok:true,json:async()=>state});return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))));},()=>{});
 context.setTimeout=(fn)=>setTimeout(fn,0);
 await context.refresh();
 assert.equal(element('connection')['aria-label'],'Radio server not responding; retrying');assert.equal(context.live,false);
 await context.refresh();
 assert.equal(calls,2);assert.equal(context.live,true);
});
