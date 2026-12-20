'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const s=fs.readFileSync('pairing-deck-scout.js','utf8'),d=fs.readFileSync('deck-settings-ui.js','utf8');
new vm.Script(s);new vm.Script(d);
let insertions=[],rows=[{name:'胡地'}],duplicate=false,valid=true;
const ctx=vm.createContext({deckCatalog:rows,loadCatalog:async()=>{ctx.deckCatalog=rows.slice()},pairingClient:{from:()=>({insert:async row=>{insertions.push(row);rows.push({name:row.name});return {error:duplicate?{code:'23505'}:null}}})},currentUserId:()=> 'guest',esc:s=>String(s).replaceAll('"','&quot;')});
vm.runInContext(s.slice(s.indexOf('  function scoutDeckName('),s.indexOf('  function matchFromRows(')),ctx);
(async()=>{
 assert.equal(await ctx.ensureScoutCatalog(' 胡地 ',()=>valid),'胡地');assert.equal(insertions.length,0);
 assert.equal(await ctx.ensureScoutCatalog('新構築',()=>valid),'新構築');assert.equal(insertions[0].user_id,'guest');
 duplicate=true;assert.equal(await ctx.ensureScoutCatalog('同時新增',()=>valid),'同時新增');
 await assert.rejects(ctx.ensureScoutCatalog('   ',()=>valid),/1 至 40/);
 valid=false;await assert.rejects(ctx.ensureScoutCatalog('不應新增',()=>valid),/已變更/);
 assert.match(ctx.scoutDeckField('舊紀錄','data-test="1"','玩家'),/value="舊紀錄"/);
 assert.match(s,/await saveScout\(data.tid,data.round/);assert.match(s,/await savePairObservation\(data.tid,data.round/);
 assert.match(s,/pendingScoutDeck\(\)/);assert.match(d,/rpc\('merge_pairing_deck'/);
 assert.match(d,/if\(busy\|\|!admin\|\|!session\)return;/);
 console.log('PASS: free name, shared canonical names, concurrent insert, validation, stale context, exact and pair modes, merge role guard');
})().catch(e=>{console.error(e);process.exitCode=1;});
