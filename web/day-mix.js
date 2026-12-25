// Local offline rendering worker. No code, sample files, names or message text enter it.
(function(){
'use strict';
function dayBounds(date){
  const start=new Date(date+'T00:00:00');
  const end=new Date(start);
  end.setDate(end.getDate()+1);
  return [+start/1000,+end/1000];
}
if(typeof module!=='undefined')module.exports={render:require('./mix-engine').renderMix,dayBounds};
else if(typeof document==='undefined'){
  importScripts('/mix-engine.js');
  self.onmessage=({data})=>{
    try{
      if(data.loop){
        const loop=self.MixEngine.renderLoop(data.loop);
        self.postMessage(loop,[loop.samples.buffer]);
      }else{
        const result=self.MixEngine.renderMix(data);
        self.postMessage(result,[result.buffer]);
      }
    }catch(error){self.postMessage({error:error.message});}
  };
}else window.DayMix={dayBounds};
})();
