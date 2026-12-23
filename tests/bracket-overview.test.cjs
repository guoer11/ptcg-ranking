'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ui=fs.readFileSync('history-knockout.js','utf8'),css=fs.readFileSync('history-center.css','utf8');
const ids=n=>'tw'+String(n).padStart(8,'0'),people=n=>Array.from({length:n},(_,i)=>({rank:i+1,id:ids(i+1),name:i===0?'選手<&>':'選手'+(i+1)}));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const numberOf=(s,re)=>(s.match(re)||[]).length;
function browser({desktop=true,stored=null,role='admin',live=false}={}){
 const elems={},listeners={},storage=new Map(stored?[['ptcg:bracket-view',stored]]:[]),calls=[];
 const media={matches:desktop,addEventListener(_e,cb){this.change=cb;}};
 const el=id=>elems[id]||(elems[id]={id,dataset:{},hidden:false,open:false,innerHTML:'',textContent:'',handlers:{},addEventListener(n,f){this.handlers[n]=f;},querySelector(selector){this.lastSelector=selector;return {scrollIntoView(){}}}});
 const doc={fullscreenEnabled:true,fullscreenElement:null,getElementById:el,addEventListener(n,f){(listeners[n]||=[]).push(f);},exitFullscreen:async()=>{doc.fullscreenElement=null;fire('fullscreenchange');}};
 const fire=(n,detail={})=>{for(const fn of listeners[n]||[])fn({detail});};
 el('historyKnockoutPanel').requestFullscreen=async()=>{doc.fullscreenElement=el('historyKnockoutPanel');fire('fullscreenchange');};
 const archive=(size,title='UBL '+(size===16?'大師組':'少年組'))=>({event:{tid:'12345',title,final_seen_at:'yes'},final:{standings:people(size+1),player_count:size+1,source_status:'official_final'},knockout:null,context:{}});
 const ctx=vm.createContext({window:{matchMedia:()=>media,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}},document:doc,location:{pathname:live?'/pairing.html':'/history.html'},pairingAuthorized:true,pairingAccessRole:role,pairingSession:{access_token:'test',user:{id:'owner'}},setInterval:()=>1,clearInterval(){},console,URL,
 fetch:async(url,opt)=>{if(opt?.method==='POST')calls.push(JSON.parse(opt.body));return {ok:true,json:async()=>({events:[],sources:[]})};}});
 vm.runInContext(ui,ctx);fire('DOMContentLoaded');
 const click=dataset=>el('historyKnockoutBracket').handlers.click({target:{closest:()=>({dataset})}});
 const render=async a=>{fire('archive:loaded',{archive:a,tid:a.event.tid});await tick();};
 return {el,doc,ctx,media,storage,click,render,archive,calls,html:()=>el('historyKnockoutBracket').innerHTML};
}
(async()=>{
 for(const title of ['UBL 孩童組','UBL 少年組','UBL 大師組']){
  const size=title.includes('大師')?16:8,b=browser();
  await b.render(b.archive(size,title));
  assert.equal(b.el('historyKnockoutBracket').dataset.view,'overview');
  assert.equal(numberOf(b.html(),/class="history-overview-slot"/g),size-1);
  assert.equal(numberOf(b.html(),/class="history-overview-stage"/g),size===16?4:3);
  assert.doesNotMatch(b.html(),/data-bracket-pick=|tw00000001|data-top8-history-player/);
  assert.match(b.html(),/選手&lt;&amp;&gt;/);
  b.click({bracketInspect:size===16?'r161':'qf1'});
  assert.equal(b.el('historyKnockoutBracket').dataset.view,'detail');
  assert.match(b.html(),/tw00000001/);assert.match(b.html(),/data-top8-history-player/);
  assert.equal(b.storage.has('ptcg:bracket-view'),false,'inspecting does not change default');
  b.click({bracketView:'detail'});assert.equal(b.storage.get('ptcg:bracket-view'),'detail');
  b.click({bracketView:'overview'});assert.equal(b.storage.get('ptcg:bracket-view'),'overview');
  b.click({bracketFullscreen:'1'});await tick();assert.equal(b.doc.fullscreenElement,b.el('historyKnockoutPanel'));assert.match(b.html(),/離開全螢幕/);
  b.click({bracketFullscreen:'1'});await tick();assert.equal(b.doc.fullscreenElement,null);
  b.media.matches=false;b.media.change();assert.equal(b.el('historyKnockoutBracket').dataset.view,'detail');
  b.media.matches=true;b.media.change();assert.equal(b.el('historyKnockoutBracket').dataset.view,'overview');
  assert.equal(b.calls.length,0,'mode toggles never write bracket data');
 }
 const b=browser({stored:'detail'});await b.render(b.archive(8));assert.equal(b.el('historyKnockoutBracket').dataset.view,'detail');
 const mobile=browser({desktop:false});await mobile.render(mobile.archive(16));assert.equal(mobile.el('historyKnockoutBracket').dataset.view,'detail');assert.doesNotMatch(mobile.html(),/data-bracket-view=/);
 const guest=browser({role:'guest'});await guest.render(guest.archive(8));guest.click({bracketInspect:'qf1'});assert.doesNotMatch(guest.html(),/data-bracket-pick=/);
 const winner=browser();const a=winner.archive(8);a.knockout={podium:{bracket:{winners:{qf1:ids(1)}}}};await winner.render(a);assert.match(winner.html(),/history-overview-player is-winner/);assert.match(winner.html(),/history-overview-player is-eliminated/);
 assert.match(css,/history-overview-stage:not\(:last-child\).*::before/);
 assert.match(css,/#historyKnockoutPanel:fullscreen/);
 const release=fs.readFileSync('site-version.js','utf8').match(/const SITE_VERSION = 'v([^']+)'/)[1];
 for(const p of ['pairing.html','history.html']){const h=fs.readFileSync(p,'utf8');for(const asset of ['history-knockout.js','history-center.css'])assert(h.includes(asset+'?v='+release),'bracket asset must match site version');}
 console.log('PASS: desktop overview for all three divisions, match counts, safe escaped names, detail inspection, saved preference, fullscreen, responsive mobile, guest read-only, unchanged winner state and no writes');
})().catch(e=>{console.error(e);process.exitCode=1;});
