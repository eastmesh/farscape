// Local offline rendering. No code, sample files, names or message text enter the worker.
(function(){
'use strict';
const rate=22050;
function dayBounds(date){
  const start=new Date(date+'T00:00:00');
  const end=new Date(start);
  end.setDate(end.getDate()+1);
  return [+start/1000,+end/1000];
}
function render({events,seconds,from,to,trim}){
  if(![60,120,240,480].includes(seconds)||!(to>from))throw Error('Invalid time range.');
  events=events.filter(e=>e.time>=from && e.time<to && e.level>0).sort((a,b)=>a.time-b.time);
  if(!events.length)throw Error('No eligible incoming messages for this date.');
  if(trim){from=events[0].time;to=events[events.length-1].time;}
  const count=seconds*rate, samples=new Float32Array(count);
  const active=[];
  let played=0;
  for(const {time,midi,voice,level} of events){
    const at=Math.floor((count-rate)*(time-from)/Math.max(1,to-from));
    while(active.length && active[0]<=at)active.shift();
    if(active.length>=8)continue;
    active.push(at+rate);
    played++;
    const step=2*Math.PI*440*2**((midi-69)/12)/rate;
    const attack=voice==='flute' ? .07 : .012, decay=voice==='pluck'?16:7;
    for(let j=0;j<rate;j++){
      const t=j/rate, wave=Math.sin(j*step);
      const value=voice==='pluck'?2/Math.PI*Math.asin(wave):wave;
      samples[at+j]+=value*level*.18*Math.min(1,t/attack,(1-t)*40)*Math.exp(-t*decay);
    }
  }
  const buffer=new ArrayBuffer(44+count*2), view=new DataView(buffer);
  function text(at,s){for(let i=0;i<s.length;i++)view.setUint8(at+i,s.charCodeAt(i));}
  function u32(at,v){view.setUint32(at,v,true);}
  text(0,'RIFF');u32(4,buffer.byteLength-8);text(8,'WAVEfmt ');u32(16,16);
  view.setUint16(20,1,true);view.setUint16(22,1,true);
  u32(24,rate);u32(28,rate*2);view.setUint16(32,2,true);view.setUint16(34,16,true);
  text(36,'data');u32(40,count*2);
  let peak=1;
  for(const s of samples)peak=Math.max(peak,Math.abs(s));
  for(let i=0;i<count;i++)view.setInt16(44+i*2,Math.round(samples[i]*32767/peak),true);
  return {buffer,played,skipped:events.length-played};
}
if(typeof module!=='undefined')module.exports={render,dayBounds};
else if(typeof document==='undefined'){
  self.onmessage=({data})=>{
    try{const result=render(data);self.postMessage(result,[result.buffer]);}
    catch(error){self.postMessage({error:error.message});}
  };
}else window.DayMix={dayBounds};
})();
