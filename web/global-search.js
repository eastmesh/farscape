/* Search the message history already loaded by the client. */
(function(){
  'use strict';
  function matchMessages(messages,query,field,titleFor){
    const term=String(query||'').trim().toLocaleLowerCase();if(!term)return [];
    const includes=value=>String(value||'').toLocaleLowerCase().includes(term);
    const all=field==='all',channelMatches=new Map();
    return messages.filter(m=>{
      if(all || field==='channel'){
        if(!channelMatches.has(m[0]))channelMatches.set(m[0],includes(titleFor(m[0])));
        if(channelMatches.get(m[0]))return true;
      }
      return ((all || field==='sender') && includes(m[2])) ||
             ((all || field==='content') && includes(m[3]));
    }).sort((a,b)=>b[1]-a[1] || (b[4]??0)-(a[4]??0));
  }
  function messageIdentity(m){return {channel:m[0],id:m[4],time:m[1],sender:m[2],text:m[3]};}
  function resolveMessage(messages,key){return messages.find(m=>m[0]===key.channel && (key.id!=null ? m[4]===key.id : m[4]==null && m[1]===key.time && m[2]===key.sender && m[3]===key.text))||null;}
  if(typeof module!=='undefined' && module.exports)module.exports={matchMessages,messageIdentity,resolveMessage};
  if(typeof document==='undefined')return;
  const dialog=document.getElementById('globalSearchDialog'),input=document.getElementById('globalSearchInput'),field=document.getElementById('globalSearchField'),results=document.getElementById('globalSearchResults'),status=document.getElementById('globalSearchStatus');
  let timer=0;
  function render(){
    clearTimeout(timer);timer=0;const query=input.value.trim();
    results.replaceChildren();
    if(!query){status.textContent='Enter a search term.';return;}
    const matches=matchMessages(data,query,field.value,title),limit=100;
    status.textContent=matches.length ? `${matches.length} ${matches.length===1?'match':'matches'}${matches.length>limit?`; showing the newest ${limit}`:''}.` : 'No matches in loaded history.';
    const fragment=document.createDocumentFragment();
    for(const message of matches.slice(0,limit)){
      const key=messageIdentity(message),button=document.createElement('button'),meta=document.createElement('small'),body=document.createElement('span');
      button.type='button';meta.textContent=`${title(message[0])||'Conversation'} · ${message[2]||'Unknown'} · ${clock(message[1])}`;body.textContent=message[3]||'';button.append(meta,body);
      button.addEventListener('click',()=>{
        const current=resolveMessage(data,key);
        if(!current){status.textContent='That message is no longer in loaded history. Search again to refresh results.';return;}
        dialog.close();focusedTrackKey=null;document.getElementById('exitTrackFocus').hidden=true;
        if(hiddenTracks.has(trackKey(trackKind(current[0]),current[0])))showAllOverride=true;
        if(mode!=='timeline')view('timeline');
        inspect([current],current);
        if(window.matchMedia('(max-width:580px)').matches)setTimeout(()=>openMessageZoom(current),0);else openMessageZoom(current);
      });
      fragment.append(button);
    }
    results.append(fragment);
  }
  function schedule(){clearTimeout(timer);timer=setTimeout(render,80);}
  dialog.addEventListener('close',()=>{clearTimeout(timer);timer=0;});
  input.addEventListener('input',schedule);field.addEventListener('change',render);
  document.getElementById('globalSearchClose').addEventListener('click',()=>dialog.close());
  window.openGlobalSearch=()=>{if(dialog.open){input.focus();return;}if(document.querySelector('dialog[open]'))return;render();dialog.showModal();input.focus();};
  document.getElementById('globalSearchButton').addEventListener('click',window.openGlobalSearch);
})();
