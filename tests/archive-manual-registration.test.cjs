'use strict';
const assert=require('node:assert/strict');
const {source,status,visibleRows,mount}=require('../archive-manual-registration.js');
const good='https://tcg.sfc-jpn.jp/tourround.asp?tid=12345&kno=2&Page=1';
assert.deepEqual(source(good),{tid:'12345',url:'https://tcg.sfc-jpn.jp/tour.asp?tid=12345'});
for(const url of ['','https://example.com/tour.asp?tid=123','http://tcg.sfc-jpn.jp/tour.asp?tid=123','https://tcg.sfc-jpn.jp.evil.test/tour.asp?tid=123','https://user@tcg.sfc-jpn.jp/tour.asp?tid=123','https://tcg.sfc-jpn.jp/tour.asp?tid=3000442','https://tcg.sfc-jpn.jp/tour.asp?tid=123&tid=456','https://tcg.sfc-jpn.jp/other.asp?tid=123'])assert.throws(()=>source(url));
assert.equal(status({status:'completed'}),'已完成封存');
assert.equal(status({status:'expired',final_seen_at:null}),'已停止回查（逾期）');
assert.match(status({status:'collecting',last_error:'x'}),/異常/);
assert.match(status({status:'collecting',final_seen_at:'yes'}),/最終排名/);
assert.match(status({status:'collecting',last_round:4}),/Round 4/);
assert.equal(visibleRows([...Array.from({length:8},(_,i)=>({tid:String(i),status:'completed'})),{tid:'9',status:'collecting'}]).length,6);
class El{
  constructor(){this.value='';this.textContent='';this.dataset={};this.children=[];this.handlers={};this.disabled=false;this.attrs={};}
  addEventListener(name,handler){this.handlers[name]=handler;}
  setAttribute(key,v){this.attrs[key]=v;}
  replaceChildren(){this.children=[];}
  append(...nodes){this.children.push(...nodes);}
  fire(name){return this.handlers[name]({preventDefault(){}});}
}
const elements=Object.fromEntries(['Form','Url','Button','Status','List'].map(s=>['matchArchiveRegister'+s,new El()]));
const doc={getElementById:id=>elements[id],createElement:()=>new El()};
const form=elements.matchArchiveRegisterForm,input=elements.matchArchiveRegisterUrl,button=elements.matchArchiveRegisterButton,feedback=elements.matchArchiveRegisterStatus,list=elements.matchArchiveRegisterList;
let user='admin1',admin=true,events=[],calls=[],inspects=[],unsaved=false,fail=false,failReload=false,changeDuringWrite=false;
const ctl=mount({doc,request:async(action,extra)=>{calls.push([action,extra]);if(changeDuringWrite){user='guest2';admin=false;}if(fail)throw Error('network');const tid=source(extra.url).tid;events.push({tid,status:'collecting'});return {ok:true,tid};},reload:async()=>{if(failReload)throw Error('list');return events;},currentUser:()=>user,isAdmin:()=>admin,getArchives:()=>events,inspect:async tid=>inspects.push(tid),hasUnsaved:()=>unsaved});
(async()=>{
 ctl.render();assert.equal(button.disabled,false);
 input.value=good;await form.fire('submit');assert.deepEqual(calls,[['register',{url:'https://tcg.sfc-jpn.jp/tour.asp?tid=12345'}]]);assert.match(feedback.textContent,/封存中/);assert.equal(input.value,'');assert.equal(list.children.length,1);await list.children[0].children[0].fire('click');assert.deepEqual(inspects,['12345']);
 // Registering another division/TID does not replace the first or create a watch.
 input.value=good.replace('12345','23456');await form.fire('submit');assert.equal(events.length,2);assert.equal(calls.length,2);
 input.value=good;await form.fire('submit');assert.equal(calls.length,2,'known TID is idempotent');
 events[0].status='expired';input.value=good;await form.fire('submit');assert.match(feedback.textContent,/不會重新啟動/);assert.equal(calls.length,2);
 unsaved=true;input.value=good.replace('12345','34567');await form.fire('submit');assert.equal(calls.length,2);unsaved=false;
 input.value='https://example.test/tour.asp?tid=1';await form.fire('submit');assert.equal(calls.length,2);
 fail=true;input.value=good.replace('12345','34567');await form.fire('submit');assert.match(feedback.textContent,/尚未確認登記成功/);assert.equal(button.disabled,false);fail=false;
 failReload=true;input.value=good.replace('12345','45678');await form.fire('submit');assert.match(feedback.textContent,/已登記，但清單更新失敗/);failReload=false;
 admin=false;user='guest1';ctl.render();input.value=good;await form.fire('submit');assert.equal(button.disabled,true);assert.equal(list.children.length,0);assert.equal(calls.length,4);
 admin=true;user='admin1';ctl.render();changeDuringWrite=true;input.value=good.replace('12345','56789');await form.fire('submit');ctl.render();assert.equal(button.disabled,true);assert.equal(list.children.length,0);assert.equal(feedback.textContent,'');
 assert(calls.every(([action,payload])=>action==='register'&&Object.keys(payload).join(',')==='url'));
 console.log('PASS: source URL validation, status labels, multiple TIDs, idempotency, no watch/notification, admin guard, unsaved protection, failure and account-switch handling');
})().catch(e=>{console.error(e);process.exitCode=1;});
