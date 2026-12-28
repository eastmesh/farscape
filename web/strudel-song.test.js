'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parts,extract}=require('./strudel-song.js');
const names=source=>parts(source).map(part=>part.name);
const id=(source,name)=>{const part=parts(source).find(item=>item.name===name);assert.ok(part,`no part ${name} in ${names(source)}`);return part.id;};
const take=(source,...wanted)=>extract(source,wanted.map(name=>id(source,name)));

const LABELS=`samples('github:x/y')
setcpm(30)
// kick
$: s("bd*4")
$: s("hh*8")
  .gain(.5)
sub: note("c1").s("sine")
_off: s("cp")
off_: s("cp")
`;

test('labels are parts, muted ones are not, and the others are muted to extract one',()=>{
  assert.deepEqual(names(LABELS),['kick','hh','sub']);
  assert.equal(parts(LABELS)[1].code,'s("hh*8").gain(.5)');
  assert.equal(take(LABELS,'sub'),LABELS.replace('$: s("bd','_$: s("bd').replace('$: s("hh','_$: s("hh'));
  assert.equal(take(LABELS,'sub','kick'),LABELS.replace('$: s("hh','_$: s("hh'));
});

test('a named part keeps its id when the song around it changes',()=>{
  assert.equal(id(LABELS,'sub'),id('sub: s("x")\n$: s("bd")','sub'));
  assert.equal(id(LABELS,'hh'),id('$: s("cp")\n'+LABELS,'hh'));
});

test('a label Strudel would play solo is renamed only when it shares the program',()=>{
  const song='Synth: s("saw")\nsub: s("sine")\nSolo: s("bd")';
  assert.equal(take(song,'Synth'),'Synth: s("saw")\n_sub: s("sine")\n_Solo: s("bd")');
  assert.equal(take(song,'Synth','sub'),'$Synth: s("saw")\nsub: s("sine")\n_Solo: s("bd")');
  assert.equal(take(song,'Synth','Solo'),'Synth: s("saw")\n_sub: s("sine")\nSolo: s("bd")');
});

test('equal labels can both be chosen',()=>{
  const song='a: s("bd")\na: s("hh")';
  assert.deepEqual(names(song),['a','a 2']);
  assert.equal(take(song,'a 2'),'_a: s("bd")\na: s("hh")');
  assert.equal(take(song,'a','a 2'),'$a: s("bd")\n$a: s("hh")');
});

test('declared patterns are parts and values that cannot be patterns are not',()=>{
  const song=`const bpm = 120, rate = bpm / 4, neg = -1, same = bpm
const on = true, kit = 'tr909', list = ["a"], obj = {a: 1}
const fn = x => x.fast(2), fn2 = (a, b) => a, fn3 = function(){ return 1 }
const bank = await samples('x'), reg = register('foo', (p) => p)
let bass = note("c2")
  .s("sawtooth"), mini = "bd sn"
var alt = bpm > 100 ? s("bd") : s("hh")
const tpl = \`c3 e3\`
let empty
function helper(){ const inner = s("no") }
hats: bass.fast(2)`;
  assert.deepEqual(names(song),['bass','mini','alt','tpl','hats']);
  assert.equal(take(song,'bass','tpl'),song.replace('hats:','_hats:')+'\n$: bass\n$: tpl');
  assert.equal(take(song,'bass','hats'),song+'\n$: bass');
});

test('a label with the name of a declaration is a separate part',()=>{
  const song='const sub = s("sine")\nsub: sub.gain(.5)\n$: sub';
  assert.deepEqual(names(song),['sub','sub 2']);
  assert.equal(new Set(parts(song).map(part=>part.id)).size,2);
});

test('layers of a stack are parts and the chain after it is kept',()=>{
  const song=`setcps(.5)
stack(
  // the kick
  s("bd*4"),
  s("hh*8").gain(".5 .2"), // hats
  note("c2 e2").s("sawtooth"),
  note("c4"),
).room(.5)`;
  assert.deepEqual(names(song),['the kick','hats','sawtooth','Part 4']);
  assert.equal(take(song,'hats'),'setcps(.5)\nstack(s("hh*8").gain(".5 .2")).room(.5)');
  assert.equal(take(song,'sawtooth','the kick'),'setcps(.5)\nstack(s("bd*4"), note("c2 e2").s("sawtooth")).room(.5)');
  assert.equal(take(song,...names(song)),song);
});

test('a single label holding a stack gives its layers, and the label itself when it is named',()=>{
  assert.deepEqual(names('$: stack(s("bd"), s("hh"))'),['bd','hh']);
  const song='Drums: stack(s("bd"), s("hh")).gain(1)';
  assert.deepEqual(names(song),['Drums','bd','hh']);
  assert.equal(take(song,'hh'),'Drums: stack(s("hh")).gain(1)');
  assert.equal(take(song,'Drums'),song);
  assert.equal(take(song,'Drums','hh'),song);
  assert.deepEqual(names(song+'\nb: s("cp")'),['Drums','b']);
});

test('a declaration used as a layer is listed once and keeps the effects chained to the stack',()=>{
  const song='const bass = s("saw")\nconst other = s("cp")\nstack(bass, s("bd"), s("hh")).cpm(30)';
  assert.deepEqual(names(song),['bass','other','bd','hh']);
  assert.ok(take(song,'bass').endsWith('\nstack(bass).cpm(30)'));
  assert.ok(take(song,'other').endsWith('stack(bass, s("bd"), s("hh")).cpm(30)\n$: other'));
  assert.ok(take(song,'bd','other').endsWith('\n$: stack(s("bd")).cpm(30)\n$: other'));
});

test('one expression without a stack is one part',()=>{
  const song='setcpm(30)\nnote("c e g")\n  .s("piano")';
  assert.deepEqual(names(song),['piano']);
  assert.equal(take(song,'piano'),song);
  assert.equal(take('s("bd")\nsetcpm(30)','bd'),'$: s("bd")\nsetcpm(30)');
});

test('names come from short comments next to the part',()=>{
  assert.deepEqual(names('// --- Lead ---\n$: note("c")'),['Lead']);
  assert.deepEqual(names('/* Pad */ $: note("c")\n$: /* Bell */ note("e")\n$: // Low\n note("g")'),['Pad','Bell','Low']);
  assert.deepEqual(names('// far away\n\n$: note("c")'),['Part 1']);
  assert.deepEqual(names(`// ${'long '.repeat(12)}\n$: note("c")`),['Part 1']);
  assert.deepEqual(names('// $: s("cp")\n$: s("bd:2")\n$: s("[~ bd]*2")\n$: note("c")'),['bd','bd 2','Part 3']);
});

test('strings, templates, comments, ternaries and objects do not look like parts',()=>{
  const song=[
    "const text = 'it\\'s; a: b'",
    'a: s("bd // no\\" b: (").fast(x ? 1 : 2)',
    '/* c: s("no") */ // d: s("no")',
    'e: s(`hh ${ [`}`, {f: 1}].map(g => "`") }',
    'h: (`).gain(1)',
    'i: flag',
    '  ? s("cp")',
    '  : s("sn").set({j: 1})',
    'k: s("rim").layer(x => x.gain(4 / 2), /[/)]k: /)'
  ].join('\r\n');
  assert.deepEqual(names(song),['a','e','i','k']);
  assert.equal(take(song,'i'),song.replace('\r\na:','\r\n_a:').replace('\r\ne:','\r\n_e:').replace('\r\nk:','\r\n_k:'));
  assert.ok(take('let a=s("bd")\r\nb: a','a').endsWith('\r\n$: a'));
  assert.deepEqual(names('a: s("bd"); b: s("hh"); c::d'),['a','b']);
});

test('snippets are one short line without comments',()=>{
  const [part]=parts(`a: note("${'c '.repeat(60)}") // x`);
  assert.equal(part.code.length,80);
  assert.equal(parts('a: s("bd") // x\n  .gain(1)')[0].code,'s("bd").gain(1)');
});

test('nothing separable gives no parts and broken songs do not throw',()=>{
  for(const source of ['',null,undefined,'setcpm(30)','// just a note','samples("x")\nconst a = 1','await samples("x")'])assert.deepEqual(parts(source),[]);
  const song=LABELS+'\nconst t = `a ${ {b:[`c`]} } d`\nstack(s("bd"),(s("hh")))';
  for(let i=0;i<=song.length;i++){
    for(const part of parts(song.slice(0,i)))assert.equal(typeof extract(song.slice(0,i),[part.id]),'string');
    assert.ok(Array.isArray(parts(song.slice(i))));
  }
  for(const source of [')]}a: s("bd")','a: s("bd','a: s(`bd ${','/*','stack(s("bd")','a:','$:',':','\\','a: s("bd\nb: s("hh")'])assert.ok(Array.isArray(parts(source)));
});

test('a part that has gone gives a readable error',()=>{
  assert.throws(()=>extract('a: s("bd")',['label:sub']),/The part “sub” is no longer in this song\./);
  assert.throws(()=>extract('a: s("bd")',[]),/Choose at least one part/);
});
