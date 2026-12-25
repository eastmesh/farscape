const {test}=require('node:test');
const assert=require('node:assert/strict');
const {dayBounds,render}=require('./day-mix');
const event=time=>({time,level:1,midi:60,voice:'pluck'});
const plan={settings:{length:'60'},from:100,to:200,trim:true};
test('local dates cover daylight saving and midnight boundaries',()=>{
  process.env.TZ='America/New_York';
  for(const [date,hours] of [['2026-03-08',23],['2026-11-01',25]]){
    const [a,b]=dayBounds(date);
    assert.equal(b-a,hours*3600);
  }
  assert.equal(render({...plan,events:[99,100,199,200].map(event)}).played,2);
  assert.throws(()=>render({...plan,events:[]}),/No eligible/);
});
test('four-minute mix is deterministic, bounded and playable as 16-bit mono PCM',()=>{
  const events=[...Array(12).fill(event(110)),event(180)];
  const result=render({...plan,events,settings:{length:'240'}});
  assert.equal(result.skipped,4);
  assert.equal(result.played,9);
  const b=Buffer.from(result.buffer);
  assert.equal(b.toString('ascii',0,4),'RIFF');
  assert.equal(b.readUInt32LE(40),240*22050*2);
  assert.equal(b.length,b.readUInt32LE(40)+44);
  assert.ok(b.subarray(44,2000).some(Boolean));
  assert.ok(b.subarray(-44100).some(Boolean));
  assert.ok(!b.subarray(44144,-44100).some(Boolean));
  assert.ok(b.equals(Buffer.from(render({...plan,events,settings:{length:'240'}}).buffer)));
});
