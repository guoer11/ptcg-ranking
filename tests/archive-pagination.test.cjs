'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const s=fs.readFileSync('supabase/functions/ptcg-pairing-archive/source.ts','utf8');
const source=s.slice(s.indexOf('function pageCount('),s.indexOf('function parseRows('));
let fixture=[],calls=[];
const ctx=vm.createContext({LIMIT_PAGES:80,clean:v=>String(v??'').trim(),idOf:v=>String(v).match(/\btw\d{6,12}\b/i)?.[0]||'',
 pageUrl:(tid,r,page,standing)=>({tid,r,page,standing}),
 load:async({page})=>{calls.push(page);if(fixture[page-1] instanceof Error)throw fixture[page-1];if(!fixture[page-1])throw Error('missing page');return fixture[page-1];}});
vm.runInContext(stripTypeScriptTypes(source)+';globalThis.run=allPages;',ctx);
const page=(max,ids)=>({raw:'<a href="tourround.asp?tid=4651925&kno=1&Page='+max+'">Next</a>',rows:[['Table','Name','Opponent'],...ids.map((id,i)=>[String(i+1),'tw'+String(id).padStart(8,'0')])],title:'test'});
function set(p){fixture=p;calls=[];}
(async()=>{
 set([page(2,[1,2]),page(4,[3,4]),page(5,[5]),page(5,[6]),page(5,[7])]);
 let r=await ctx.run('4651925',1);assert.equal(r.page_count,5);assert.deepEqual(calls,[1,2,3,4,5]);assert.equal(r.rows.length,12);
 set([page(2,[1]),page(3,[2]),page(3,[3])]);r=await ctx.run('4651925',9999999,true);assert.equal(r.page_count,3);
 set([page(2,[1]),page(2,[1])]);await assert.rejects(ctx.run('4651925',1),/重複選手/);
 set([page(2,[1]),page(2,[])]);await assert.rejects(ctx.run('4651925',1),/無有效選手/);
 set([page(2,[1]),Error('HTTP 503')]);await assert.rejects(ctx.run('4651925',1),/503/);
 set([page(2,[1]),page(81,[2])]);await assert.rejects(ctx.run('4651925',1),/超過備份上限/);
 set([page(1,[])]);r=await ctx.run('4651925',1);assert.equal(r.page_count,1);
 set([page(1,[1,2])]);r=await ctx.run('4651925',1);assert.equal(r.page_count,1);
 const fn=fs.readFileSync('supabase/functions/ptcg-pairing-archive/index.ts','utf8');
 assert.match(fn,/last_error:errors.length\?errors.join/);
 assert.match(fn,/finalized && roundsReady && !errors.length/);
 const ui=fs.readFileSync('pairing-match-archive.js','utf8');
 assert.doesNotMatch(ui,/正在等待首輪配對公布/);
 assert.match(ui,/官方資料抓取異常/);
 console.log('PASS: rolling pagination, final standings, duplicate/empty/error/limit guard, normal one-page source, error visibility');
})().catch(e=>{console.error(e);process.exitCode=1;});
