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

const bookLabels={dm:'Companion',channel:'Channel',room:'Room'};
function bookLinkMatches(link,query){
  return [link.name,bookLabels[link.kind]].some(text=>text.toLowerCase().includes(query));
}

// Resolve each saved link against the current radio. Never use an old runtime
// ID, even if another chat has since taken the same slot or display name.
function bookRows(people,available,query){
  const rows=[],linked=new Set();
  people.forEach((person,index)=>{
    const nameMatch=person.name.toLowerCase().includes(query);
    const links=person.links.map(({key,kind,name})=>available.get(key)||{key,kind,name});
    if(!nameMatch && !links.some(link=>bookLinkMatches(link,query)))return;
    if(query && nameMatch)for(const link of links)if(link.id!=null)linked.add(link.id);
    rows.push({person,index,links});
  });
  return {rows,linked};
}

// Keep expansion in memory through radio polls. A search temporarily opens
// matches without changing which names were expanded before the search.
function bookExpansion(){
  let source,search,normal,searchResults;
  return (snapshot,query)=>{
    if(snapshot!==source){source=snapshot;normal=new Map();searchResults=new Map();}
    if(search!==query){search=query;searchResults=new Map();}
    const state=query?searchResults:normal;
    return {
      isOpen:index=>state.get(index)??Boolean(query),
      toggle:(index,open)=>state.set(index,open)
    };
  };
}

function installAddressBook(){
  const dialog=$('addressBook'),browse=$('bookBrowse'),editor=$('bookEdit');
  const name=$('bookName'),search=$('bookSearch'),filter=$('bookFilter'),error=$('bookError');
  const dialogExpansion=bookExpansion(),sideExpansion=bookExpansion();
  const currentKey=()=>{
    const radio=live?lastState?.radioIdentity:'demo';
    return radio?'farscape.address-book.v1.'+radio:null;
  };
  const destinations=(entries=destinationEntries())=>addressBookDestinations(entries,channelPreferenceIds,contactPreferenceIds,!live);
  const byName=(a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base',numeric:true});
  let storageKey,original,people,editing,choices,selected;
  let cachedKey,cachedRaw,cachedPeople,revision=0;
  function stored(key){
    const raw=localStorage.getItem(key);
    if(key!==cachedKey || raw!==cachedRaw){
      cachedPeople=readPeople(raw);
      cachedKey=key;cachedRaw=raw;revision++;
    }
    return cachedPeople;
  }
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
        people=stored(storageKey);
        original=cachedRaw;
        $('bookAdd').disabled=false;
      }else error.textContent='Connect a radio and reopen the address book.';
    }catch{error.textContent='Could not read this address book. Check browser storage.';}
    renderPeople();
    search.focus();
  }
  function openChat(link,key){
    const target=currentKey()===key && destinations().get(link.key);
    if(!target){
      if(dialog.open)error.textContent='This chat is no longer available on this radio.';
      else renderChatSideNow();
      return;
    }
    if(dialog.open)dialog.close();
    closeChatPicker();
    if($('radio').open)$('radio').close();
    if(mode!=='chat')view('chat');
    openConversation(target.id);
  }
  function personList({person,index,links},state,key,sidebar){
    const group=element('details','',sidebar?'side-group book-group':'book-group');
    const summary=element('summary','');
    summary.append(element('strong',person.name,'side-name'),element('span',String(links.length),'side-count'));
    summary.lastChild.setAttribute('aria-label',links.length+' linked chat'+(links.length===1?'':'s'));
    if(sidebar)summary.dataset.sideKey='person:'+index;
    group.append(summary);
    group.open=state.isOpen(index);
    group.ontoggle=()=>{if(group.isConnected)state.toggle(index,group.open);};
    for(const link of links){
      const button=element('button','','book-chat');
      button.type='button';button.disabled=link.id==null;
      button.append(element('span',link.name),element('small',bookLabels[link.kind]+(button.disabled?' · Unavailable':'')));
      if(sidebar && !button.disabled){
        button.dataset.sideKey='person:'+index+':'+link.id;
        button.setAttribute('aria-pressed',String(link.id===activeChannel && !repeaterAdminKey()));
        const unread=chatUnreadCount(link.id);
        if(unread){
          const badge=element('span',String(unread),'unread-count');
          badge.setAttribute('aria-label',unread+' unread');button.append(badge);
        }
      }
      button.onclick=()=>openChat(link,key);
      group.append(button);
    }
    if(!links.length)group.append(element('p','No linked chats','muted side-empty'));
    return group;
  }
  function renderPeople(){
    const list=$('bookPeople'),query=search.value.trim().toLowerCase();
    const state=dialogExpansion(people,query);
    list.replaceChildren();
    for(const row of bookRows(people,destinations(),query).rows){
      const card=element('section','','book-person'),edit=element('button','Edit','book-edit');
      edit.type='button';edit.setAttribute('aria-label','Edit '+row.person.name);
      edit.onclick=()=>editPerson(row.person);
      card.append(personList(row,state,storageKey,false),edit);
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
    for(const chat of [...choices.values()].filter(c=>bookLinkMatches(c,query)).sort(byName)){
      const label=element('label'),check=element('input');
      check.type='checkbox';check.checked=selected.has(chat.key);
      check.onchange=()=>{
        if(check.checked)selected.add(chat.key);else selected.delete(chat.key);
        selectionCount();
      };
      label.append(check,element('span',chat.name),element('small',bookLabels[chat.kind]+(chat.id==null?' · Unavailable':'')));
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
  window.addEventListener('storage',event=>{
    if(event.key===null || event.key===currentKey())renderChatSideNow();
  });
  return (query,entries,show)=>{
    const key=currentKey();
    if(!key)return {empty:'Connect a radio to see your address book.'};
    let saved;
    try{saved=stored(key);}catch{return {empty:'Could not read the address book.'};}
    const available=saved.length?destinations(entries):new Map();
    const {rows,linked}=bookRows(saved,available,query);
    const state=sideExpansion(saved,query);
    const groups=show?rows.map(row=>personList(row,state,key,true)):[];
    if(show && !saved.length && !query){
      const add=element('button','+ Add person','book-chat');
      add.type='button';add.setAttribute('aria-haspopup','dialog');
      add.onclick=()=>{open();if(!$('bookAdd').disabled)editPerson(null);};
      groups.push(add);
    }
    return {groups,linked,revision,count:rows.length,empty:'No people match.'};
  };
}
if(typeof module!=='undefined')module.exports={addressBookDestinations,readPeople,bookRows,bookExpansion};
else {
  window.addressBookSidebar=installAddressBook();
  // app.js may already have drawn the panel before this script loaded.
  renderChatSideNow();
}
