const test=require('node:test'),assert=require('node:assert/strict');
const {addressBookDestinations,readPeople}=require('./address-book.js');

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
