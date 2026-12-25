const test=require('node:test');
const assert=require('node:assert/strict');
const {createClock,normalizeGrid}=require('./mixer-clock');

function fixture(){
  let time=0;
  const timers=new Map();
  const clock=createClock({now:()=>time,later:(fn,delay)=>{timers.set(fn,time+delay);return fn;},clear:fn=>timers.delete(fn)});
  function advance(t){
    time=t;
    for(const [fn,due] of [...timers])if(due<=time && timers.delete(fn))fn();
  }
  return {clock,advance,timers};
}
test('immediate, preview and exact boundary events fire once with no artificial delay',()=>{
  const {clock,advance,timers}=fixture();
  const calls=[],fire=(...args)=>calls.push(args);
  advance(100);
  clock.schedule(fire);
  clock.configure({bpm:120,grid:'1/4'});
  clock.schedule(fire,{preview:true});
  advance(clock.nextBoundary(101));
  clock.schedule(fire);
  assert.deepEqual(calls,[[0,100],[0,100],[0,520]]);
  assert.equal(timers.size,0);
});
test('the shared phase aligns all subdivisions, with optional bounded audio lookahead',()=>{
  const {clock,advance}=fixture();
  for(const [grid,target] of [['1/16',125],['1/8',250],['1/4',500],['bar',2000]]){
    clock.configure({bpm:120,grid});
    assert.equal(clock.nextBoundary(1),target);
  }
  advance(1990);
  const notes=[];
  clock.schedule(delay=>notes.push(delay),{key:'a',lookaheadMs:60});
  clock.schedule(delay=>notes.push(delay),{key:'b'});
  assert.deepEqual(notes,[.01]);
  advance(2000);
  assert.deepEqual(notes,[.01,0]);
});
test('tempo changes retime outstanding work, replays and mutes cancel independently',()=>{
  const {clock,advance,timers}=fixture();
  const calls=[];
  clock.configure({bpm:120,grid:'1/4'});
  advance(250);
  for(const key of ['mute','replay','live'])clock.schedule(()=>calls.push(key),{key,replay:key==='replay'});
  clock.configure({bpm:60});
  clock.cancelReplay();
  clock.cancelKey('mute');
  assert.equal(timers.size,1);
  advance(500);
  assert.deepEqual(calls,[]);
  advance(750);
  assert.deepEqual(calls,['live']);
  advance(760);
  clock.schedule(()=>calls.push('cancelled'));
  clock.cancelAll();
  assert.equal(timers.size,0);
  advance(1750);
  assert.deepEqual(calls,['live']);
});
test('abandoned jobs, per-track bursts and suspension cannot dump an unlimited backlog',()=>{
  const {clock,advance}=fixture();
  clock.configure({bpm:120,grid:'bar'});
  advance(1);
  clock.schedule(()=>assert.fail())();
  for(let key=0;key<20;key++)for(let i=0;i<10;i++)clock.schedule(()=>assert.fail(),{key});
  assert.equal(clock.status().queued,128);
  advance(10000);
  assert.equal(clock.status().queued,0);
  assert.equal(clock.status().dropped,200);
  assert.deepEqual(normalizeGrid({bpm:10000,grid:'unknown'}),{bpm:240,grid:'immediate'});
});
test('grid triggers follow a backing track and keep its bars after a cancel',()=>{
  let time=1000;
  const clock=createClock({now:()=>time,later:()=>1,clear(){}});
  clock.configure({bpm:120,grid:'bar'});
  clock.align(1300);
  assert.equal(clock.nextBoundary(1301),3300);
  time=1500;clock.cancelAll();
  assert.equal(clock.nextBoundary(1500),3300);
  clock.align(NaN);
  assert.equal(clock.nextBoundary(1500),3300);
});
