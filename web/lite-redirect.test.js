'use strict';
// Browsers too old to read the page's scripts (iOS 9 Safari) are sent to the lite chat page by tiny scripts at the
// top of the page: a flag set to false, a script in the page's newest syntax that sets it, and a check. Only a
// browser that cannot parse that middle script goes; nothing else may send a capable browser away.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const vm=require('vm');

const html=fs.readFileSync(__dirname+'/index.html','utf8');
const head=html.match(/<html[^>]*><meta charset="utf-8">((?:<script>[\s\S]*?<\/script>){3})/)[1];
const scripts=[...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const [flag,probe,check]=scripts;

// Runs the three scripts as a browser does: an error in one (a syntax error included) skips only that one.
// `parses` decides whether this browser can parse the probe.
function run({parses=true}={}){
  const replaced=[];
  const ctx=vm.createContext({location:{replace:url=>replaced.push(url)}});
  for(const code of scripts){
    try{
      if(code===probe&&!parses) throw new SyntaxError('Unexpected token');
      vm.runInContext(code,ctx);
    }catch(e){}
  }
  return replaced;
}

test('the redirect is the first script, before any stylesheet or other script',()=>{
  assert.ok(html.indexOf(head)<html.indexOf('<style'));
  assert.ok(html.indexOf(head)<html.indexOf('compat.js'));
});

test('a browser that cannot parse the page scripts goes to /lite',()=>{
  assert.deepEqual(run({parses:false}),['/lite']);
});

test('a current browser stays',()=>{
  assert.deepEqual(run(),[]);
});

test('the probe runs without evaluating a string, so a policy that blocks that cannot redirect',()=>{
  for(const s of scripts) assert.ok(!/new Function|eval\(/.test(s.replace(/\/\*[\s\S]*?\*\//g,'')),s);
});

test('the probe uses the syntax the page scripts rely on',()=>{
  for(const syntax of ['async','await','let ','?.','??','??=','||=','=>']) assert.ok(probe.includes(syntax),syntax);
});

test('the flag and the check are ES3',()=>{
  for(const code of [flag,check].map(c=>c.replace(/\/\*[\s\S]*?\*\//g,'')))
    for(const bad of ['=>','let ','const ','`','?.','??']) assert.ok(!code.includes(bad),bad);
});
