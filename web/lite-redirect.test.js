'use strict';
// Browsers too old to read the page's scripts (iOS 9 Safari) are sent to the lite chat page by a tiny script
// at the top of the page, which itself must run there.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const vm=require('vm');

const html=fs.readFileSync(__dirname+'/index.html','utf8');
const script=html.match(/<html[^>]*><meta charset="utf-8"><script>([\s\S]*?)<\/script>/)[1];

function run(FunctionImpl){
  const replaced=[];
  vm.runInNewContext(script,{Function:FunctionImpl,location:{replace:url=>replaced.push(url)}});
  return replaced;
}

test('the redirect is the first script, before any stylesheet or other script',()=>{
  assert.ok(html.indexOf(script)<html.indexOf('<style'));
  assert.ok(html.indexOf(script)<html.indexOf('compat.js'));
});

test('a browser that cannot parse the page scripts goes to /lite',()=>{
  const old=function(){throw new SyntaxError('Unexpected token')};
  assert.deepEqual(run(old),['/lite']);
});

test('a current browser stays',()=>{
  assert.deepEqual(run(Function),[]);
});

test('the probe uses the syntax the page scripts rely on',()=>{
  const probe=script.match(/new Function\("([^"]*)"\)/)[1];
  for(const syntax of ['async','await','let ','?.','??','=>']) assert.ok(probe.includes(syntax),syntax);
});

test('the redirect script itself is ES3, outside the probe string',()=>{
  const code=script.replace(/"[^"]*"/g,'""').replace(/\/\*[\s\S]*?\*\//g,'');
  for(const bad of ['=>','let ','const ','`','?.','??']) assert.ok(!code.includes(bad),bad);
});
