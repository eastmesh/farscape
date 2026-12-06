const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(__dirname+'/compat.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');

test('compat.js loads before every other script',()=>{
  const scripts=[...html.matchAll(/<script src="([^"?]+)/g)].map(m=>m[1]);
  assert.equal(scripts[0],'compat.js');
  assert.doesNotMatch(html,/<script src="compat\.js"[^>]*(defer|async)/);
});

test('polyfills fill in findLast, findLastIndex, at and Object.hasOwn on an older engine',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(`delete Array.prototype.findLast;delete Array.prototype.findLastIndex;delete Array.prototype.at;
    delete String.prototype.at;delete Object.hasOwn;delete Object.getPrototypeOf(Int8Array.prototype).at;
    delete Object.getPrototypeOf(Int8Array.prototype).findLast;delete Object.getPrototypeOf(Int8Array.prototype).findLastIndex;`,ctx);
  vm.runInContext(src,ctx);
  const r=vm.runInContext(`({fl:[1,5,2,7].findLast(n=>n<6),fli:[1,5,2,7].findLastIndex(n=>n>4),miss:[1].findLast(n=>n>9),
    at:[1,2,3].at(-1),at0:[1,2,3].at(0),out:[1].at(5),sat:'abc'.at(-2),tat:new Uint8Array([4,9]).at(-1),
    tfl:new Uint8Array([4,9,1]).findLast(n=>n>3),own:Object.hasOwn({a:1},'a'),notOwn:Object.hasOwn({},'toString'),
    enumerable:Object.keys(Array.prototype).length})`,ctx);
  assert.deepEqual({...r},{fl:2,fli:3,miss:undefined,at:3,at0:1,out:undefined,sat:'b',tat:9,tfl:9,own:true,notOwn:false,enumerable:0});
});

test('native implementations are left untouched',()=>{
  const ctx=vm.createContext({});
  const before=vm.runInContext('Array.prototype.findLast',ctx);
  vm.runInContext(src,ctx);
  assert.equal(vm.runInContext('Array.prototype.findLast',ctx),before);
});
