// A single monotonic epoch for live and replay triggers. Backing programs keep their own Strudel clock.
(function(root){
  'use strict';
  const divisions = new Map([['immediate',0],['1/16',.25],['1/8',.5],['1/4',1],['bar',4]]);
  function normalizeGrid({bpm,grid}={}){
    return {bpm:Number.isFinite(bpm)?Math.max(40,Math.min(240,Math.round(bpm))):96,
      grid:divisions.has(grid)?grid:'immediate'};
  }
  function createClock({now=()=>performance.now(),later=setTimeout,clear=clearTimeout}={}){
    let settings=normalizeGrid(),epoch=now(),dropped=0,aligned=false;
    const pending=new Set();
    const beat=()=>60000/settings.bpm;
    function nextBoundary(time){
      const step=divisions.get(settings.grid)*beat();
      if(!step)return time;
      // A tick exactly at a subdivision belongs to it, including at fractional BPM intervals.
      return Math.max(time,epoch+Math.ceil((time-epoch)/step-1e-9)*step);
    }
    function cancel(job){
      if(!pending.delete(job))return;
      clear(job.timer);
    }
    function cancelWhere(predicate){
      for(const job of pending)if(predicate(job))cancel(job);
    }
    function dispatch(job){
      if(!pending.has(job))return;
      const remaining=job.time-now();
      if(remaining>job.lookahead+.5){
        job.timer=later(()=>dispatch(job),remaining-job.lookahead);
        return;
      }
      cancel(job);
      // Background tabs can sleep through many subdivisions. Never replay the backlog.
      if(remaining < -100){dropped++;return;}
      job.callback(job.lookahead?Math.max(0,remaining)/1000:0,job.time);
    }
    function arm(job,time){
      job.time=nextBoundary(time);
      const delay=job.time-time-job.lookahead;
      if(delay<=0)dispatch(job);
      else job.timer=later(()=>dispatch(job),delay);
    }
    function schedule(callback,{key,replay=false,preview=false,lookaheadMs=0}={}){
      const time=now();
      if(preview || settings.grid==='immediate'){
        callback(0,time);
        return ()=>{};
      }
      // Reserve capacity for other tracks and bound per-event scheduling work.
      let count=0;
      for(const job of pending)if(job.key===key)count++;
      if(count>=8 || pending.size>=128){dropped++;return ()=>{};}
      const job={key,replay,callback,lookahead:Number.isFinite(lookaheadMs)?Math.max(0,Math.min(100,lookaheadMs)):0};
      pending.add(job);
      arm(job,time);
      return ()=>cancel(job);
    }
    function configure(patch){
      const next=normalizeGrid({...settings,...patch});
      if(next.bpm===settings.bpm && next.grid===settings.grid)return;
      const time=now();
      // Keep musical phase on tempo changes; recalculate each outstanding trigger exactly once.
      const elapsedBeats=(time-epoch)/beat();
      settings=next;
      epoch=time-elapsedBeats*beat();
      for(const job of [...pending]){
        if(!pending.has(job))continue;
        clear(job.timer);
        if(time-job.time>100){cancel(job);dropped++;continue;}
        arm(job,time);
      }
    }
    // Put a bar line at this moment, so grid triggers follow a backing track that is already playing.
    function align(time){if(Number.isFinite(time)){epoch=time;aligned=true;}}
    function cancelAll(){
      cancelWhere(()=>true);
      if(!aligned)epoch=now();
      dropped=0;
    }
    return {schedule,configure,align,nextBoundary,cancelAll,
      cancelKey:key=>cancelWhere(job=>job.key===key),
      cancelReplay:()=>cancelWhere(job=>job.replay),
      status:()=>({...settings,epoch,queued:pending.size,dropped})};
  }
  if(typeof module!=='undefined' && module.exports)module.exports={createClock,normalizeGrid};
  if(root)root.MixerClock={...createClock(),normalizeGrid};
})(typeof window==='undefined'?null:window);
