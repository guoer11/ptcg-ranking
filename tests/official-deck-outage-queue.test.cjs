'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const A='aBcDeF-GhIjKl-MnOpQr',B='zYxWvU-TsRqPo-NmLkJi',C='aaaaaa-bbbbbb-cccccc';
const eligible=['Ultra','Premier','Master'];
const clone=o=>JSON.parse(JSON.stringify(o));
const read=p=>fs.readFileSync(p,'utf8');

(async()=>{
 const source=read('supabase/functions/ptcg-official-deck-archive/index.ts');
 const start=source.indexOf('async function poll('),end=source.indexOf('Deno.serve(',start);
 assert(start>=0&&end>start);
 const all=[{code:A,league:['Great']},{code:B,league:['Great','Ultra']},{code:C,league:['Master']}].map(x=>({...x,attempts:0,next_attempt_at:'2027-01-03T00:00:00Z',captured_at:null,cards:null}));
 let discovery=[],probe=false,firstFail=false,probes=0,captures=[],filterUsed=0;
 const fresh=()=>{captures=[];probes=0;filterUsed=0;};
 class Query{
  constructor(table){this.table=table;this.filters=[];this.max=Infinity;}
  select(){return this;}
  eq(k,v){this.filters.push(r=>r[k]===v);return this;}
  is(k,v){return this.eq(k,v);}
  lte(k,v){this.filters.push(r=>r[k]<=v);return this;}
  in(k,v){
   if(k==='official_deck_entries.official_deck_events.league'){filterUsed++;this.filters.push(r=>r.league.some(x=>v.includes(x)));}
   else this.filters.push(r=>v.includes(r[k]));
   return this;
  }
  order(){return this;}
  limit(n){this.max=n;return this;}
  then(res,rej){const data=this.table==='official_deck_recipes'?all.filter(r=>this.filters.every(f=>f(r))).slice(0,this.max):[];return Promise.resolve({data,error:null}).then(res,rej);}
 }
 const ctx=vm.createContext({DECK_LEAGUES:eligible,now:()=> '2027-01-04T00:00:00Z',db:{from:t=>new Query(t)},check:r=>r.data,
  discoverDue:async()=>discovery,cleanupSourceHealthy:async limit=>{assert.equal(limit,1);probes++;return probe;},
  capture:async row=>{captures.push(row.code);return firstFail?{error:'maintenance HTML'}:{saved:true,code:row.code};}});
 vm.runInContext(stripTypeScriptTypes(source.slice(start,end))+'\n;globalThis.pollTest=poll;',ctx);
 const poll=ctx.pollTest;
 // Explicit-code requests cannot bypass the eligible-link rule.
 fresh();probe=true;await poll('',A);assert.deepEqual(captures,[]);assert.equal(probes,0);assert(filterUsed);
 fresh();discovery=[{event:'1',error:'HTTP 503'}];await poll('','');assert.deepEqual(captures,[]);assert.equal(probes,0);
 fresh();discovery=[];probe=false;await poll('','');assert.deepEqual(captures,[]);assert.equal(probes,1);
 fresh();probe=true;firstFail=true;await poll('','');assert.deepEqual(captures,[B]);
 fresh();firstFail=false;await poll('','');assert.deepEqual(captures,[B,C]);assert.equal(probes,1);
 fresh();discovery=[{event:'1',source_verified:true,added:0}];probe=false;await poll('','');assert.deepEqual(captures,[B,C]);assert.equal(probes,0);
 // Execute the production preview handler with fake DB/Storage/HTTP.
 const previewSource=read('supabase/functions/ptcg-official-deck-preview/index.ts');
 let handler,clock=Date.parse('2027-01-04T00:00:00Z'),imageMode='maintenance',cached=false,uploads=[],fetches=[],writes=[],links=[];
 const rows=all.map(x=>({code:x.code,image_path:null,preview_path:null,preview_next_attempt_at:'2027-01-03T00:00:00Z'}));
 let previewRows=rows;
 const png=new Uint8Array(32);png.set([137,80,78,71,13,10,26,10]);
 class PreviewQuery{
  constructor(t){this.t=t;this.filters=[];this.patch=null;}
  select(){return this;}
  in(k,v){this.filters.push(r=>k==='official_deck_events.league'?v.includes(r.league):v.includes(r[k]));return this;}
  eq(k,v){this.filters.push(r=>r[k]===v);return this;}
  is(k,v){return this.eq(k,v);}
  update(p){this.patch=p;return this;}
  then(res,rej){
   let data=(this.t==='official_deck_entries'?links:rows).filter(r=>this.filters.every(f=>f(r)));
   if(this.patch)writes.push({codes:data.map(r=>r.code),patch:this.patch});
   return Promise.resolve({data,error:null}).then(res,rej);
  }
 }
 const pctx=vm.createContext({Deno:{serve:fn=>handler=fn},db:{
  rpc:async(name)=>({data:name==='get_ptcg_github_trigger_config_for_service'?{cron_secret:'test-only'}:previewRows,error:null}),
  from:t=>new PreviewQuery(t)},check:r=>r.data,json:(data,status=200)=>({data,status}),now:()=>new Date(clock).toISOString(),later:()=>new Date(clock+3600000).toISOString(),
  Date:class extends Date{static now(){return clock;}},AbortSignal,Uint8Array,console:{warn(){}},
  bucket:{list:async()=>({data:[],error:null}),download:async()=>({data:cached?new Blob([png]):null,error:null}),upload:async path=>{uploads.push(path);return {error:null};}},
  fetch:async(url,opts)=>{fetches.push({url,method:opts.method});return imageMode==='503'?new Response('',{status:503}):imageMode==='maintenance'?new Response('<h1>維護中</h1>',{headers:{'content-type':'text/html'}}):new Response(png,{headers:{'content-type':'image/png'}});},
  preview:bytes=>{assert.equal(bytes[0],137);return {bytes:new Uint8Array([255,216]),width:1,height:1,source_width:1,source_height:1};}});
 vm.runInContext(stripTypeScriptTypes(previewSource.slice(previewSource.indexOf('Deno.serve('))),pctx);
 const req=code=>({method:'POST',headers:{get:()=> 'test-only'},json:async()=>({code})});
 const reset=()=>{uploads=[];fetches=[];writes=[];};
 links=[{code:A,league:'Great'},{code:B,league:'Great'},{code:B,league:'Ultra'},{code:C,league:'Master'}];
 reset();await handler(req(A));assert.deepEqual(fetches,[]);assert.deepEqual(writes,[]);
 reset();imageMode='maintenance';await handler(req(B));assert.equal(fetches.length,1);assert.deepEqual(uploads,[]);assert(!writes.some(w=>'preview_path' in w.patch));
 reset();imageMode='503';cached=true;rows[1].image_path=B+'.png';await handler(req(B));assert.equal(fetches[0].method,'HEAD');assert.deepEqual(uploads,[]);
 reset();imageMode='healthy';await handler(req(B));assert.deepEqual(uploads,[B+'.jpg']);assert(writes.some(w=>w.patch.preview_path===B+'.jpg'));
 reset();clock=Date.parse('2026-12-28T00:00:00Z');await handler(req(B));assert.deepEqual(fetches,[]);assert.deepEqual(writes,[]);
 console.log('PASS: actual poll and preview handlers, Great-only excluded, shared eligible retained, delayed recovery, recipe fan-out gate, PNG evidence before publish');
})().catch(e=>{console.error(e);process.exitCode=1;});
