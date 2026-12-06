const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/app.js','utf8');
function harness(group=1){
 const start=source.indexOf('      let longPressTimer=');
 const end=source.indexOf('\n      }\n      orderedClips.push(b);',start);
 assert.ok(start>=0&&end>start);
 let now=0,id=0;const timers=new Map(),handlers={},actions=[],message=[1,2,'A','hello',3];
 const b={renderedMessage:message,visibleMessages:Array(group).fill(message),addEventListener:(name,fn)=>handlers[name]=fn};
 const setTimeout=(fn,ms)=>{timers.set(++id,{fn,at:now+ms});return id},clearTimeout=id=>timers.delete(id);
 const ctx={b,window:{setTimeout},clearTimeout,singleClickEnabled:true,doubleClickEnabled:true,openMessageZoom:m=>actions.push(['zoom',m]),showMessageActionsBubble:(m,anchor)=>actions.push(['bubble',m,anchor]),selectTimelineMessage:m=>actions.push(['select',m])};
 vm.runInNewContext(source.slice(start,end),ctx);
 return {b,actions,emit:(type,props={})=>handlers[type]?.({button:0,pointerId:1,pointerType:'mouse',clientX:10,clientY:10,preventDefault(){},...props}),advance(ms){now+=ms;for(const [key,t] of [...timers])if(t.at<=now){timers.delete(key);t.fn()}}};
}
test('mouse and touch holds enlarge the message once and suppress the following click',()=>{
 for(const pointerType of ['mouse','touch']){const h=harness();h.emit('pointerdown',{pointerType});h.advance(550);assert.equal(h.actions.length,1);assert.equal(h.actions[0][0],'zoom');h.emit('pointerup',{pointerType});h.b.onclick();h.advance(300);assert.equal(h.actions.length,1)}
});

test('movement, release, cancellation and leaving cancel pending holds',()=>{
 for(const pointerType of ['mouse','touch']) for(const type of ['pointermove','pointerup','pointercancel','pointerleave']){const h=harness();h.emit('pointerdown',{pointerType});h.emit(type,{pointerType,clientX:type==='pointermove'?30:10});h.advance(600);assert.equal(h.actions.length,0,`${pointerType} ${type}`)}
});
test('single clicks select and double clicks open the actions bubble, grouped or not',()=>{
 let h=harness();h.b.onclick();h.advance(280);assert.equal(h.actions[0][0],'select');
 for(const group of [1,2]){h=harness(group);h.b.onclick();h.b.onclick();assert.deepEqual(h.actions.map(a=>a[0]),['bubble']);h.advance(300);assert.equal(h.actions.length,1);}
 h=harness();h.emit('dblclick');assert.deepEqual(h.actions.map(a=>a[0]),['bubble']);
});
