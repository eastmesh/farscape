const test=require('node:test'),assert=require('node:assert/strict');
const {addressBookDestinations,readPeople,bookRows,bookExpansion}=require('./address-book.js');

test('links follow verified chat identities across renames, slot rotation and reused IDs',()=>{
  const entries=[{kind:'channel',id:0,name:'#town'},{kind:'channel',id:2,name:'pending'},{kind:'dm',id:5,name:'Portable'},{kind:'room',id:6,name:'Club'}];
  const choices=addressBookDestinations(entries,new Map([[0,'town']]),new Map([[5,'radio'],[6,'room']]),false);
  assert.equal(choices.size,3,'unverified channel omitted');
  const links=Array.from(choices.values(),({key,kind,name})=>({key,kind,name}));
  const [person]=readPeople(JSON.stringify([{name:'Morgan',links}]));
  const changed=addressBookDestinations([{kind:'channel',id:0,name:'#new'},{kind:'channel',id:8,name:'Town renamed'}],new Map([[0,'new'],[8,'town']]),new Map(),false);
  assert.equal(changed.get(person.links[0].key).id,8);
  assert.equal(changed.get(person.links[0].key).name,'Town renamed');
  assert.ok(!changed.has(person.links[1].key),'missing chats do not point to a reused destination');
  assert.equal(person.links[1].name,'Portable','the last name is kept');
});

test('book data permits unlinked people and rejects damaged records instead of overwriting them',()=>{
  assert.deepEqual(readPeople(null),[]);
  assert.equal(readPeople('[{"name":"Jo","links":[]}]')[0].name,'Jo');
  for(const raw of ['not JSON','null','[{"name":"Jo","links":[null]}]','[{"name":"Jo","links":[{"kind":"room","key":"dm:4","name":"Test"}]}]']){
    assert.throws(()=>readPeople(raw));
  }
});

test('a person expands to all linked chats, preserving unavailable contacts and resolving new IDs',()=>{
  const people=[{name:'Jo',links:[]},{name:'Morgan',links:[
    {kind:'dm',key:'dm:node',name:'Old name',id:2},
    {kind:'room',key:'room:club',name:'Club',id:4},
    {kind:'channel',key:'channel:tools',name:'#tools'}
  ]}];
  const available=addressBookDestinations([{id:0,name:'#tools',kind:'channel'},{id:4,name:'Radio',kind:'dm'}],
    new Map([[0,'tools']]),new Map([[4,'node']]),false);
  const {rows,linked}=bookRows(people,available,'morgan');
  assert.deepEqual([...linked],[4,0]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].index,1);
  assert.deepEqual(rows[0].links.map(l=>[l.name,l.id]),[['Radio',4],['Club',undefined],['#tools',0]]);
  assert.equal(bookRows(people,available,'radio').rows[0].links.length,3);
  assert.equal(bookRows(people,available,'room').rows.length,1);
  assert.equal(bookRows(people,available,'old name').rows.length,0);
  assert.deepEqual(bookRows(people,available,'jo').rows[0].links,[]);
});

test('names start collapsed and stay independent through redraws and temporary searches',()=>{
  const book=[{name:'Jo'},{name:'Jo'}],side=bookExpansion(),dialog=bookExpansion();
  assert.equal(side(book,'').isOpen(0),false);
  side(book,'').toggle(0,true);
  assert.equal(side(book,'').isOpen(0),true);
  assert.equal(side(book,'').isOpen(1),false);
  assert.equal(dialog(book,'').isOpen(0),false);
  assert.equal(side(book,'jo').isOpen(1),true);
  side(book,'jo').toggle(0,false);
  assert.equal(side(book,'jo').isOpen(0),false);
  assert.equal(side(book,'').isOpen(0),true);
  assert.equal(side(book,'').isOpen(1),false);
  assert.equal(side([...book],'').isOpen(0),false,'switching books resets expansion');
});
