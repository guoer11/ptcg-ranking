'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const base='../supabase/functions/ptcg-official-deck-archive/';

(async()=>{
 const {ORIGIN,validEvent,parseEvent}=await import(base+'source.ts');
 const {verifiedEventRows,discoveryPatch,selectDiscoveryBatch}=await import(base+'source-health.ts');
 const {DECK_LEAGUES,eligibleLeague,AUTO_COMPLETE_AT,nextDeckCheck}=await import(base+'recheck-policy.ts');
 const edge=fs.readFileSync('supabase/functions/ptcg-official-deck-archive/index.ts','utf8');
 const extract=(name,next)=>{
  const from=edge.indexOf('async function '+name+'('),to=edge.indexOf(next,from);
  assert(from>=0&&to>from,`missing production function ${name}`);
  return edge.slice(from,to);
 };
 const code=extract('discover','async function capture(')+extract('cleanupSourceHealthy','async function cleanup(')+extract('discoverDue','async function poll(');
 const deckCode='aBcDeF-GhIjKl-MnOpQr';
 const validHTML=(link='')=>'<h1>2026-27 臺灣高級球聯盟賽</h1><p>2026年12月30日 10:00 - 17:00</p><p>會場</p><h2>活動結果</h2><section><div class="tableRow tableData"><div>tw12345678</div>'+link+'</div></section>';
 const withDeck=validHTML('<a href="/tw/deck-build/recipe/'+deckCode+'/">Deck</a>');
 const secondCode='zYxWvU-TsRqPo-NmLkJi';
 const withTwoDecks=withDeck.replace('</section>','<div class="tableRow tableData"><div>tw87654321</div><a href="/tw/deck-build/recipe/'+secondCode+'/">Deck</a></div></section>');
 const time0=Date.parse('2027-01-04T09:00:00+08:00'), oldSuccess='2026-12-27T12:00:00Z';
 let clock=time0,events=[],entries=[],recipes=[],responses={},requests=[],queries=[];
 const now=()=>new Date(clock).toISOString(),later=m=>new Date(clock+m*60000).toISOString();
 const row=(id,pending=true)=>({event_id:String(id),event_date:'2026-10-30',league:'Ultra',next_check_at:'2027-01-04T00:00:00Z',first_results_at:oldSuccess,checked_at:oldSuccess,result_check_pending:pending});
 function reset(rows){clock=time0;events=rows.map(x=>({...x}));entries=[];recipes=[];responses={};requests=[];queries=[];}
 class Query{
  constructor(table){this.table=table;this.filters=[];this.orders=[];this.cap=Infinity;this.columns='';this.patch=null;this.inserts=null;}
  select(cols){this.columns=cols;return this;}
  update(patch){this.patch=patch;return this;}
  upsert(rows){this.inserts=rows;return this;}
  eq(k,v){this.filters.push(r=>r[k]===v);return this;}
  lte(k,v){this.filters.push(r=>r[k]!=null&&r[k]<=v);return this;}
  not(k,op,v){assert.equal(op,'is');assert.equal(v,null);this.filters.push(r=>r[k]!=null);return this;}
  in(k,values){this.filters.push(r=>values.includes(r[k]));return this;}
  gte(k,v){this.filters.push(r=>r[k]!=null&&r[k]>=v);return this;}
  or(expr){const [a,b]=expr.split(',');const limit=a.slice('next_check_at.lte.'.length),terminal=b.slice('next_check_at.eq.'.length);this.filters.push(r=>r.next_check_at<=limit||r.next_check_at===terminal);return this;}
  order(k,options={}){this.orders.push([k,options.ascending!==false]);return this;}
  limit(n){this.cap=n;return this;}
  then(resolve,reject){return Promise.resolve().then(()=>this.run()).then(resolve,reject);}
  run(){
   queries.push({table:this.table,columns:this.columns,patch:this.patch});
   if(this.inserts){const target=this.table==='official_deck_entries'?entries:recipes;for(const item of this.inserts){if(!target.some(x=>this.table==='official_deck_entries'?x.event_id===item.event_id&&x.player_id===item.player_id:x.code===item.code))target.push({...item});}return {data:[],error:null};}
   assert(['official_deck_events','official_deck_entries'].includes(this.table));
   let rows=(this.table==='official_deck_entries'?entries:events).filter(r=>this.filters.every(f=>f(r)));
   if(this.columns.includes('official_deck_entries!inner'))rows=rows.filter(r=>entries.some(x=>x.event_id===r.event_id));
   rows.sort((a,b)=>{for(const [key,asc] of this.orders){if(a[key]===b[key])continue;return (a[key]<b[key]?-1:1)*(asc?1:-1);}return 0;});
   rows=rows.slice(0,this.cap);
   if(this.patch)for(const r of rows)Object.assign(r,this.patch);
   return {data:rows.map(r=>({...r})),error:null};
  }
 }
 const db={from:table=>new Query(table)};
 const ctx=vm.createContext({db,now,later,today:()=>new Date(clock+8*3600000).toISOString().slice(0,10),
  check:r=>{if(r.error)throw Error(r.error);return r.data;},
  ORIGIN,validEvent,parseEvent,verifiedEventRows,discoveryPatch,selectDiscoveryBatch,DECK_LEAGUES,eligibleLeague,AUTO_COMPLETE_AT,nextDeckCheck,
  get:async url=>{const id=url.match(/\/event-search\/(\d+)\//)?.[1];assert(id);requests.push(id);const html=responses[id];if(html instanceof Error)throw html;return {text:async()=>html||validHTML()};},
  console:{warn(){},log(){}},Date:class extends Date{static now(){return clock;}}});
 vm.runInContext(stripTypeScriptTypes(code)+'\n;globalThis.api={discover,discoverDue,cleanupSourceHealthy};',ctx);
 const api=ctx.api;
 reset([row(1),row(2),row(3),row(4,false),row(5,false)]);
 await api.discoverDue();assert.deepEqual(requests,['1','4']);
 assert.equal(events[0].result_check_pending,true);assert.equal(events[0].checked_at,oldSuccess);
 reset([row(1),row(2),row(3),row(4,false)]);
 await api.discoverDue('',true);assert.deepEqual(requests,['1','2']);
 reset([row(4,false),row(5,false)]);await api.discoverDue();assert.deepEqual(requests,['4','5']);
 reset([row(1),row(2)]);await api.discoverDue('2');assert.deepEqual(requests,['2']);
 reset([row(1)]);responses['1']='<h1>系統維護中</h1>';
 await api.discoverDue('1');assert.equal(events[0].checked_at,oldSuccess);assert.equal(events[0].result_check_pending,true);
 assert.equal(events[0].next_check_at,later(20));assert.equal(entries.length,0);
 clock+=21*60000;responses['1']=validHTML();
 await api.discoverDue('1');assert.equal(events[0].checked_at,oldSuccess);assert.equal(events[0].result_check_pending,true);
 assert.equal(events[0].next_check_at,nextDeckCheck(oldSuccess,clock));assert.equal(entries.length,0);
 clock=Date.parse(events[0].next_check_at)+60000;responses['1']=withDeck;
 await api.discoverDue('1');assert.equal(events[0].result_check_pending,false);assert.equal(events[0].checked_at,now());
 assert.equal(entries.length,1);assert.equal(recipes.length,1);assert.equal(entries[0].code,deckCode);
 // An old event is eligible for later batches even with pending=false.
 clock=Date.parse(events[0].next_check_at)+60000;responses['1']=withTwoDecks;
 await api.discoverDue();assert.equal(entries.length,2);assert.equal(recipes.length,2);
 clock=Date.parse(events[0].next_check_at)+60000;const writesBefore=entries.length;
 await api.discoverDue();assert.equal(entries.length,writesBefore);assert.equal(recipes.length,2);
 reset([{...row(1),league:'Great'}, {...row(2),league:'Premier'}, {...row(3),league:'Master'}]);
 await api.discoverDue();assert.deepEqual(requests,['2','3']);
 requests=[];await api.discoverDue('1');assert.deepEqual(requests,[]);
 // Old finite due work is recovered once, even when the final checkpoint
 // collided with maintenance; a successful zero-link result closes it too.
 reset([{...row(1),first_results_at:'2026-06-01T00:00:00Z'}]);
 responses['1']=Error('HTTP 503');
 await api.discoverDue();assert.deepEqual(requests,['1']);assert.equal(events[0].next_check_at,later(20));
 clock+=21*60000;responses['1']=validHTML();
 await api.discoverDue();assert.deepEqual(requests,['1','1']);assert.equal(events[0].next_check_at,AUTO_COMPLETE_AT);
 clock+=24*3600000;await api.discoverDue();assert.deepEqual(requests,['1','1']);
 responses['1']=Error('HTTP 503');await api.discoverDue('1');assert.deepEqual(requests,['1','1','1']);assert.equal(events[0].next_check_at,AUTO_COMPLETE_AT);
 reset([row(1),row(2),row(3),row(4)]);events.forEach((r,i)=>{r.checked_at=`2026-12-${String(27-i).padStart(2,'0')}T12:00:00Z`;});
 assert.equal(await api.cleanupSourceHealthy(),false);assert.deepEqual(requests,[]);
 entries.push({event_id:'4',code:deckCode});responses['4']=withDeck;
 assert.equal(await api.cleanupSourceHealthy(),true);assert.deepEqual(requests,['4']);
 assert(queries.some(q=>q.columns.includes('official_deck_entries!inner')));
 console.log('PASS: production discovery functions with mock DB/HTTP — reserved slots, priority-only, spare capacity, targeted event, maintenance → zero links → recovery, known-link cleanup probe');
})().catch(e=>{console.error(e);process.exitCode=1;});
