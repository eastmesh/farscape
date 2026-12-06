"use strict";
// Small polyfills for older browsers (e.g. Chrome/Brave before 97, Safari before 15.4)
// still found on older Macs and tablets. Each one only fills a gap; modern browsers
// keep their native implementations. Loaded before every other script.
(function(){
  const define=(target,name,value)=>{
    if(target && typeof target[name]!=='function') Object.defineProperty(target,name,{value,writable:true,configurable:true,enumerable:false});
  };
  const toIndex=(len,n)=>{n=Math.trunc(Number(n))||0;return n<0?len+n:n;};
  const typed=typeof Int8Array!=='undefined'?Object.getPrototypeOf(Int8Array.prototype):null;
  function at(n){const len=this.length>>>0,i=toIndex(len,n);return i<0||i>=len?undefined:this[i];}
  function findLastIndex(fn,thisArg){for(let i=(this.length>>>0)-1;i>=0;i--) if(fn.call(thisArg,this[i],i,this)) return i;return -1;}
  function findLast(fn,thisArg){for(let i=(this.length>>>0)-1;i>=0;i--) if(fn.call(thisArg,this[i],i,this)) return this[i];return undefined;}
  for(const proto of [Array.prototype,typed && typed.prototype ? typed.prototype : typed]) {
    if(!proto) continue;
    define(proto,'at',at);
    define(proto,'findLast',findLast);
    define(proto,'findLastIndex',findLastIndex);
  }
  define(String.prototype,'at',function(n){const s=String(this),i=toIndex(s.length,n);return i<0||i>=s.length?undefined:s[i];});
  define(Object,'hasOwn',(obj,key)=>Object.prototype.hasOwnProperty.call(Object(obj),key));
})();
