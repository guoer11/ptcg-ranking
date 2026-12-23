'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const ui=fs.readFileSync('history-knockout.js','utf8'),backend=fs.readFileSync('supabase/functions/ptcg-pairing-archive/index.ts','utf8');
const a=ui.slice(ui.indexOf('const MASTER_PAIRS='),ui.indexOf('  const TOP8_GAMES='));
const b=backend.slice(backend.indexOf('const MASTER_PAIRS='),backend.indexOf('async function mappedTop8Event'));
const u=vm.createContext({});vm.runInContext(a+';globalThis.model={MASTER_PAIRS,MASTER_GAMES,masterTitle};',u);
const top=Array.from({length:16},(_,i)=>({rank:i+1,id:'tw'+String(i+1).padStart(8,'0')}));
let state={event:{title:'UBL 大師組',final_seen_at:'yes'},final:{standings:[...top,{rank:17,id:'tw00000017'}],player_count:17,source_status:'official_final'},knockout:null};
let writes=0,admin=true,owns=true;const ctx=vm.createContext({BRACKET_KEYS:['qf1','qf2','qf3','qf4','sf1','sf2','final'],validTid:s=>/^\d+$/.test(s),
 memberEvent:async(user,tid)=>{if(!admin&&!owns)throw Error('只能操作自己的賽事');return admin;},currentKnockout:async()=>state,writeKnockout:async(tid,event_id,podium,old)=>{writes++;assert(!podium.bracket&&!podium.results);state.knockout={event_id,podium,updated_at:'rev'+writes};return state.knockout;}});
vm.runInContext(stripTypeScriptTypes(b)+';globalThis.api={MASTER_PAIRS,MASTER_KEYS,verifiedMasterTop,validatedMasterWinners,saveMasterBracket};',ctx);
const api=ctx.api;
assert.equal(JSON.stringify(api.MASTER_PAIRS),JSON.stringify(u.model.MASTER_PAIRS));
assert.equal(u.model.MASTER_GAMES.length,15);assert.equal(new Set(u.model.MASTER_GAMES.flatMap(g=>g.seeds||[])).size,16);
assert(u.model.masterTitle('UBL 大師組'));assert(!u.model.masterTitle('UBL 少年組'));
const winners={};for(const game of u.model.MASTER_GAMES){winners[game.key]=game.seeds?top[game.seeds[0]-1].id:winners[game.from[0]];}
assert.equal(winners.final,top[0].id);assert.equal(Object.keys(api.validatedMasterWinners(top,winners)).length,15);
assert.throws(()=>api.validatedMasterWinners(top,{...winners,qf1:top[2].id}),/不相符/);
assert.throws(()=>api.validatedMasterWinners(top,{qf1:top[0].id}),/不相符/);
assert.throws(()=>api.verifiedMasterTop({...state.final,standings:[...state.final.standings.slice(0,15),top[0],state.final.standings[16]]}),/不重複/);
(async()=>{
 const request={tid:'12345',confirmed:true,base_revision:null,winners};
 await assert.rejects(api.saveMasterBracket({...request,confirmed:false},'owner'),/確認/);
 admin=false;owns=false;await assert.rejects(api.saveMasterBracket(request,'guest'),/自己的賽事/);
 owns=true;await assert.rejects(api.saveMasterBracket(request,'guest'),/管理者/);assert.equal(writes,0);admin=true;
 const saved=await api.saveMasterBracket(request,'owner');assert.equal(saved.confirmed_games,15);assert.equal(writes,1);
 await assert.rejects(api.saveMasterBracket(request,'owner'),/已變更/);assert.equal(writes,1);
 admin=false;const second=await api.saveMasterBracket({...request,base_revision:'rev1'},'guest');assert.equal(second.confirmed_games,15);assert.equal(writes,2);admin=true;
 const seedChanged=state.final.standings.map(p=>p.rank===1?{...p,id:'tw99999999'}:p);state.final={...state.final,standings:seedChanged};
 await assert.rejects(api.saveMasterBracket({...request,base_revision:'rev2',winners:{}},'owner'),/名次已變更/);assert.equal(writes,2);
 assert.match(backend,/if\(action==="save-master-bracket"\).*requireMember\(req,true\).*saveMasterBracket\(body,member.id\)/);
 assert.match(ui,/if\(masterMode\)\{if\(!resolve\)await saveMaster\(\);return;\}/);
 console.log('PASS: TOP16 seed parity, 15 games, qualification checks, invalid winners, explicit seed confirmation, admin gate, CAS and no LP sync');
})().catch(e=>{console.error(e);process.exitCode=1;});
