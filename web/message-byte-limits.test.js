// Message size limits follow the MeshCore firmware: 160 bytes for a direct message, 151 kept by a room server,
// and 160 bytes for a channel's "<node name>: <text>", so channel text loses the name plus ": ".
// Longer messages are split into several that each fit.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const js=fs.readFileSync(__dirname+'/app.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
function limits(contacts={}) {
  const code=js.slice(js.indexOf('let byteLimits ='),js.indexOf('const appearanceThemes='));
  const gaps=[];const ctx={TextEncoder,gaps,setTimeout:(fn,ms)=>{gaps.push(ms);fn();},trackKind:id=>contacts[id]||'channel'};vm.createContext(ctx);
  vm.runInContext(code+';this.set=v=>byteLimits=v;this.messageBytes=messageBytes;this.messageByteLimit=messageByteLimit;this.split=splitMessage;this.sendParts=sendMessageParts;this.messageLengthState=messageLengthState;',ctx);
  return ctx;
}
const bytes=t=>new TextEncoder().encode(t).length;
test('each destination kind gets its firmware limit',()=>{
  const ctx=limits({5:'dm',6:'room'});ctx.set({dm:160,room:151,channel:149});
  assert.equal(ctx.messageByteLimit(0),149);assert.equal(ctx.messageByteLimit(5),160);assert.equal(ctx.messageByteLimit(6),151);
});
test('limits count UTF-8 bytes of the trimmed text that is actually sent',()=>{
  const ctx=limits({5:'dm'});ctx.set({dm:160,room:151,channel:149});
  assert.deepEqual({...ctx.messageBytes(5,'  '+'a'.repeat(160)+'\n')},{used:160,limit:160,left:0,over:false});
  assert.equal(ctx.messageBytes(5,'🚲'.repeat(40)).used,160,'emoji are four bytes each');
});
test('a message that fits is sent as it is, trimmed',()=>{
  const ctx=limits();
  assert.deepEqual([...ctx.split('  hello mesh \n',160)],['hello mesh']);
  assert.deepEqual([...ctx.split('a'.repeat(160),160)],['a'.repeat(160)]);
  assert.deepEqual([...ctx.split('   ',160)],[]);
});
test('a long message is split between words, every part within the limit',()=>{
  const ctx=limits(),text=Array.from({length:60},(_,i)=>`word${i}`).join(' ');
  const parts=[...ctx.split(text,40)];
  assert.ok(parts.length>1);for(const part of parts){assert.ok(bytes(part)<=40,part);assert.equal(part,part.trim());}
  assert.equal(parts.map(p=>ctx.readPart(p).text).join(''),text,'no text is lost and words are not cut');
  assert.deepEqual([...ctx.split('line one\nline two',12)],['line one','line two'],'line breaks are break points too');
});
test('a word longer than a part is cut between whole characters',()=>{
  const ctx=limits();
  assert.deepEqual([...ctx.split('x'.repeat(25),10)],['x'.repeat(10),'x'.repeat(10),'x'.repeat(5)]);
  const parts=[...ctx.split('🚲'.repeat(10)+'é',10)];
  assert.deepEqual(parts,['🚲🚲','🚲🚲','🚲🚲','🚲🚲','🚲🚲é'],'never splits a character');
  assert.deepEqual([...ctx.split('a https://example.com/a-very-long-link',20)].map(bytes).every(n=>n<=20),true);
  assert.equal([...ctx.split('a https://example.com/a-very-long-link',20)][0].startsWith('a https'),true,'an early space does not waste most of a part');
});
test('a huge paste is split quickly',()=>{
  const ctx=limits(),text='é'.repeat(200000);
  const t=Date.now(),parts=[...ctx.split(text,160)];assert.ok(Date.now()-t<1000,'took '+(Date.now()-t)+'ms');
  assert.equal(parts.length,2500);assert.equal(parts.join(''),text);
});
test('an unknown or tiny limit sends nothing that would not fit',()=>{
  const ctx=limits();
  assert.deepEqual([...ctx.split('hello',0)],[]);assert.deepEqual([...ctx.split('hi',3)],['hi']);
});
test('parts are sent in order, and a failure reports what was not sent',async()=>{
  const ctx=limits({5:'dm'});ctx.set({dm:10,room:151,channel:149});const sent=[];
  ctx.action=async(op,body)=>{sent.push([op,body.destination,body.text]);};
  assert.equal(await ctx.sendParts(5,'one two three four five'),3);
  assert.deepEqual(sent,[['send',5,'one two'],['send',5,'three four'],['send',5,'five']]);
  assert.deepEqual([...ctx.gaps],[5000,5000],'five seconds between parts, none before the first');
  const progress=[];sent.length=0;await ctx.sendParts(5,'one two three four five',(part,total)=>progress.push(`${part}/${total}`));
  assert.deepEqual(progress,['1/3','2/3','3/3','4/3'],'told before each part, then once all are sent');
  sent.length=0;ctx.action=async(op,body)=>{if(sent.length===1)throw Error('Radio busy');sent.push(body.text);};
  await assert.rejects(ctx.sendParts(5,'one two three four'),err=>err.message==='Radio busy' && err.unsent==='three four');
  ctx.action=async()=>{throw Error('down');};
  await assert.rejects(ctx.sendParts(5,'one two three four'),err=>err.unsent===undefined,'nothing sent: the draft stays as typed');
});
test('composers split long messages instead of cutting what was typed',()=>{
  assert.doesNotMatch(js,/limitMessageInput/);
  assert.match(js,/await sendMessageParts\(ch,text,sendProgress\(ch\),dots\)/);
  assert.match(js,/await sendMessageParts\(Number\(destination\),text,sendProgress\(Number\(destination\)\),dots\)/);
  assert.match(js,/await sendMessageParts\(destination,text,sendProgress\(destination\),dots\)/);
  assert.doesNotMatch(html,/byte-count/);
});
test('channel packets include the UTF-8 node name and separator exactly once',async()=>{
  const ctx=limits({5:'dm',6:'room'}),sent=[];
  ctx.action=async(_,body)=>sent.push(body.text);
  for(const name of ['A','Desk Node','Bob 🚲','é'.repeat(15)+'x']){
    const prefix=name+': ',capacity=160-bytes(prefix);
    for(const state of [{limit:160},{limits:{channel:capacity}},{limits:{channel:160}},{}]){
      ctx.updateByteLimits({...state,radio:{name}});
      assert.equal(ctx.messageByteLimit(0),capacity);
      assert.equal(ctx.messageByteLimit(5),160);
      assert.equal(ctx.messageByteLimit(6),151);
      sent.length=0;
      const exact='a'.repeat(capacity);
      assert.equal(await ctx.sendParts(0,exact),1);
      assert.equal(sent.pop(),exact);
      assert.equal(await ctx.sendParts(0,exact+'b'),2);
      assert.equal(bytes(prefix+sent[0]),160);
      assert.equal(ctx.readPart(sent[0]).text.length,capacity-4);
      assert.equal(sent.map(p=>ctx.readPart(p).text).join(''),exact+'b');
    }
  }
  ctx.updateByteLimits({radio:{name:'A'},limits:{channel:120}});
  assert.equal(ctx.messageByteLimit(0),120,'respect a tighter host limit');
  ctx.updateByteLimits({limit:148});
  assert.equal(ctx.messageByteLimit(0),148,'legacy host without a name');
});
test('word boundaries use byte occupancy when a word has multibyte characters',()=>{
  const ctx=limits(),word='🚲'.repeat(20);
  const parts=ctx.split(word+' '+'x'.repeat(90),160);
  assert.equal(ctx.readPart(parts[0]).text,word);
});
test('the preview crosses the multipart boundary while a single send still fits',async()=>{
  const ctx=limits({5:'dm'}),sent=[];
  ctx.action=async(_,body)=>sent.push(body.text);
  const first="Testing this is a longer message to test the auto splitting features this should all fit into on message it hasn't started going red yet I don't remember";
  const second=" whe end New packet";
  const text=first+second;
  assert.equal(bytes(first),153);
  assert.equal(ctx.messageLengthState(5,first),'near');
  assert.equal(ctx.messageLengthMeasure(5,first+' wh').progress,1);
  for(const n of [157,159,160,161,172]){
    const draft=text.slice(0,n),measure=ctx.messageLengthMeasure(5,draft);
    assert.equal(measure.part,2);
    assert.equal(measure.limit,156);
    assert.equal(measure.used,n-153,'starts at the space before whe');
    assert.equal(measure.parts,n<=160?1:2);
    sent.length=0;
    assert.equal(await ctx.sendParts(5,draft),measure.parts);
    if(n<=160)assert.deepEqual(sent,[draft]);
    else assert.deepEqual(sent.map(p=>ctx.readPart(p).text),[first,draft.slice(first.length)]);
  }
});
test('compose boxes use the visible text capacity on every part',()=>{
  const ctx=limits({5:'dm'});ctx.set({dm:160,room:151,channel:149});
  assert.equal(ctx.messageLengthState(5,''),'room','green from the start');
  for(const offset of [0,156]){
    assert.equal(ctx.messageLengthState(5,'a'.repeat(offset+132)),'room');
    assert.equal(ctx.messageLengthState(5,'a'.repeat(offset+133)),'near','the last 23 bytes of 156');
    assert.equal(ctx.messageLengthState(5,'a'.repeat(offset+156)),'near','exactly full');
    assert.equal(ctx.messageLengthState(5,'a'.repeat(offset+157)),'room','a new part has begun');
  }
  assert.equal(ctx.messageLengthState(5,'🚲'.repeat(34)),'near','counted in bytes');
  assert.equal(ctx.messageLengthState(5,'🚲'.repeat(40)),'room');
  assert.equal(ctx.messageLengthMeasure(0,'a'.repeat(145)).progress,1);
  assert.equal(ctx.messageLengthMeasure(0,'a'.repeat(146)).part,2);
  ctx.set({dm:160,room:151,channel:0});assert.equal(ctx.messageLengthState(0,'a'.repeat(200)),'','no limit known, no colour');
});
test('the packet margin can be moved, and the colour runs from green at the margin to red at the end of the part',()=>{
  const ctx=limits({5:'dm'});ctx.set({dm:104,room:151,channel:149});
  vm.runInContext('this.measure=messageLengthMeasure;this.colour=packetColour;this.sanitize=sanitizePacketMargin;this.setMargin=v=>packetMargin=sanitizePacketMargin(v);',ctx);
  assert.equal(ctx.sanitize(null),15,'15% unless set');assert.equal(ctx.sanitize('2'),5);assert.equal(ctx.sanitize(90),60);assert.equal(ctx.sanitize('nonsense'),15);
  ctx.setMargin(40);
  assert.equal(ctx.messageLengthState(5,'a'.repeat(59)),'room');assert.equal(ctx.messageLengthState(5,'a'.repeat(60)),'near','the last 40 bytes of 100');
  const m=ctx.measure(5,'a'.repeat(80));
  assert.deepEqual({...m},{limit:100,used:80,from:60,part:1,parts:1,progress:.5});
  assert.equal(ctx.measure(5,'a'.repeat(100)).progress,1,'red once the part is full');
  assert.deepEqual({...ctx.measure(5,'a'.repeat(104))},{limit:100,used:4,from:60,part:2,parts:1,progress:0});
  assert.deepEqual({...ctx.measure(5,'a'.repeat(162))},{limit:100,used:62,from:60,part:2,parts:2,progress:.05});
  assert.equal(ctx.colour(0),'rgb(48,164,108)');assert.equal(ctx.colour(.5),'rgb(245,165,36)');assert.equal(ctx.colour(1),'rgb(229,72,77)');
  assert.equal(ctx.colour(.25,.5),'rgba(147,165,72,0.5)');
  ctx.set({dm:100,room:151,channel:0});assert.equal(ctx.measure(0,'hello'),null);
});
test('radio packets reassemble out of order without losing whitespace or Unicode',async()=>{
  const ctx=limits(),sent=[];
  ctx.set({channel:149});
  ctx.action=async(_,body)=>sent.push(body.text);
  const text=('🚲'.repeat(30)+'  \n\t'+'x'.repeat(200)+'é').repeat(2);
  await ctx.sendParts(0,text);
  assert.ok(sent.length>2 && sent.every(p=>bytes(p)<=149 && p===p.trim()));
  const rows=sent.map((p,i)=>[0,100+i,'Alice',p,i,'Received',0,false]);
  const merged=ctx.stitchMessages([...rows,rows[1]].reverse());
  assert.equal(merged.length,1);
  assert.equal(merged[0][3],text);
  assert.equal(rows[0][3],sent[0]);
  assert.equal(ctx.stitchMessages(rows.slice(1)).length,rows.length-1);
  for(const [field,value] of [[0,1],[2,'Bob'],[7,true],[1,5000]]){
    const mixed=rows.map(r=>r.slice());mixed[0][field]=value;
    assert.equal(ctx.stitchMessages(mixed).length,rows.length);
  }
  const plain=[0,0,'Alice','\u2060ordinary\u2060'];
  assert.equal(ctx.stitchMessages([plain])[0],plain);
});
test('interleaved sends stay separate and failed sends restore clean text',async()=>{
  const ctx=limits({5:'dm'}),rows=[];
  ctx.set({dm:160});
  ctx.action=async(_,body)=>rows.push([5,100,'Alice',body.text]);
  for(const c of ['a','b'])await ctx.sendParts(5,c.repeat(250));
  const merged=ctx.stitchMessages([rows[0],rows[2],rows[3],rows[1]]);
  assert.deepEqual(Array.from(merged,m=>m[3]),['a'.repeat(250),'b'.repeat(250)]);
  let first;
  ctx.action=async(_,body)=>{if(first)throw Error('busy');first=ctx.readPart(body.text).text;};
  const text='abc  def\n'.repeat(50).trim();
  await assert.rejects(ctx.sendParts(5,text),err=>first+err.unsent===text);
});
test('compact markers cost four bytes and cover up to sixteen parts',()=>{
  const ctx=limits();
  for(let count=2;count<=16;count++){
    const text='a'.repeat(156*count);
    const parts=ctx.split(text,160,true);
    assert.equal(parts.length,count);
    const rows=parts.map((p,i)=>{
      assert.equal(bytes(p),160);
      assert.equal(ctx.readPart(p).index,i);
      assert.equal(ctx.readPart(p).text.length,156);
      return [1,100+5*i,'Alice',p,i];
    });
    assert.equal(ctx.stitchMessages(rows.slice(0,-1)).length,count-1,'wait for final marker');
    const merged=ctx.stitchMessages(rows.reverse());
    assert.equal(merged.length,1);
    assert.equal(merged[0][3],text);
  }
});
test('sender timestamps separate reused markers and incomplete or conflicting parts stay readable',()=>{
  const ctx=limits(),[a,b]=ctx.split('x'.repeat(165),160);
  const row=(time,text)=>[1,time,'Alice',text,time];
  const one=row(100,a),two=row(105,b);
  assert.equal(ctx.stitchMessages([one,row(121,b)]).length,2);
  assert.equal(ctx.stitchMessages([one,two,row(200,a),row(205,b)]).length,2);
  assert.equal(ctx.stitchMessages([one,row(100,a+'!'),two]).length,3);
  const ordinary=row(101,'🚲\ufe0f the middle \u{e0100} stays intact');
  assert.equal(ctx.stitchMessages([ordinary])[0],ordinary);
});
test('guarded v0.9.9 history and unusually long whitespace runs still reassemble',()=>{
  const ctx=limits(),row=(text,i)=>[1,100+i*5,'Alice',text,i];
  const legacy=(i,text)=>'\u2060'+String.fromCodePoint(0xe0101,0xe0102,0xe0103,0xe0100+i,0xe0101)+text+'\u2060';
  assert.equal(ctx.stitchMessages([row(legacy(1,' world'),1),row(legacy(0,'hello'),0)])[0][3],'hello world');
  for(const text of ['abc'+' '.repeat(300)+'def','🚲'.repeat(700)]){
    const parts=ctx.split(text,160,true);
    assert.ok(parts.every(p=>p===p.trim() && bytes(p)<=160));
    const merged=ctx.stitchMessages(parts.map(row).reverse());
    assert.equal(merged.length,1);
    assert.equal(merged[0][3],text);
  }
});
