// People are private to this browser and radio. Persist opaque conversation
// identifiers and display names, never slot numbers, runtime IDs or channel keys.
'use strict';
function addressBookDestinations(entries, channelIds, contactIds, demo) {
  const destinations=new Map();
  for(const {kind,id,name} of entries){
    const preference=(kind==='channel'?channelIds:contactIds).get(id);
    if(!preference && !demo)continue; // An unverified channel may change at readback.
    const key=kind+':'+(preference||'demo:'+id);
    destinations.set(key,{key,kind,name,id});
  }
  return destinations;
}

function readPeople(raw) {
  if(raw===null)return [];
  const people=JSON.parse(raw);
  const validLink=l=>l && typeof l.key==='string' && ['channel','dm','room'].includes(l.kind)
    && l.key.startsWith(l.kind+':') && typeof l.name==='string';
  if(!Array.isArray(people) || !people.every(p=>p && typeof p.name==='string' && Array.isArray(p.links) && p.links.every(validLink))){
    throw Error('Invalid address book');
  }
  return people;
}

function installAddressBook(){
  const dialog=$('addressBook'),browse=$('bookBrowse'),editor=$('bookEdit');
  const name=$('bookName'),search=$('bookSearch'),filter=$('bookFilter'),error=$('bookError');
  const labels={dm:'Companion',channel:'Channel',room:'Room'};
  const currentKey=()=>{
    const radio=live?lastState?.radioIdentity:'demo';
    return radio?'farscape.address-book.v1.'+radio:null;
  };
  const destinations=()=>addressBookDestinations(destinationEntries(),channelPreferenceIds,contactPreferenceIds,!live);
  const byName=(a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base',numeric:true});
  const matches=(item,query)=>[item.name,labels[item.kind]].some(value=>value.toLowerCase().includes(query));
  let storageKey,original,people,editing,choices,selected;
  function open(){
    storageKey=currentKey();
    dialog.showModal();
    search.value='';
    showPeople();
  }
  function showPeople(){
    editor.hidden=true;browse.hidden=false;error.textContent='';
    $('bookTitle').textContent='Address book';
    $('bookAdd').disabled=true;
    people=[];
    try{
      if(storageKey && currentKey()===storageKey){
        original=localStorage.getItem(storageKey);
        people=readPeople(original);
        $('bookAdd').disabled=false;
      }else error.textContent='Connect a radio and reopen the address book.';
    }catch{error.textContent='Could not read this address book. Check browser storage.';}
    renderPeople();
    search.focus();
  }
  function openChat(link){
    const target=destinations().get(link.key);
    if(!target || currentKey()!==storageKey){error.textContent='This chat is no longer available on this radio.';return;}
    dialog.close();closeChatPicker();
    if($('radio').open)$('radio').close();
    if(mode!=='chat')view('chat');
    openConversation(target.id);
  }
  function renderPeople(){
    const list=$('bookPeople'),query=search.value.trim().toLowerCase(),available=destinations();
    list.replaceChildren();
    for(const person of people){
      const links=person.links.map(link=>available.get(link.key)||link);
      if(!person.name.toLowerCase().includes(query) && !links.some(link=>matches(link,query)))continue;
      const card=element('section','','book-person'),heading=element('div','','book-heading');
      const edit=element('button','Edit');
      edit.type='button';edit.setAttribute('aria-label','Edit '+person.name);
      edit.onclick=()=>editPerson(person);
      heading.append(element('h3',person.name),edit);
      card.append(heading);
      for(const link of links){
        const button=element('button','','book-chat');
        button.type='button';button.disabled=!available.has(link.key);
        button.append(element('span',link.name),element('small',labels[link.kind]+(button.disabled?' · Unavailable':'')));
        button.onclick=()=>openChat(link);
        card.append(button);
      }
      if(!links.length)card.append(element('span','No linked chats','muted'));
      list.append(card);
    }
    if(!list.children.length && !error.textContent)list.append(element('p',query?'No matches.':'Add a person to keep their chats together.','muted'));
  }
  function editPerson(person){
    if(storageKey!==currentKey()){showPeople();return;}
    editing=person;
    name.value=person?.name||'';filter.value='';error.textContent='';
    $('bookTitle').textContent=person?'Edit person':'Add person';
    $('bookDelete').hidden=!person;
    selected=new Set(person?.links.map(l=>l.key));
    choices=destinations();
    for(const link of person?.links||[])if(!choices.has(link.key))choices.set(link.key,link);
    browse.hidden=true;editor.hidden=false;
    renderChoices();name.focus();
  }
  function selectionCount(){
    $('bookSelection').textContent='Linked chats ('+selected.size+')';
  }
  function renderChoices(){
    const list=$('bookChoices'),query=filter.value.trim().toLowerCase();
    list.replaceChildren();selectionCount();
    for(const chat of [...choices.values()].filter(c=>matches(c,query)).sort(byName)){
      const label=element('label'),check=element('input');
      check.type='checkbox';check.checked=selected.has(chat.key);
      check.onchange=()=>{
        if(check.checked)selected.add(chat.key);else selected.delete(chat.key);
        selectionCount();
      };
      label.append(check,element('span',chat.name),element('small',labels[chat.kind]+(chat.id==null?' · Unavailable':'')));
      list.append(label);
    }
    if(!list.children.length)list.append(element('p',query?'No matching chats.':'No conversations available yet. You can link chats later.','muted'));
  }
  function save(remove){
    if(storageKey!==currentKey()){error.textContent='The radio changed. Reopen the address book.';return;}
    const next=people.filter(p=>p!==editing);
    if(!remove){
      if(!name.value.trim()){error.textContent='Enter a name.';name.focus();return;}
      const links=Array.from(selected,key=>{
        const {kind,name}=choices.get(key);
        return {key,kind,name};
      });
      next.push({name:name.value.trim(),links});
    }
    try{
      if(localStorage.getItem(storageKey)!==original){error.textContent='The address book changed in another tab. Cancel and reopen this entry.';return;}
      localStorage.setItem(storageKey,JSON.stringify(next.sort(byName)));
    }catch{error.textContent='Could not save. Check browser storage and try again.';return;}
    search.value='';showPeople();renderChatSideNow();
  }
  $('chatAddressBook').onclick=$('contactsAddressBook').onclick=open;
  $('bookClose').onclick=()=>dialog.close();
  $('bookAdd').onclick=()=>editPerson(null);
  $('bookCancel').onclick=showPeople;
  $('bookDelete').onclick=()=>{if(editing && confirm('Delete '+editing.name+' from this address book? Their chats will be kept.'))save(true);};
  editor.onsubmit=event=>{event.preventDefault();save(false);};
  search.oninput=renderPeople;filter.oninput=renderChoices;
  dialog.oncancel=event=>{if(!editor.hidden){event.preventDefault();showPeople();}};
  // Search by a person's name in the ordinary Conversations panel too.
  return query=>{
    const ids=new Set(),key=currentKey();
    if(!query || !key)return ids;
    try{
      const matches=readPeople(localStorage.getItem(key)).filter(p=>p.name.toLowerCase().includes(query));
      if(matches.length){
        const available=destinations();
        for(const person of matches)for(const link of person.links){
          const chat=available.get(link.key);
          if(chat)ids.add(chat.id);
        }
      }
    }catch{} // A storage error must not prevent normal chat searches.
    return ids;
  };
}
if(typeof module!=='undefined')module.exports={addressBookDestinations,readPeople};
else window.addressBookMatches=installAddressBook();
