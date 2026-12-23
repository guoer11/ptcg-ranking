'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{stripTypeScriptTypes}=require('node:module');
const src=fs.readFileSync('supabase/functions/ptcg-pairing-archive/index.ts','utf8');
const code=src.slice(src.indexOf('async function liveKnockout('),src.indexOf('async function writeKnockout('))+src.slice(src.indexOf('const MASTER_PAIRS='),src.indexOf('async function saveMasterBracket('));
const standings=Array.from({length:20},(_,i)=>({rank:i+1,id:'tw'+String(i+1).padStart(8,'0')}));
let state={event:{title:'UBL 大師組',final_seen_at:'yes'},final:{player_count:20,source_status:'official_final',standings},knockout:{updated_at:'rev',podium:{master_bracket:{confirmed:true,winners:{r161:standings[0].id}}}}};
let permitted=true;
const db={from:table=>({select(){return this},eq(){return this},in(){return this},maybeSingle:async()=>({data:{tid:'12345',final_notified:true},error:null}),then(resolve){return Promise.resolve({data:[],error:null}).then(resolve)}})};
const ctx=vm.createContext({db,validTid:s=>/^\d+$/.test(s),memberEvent:async()=>{if(!permitted)throw Error('denied')},currentKnockout:async()=>state,ultraTop8Group:()=>'',BRACKET_KEYS:['qf1','qf2','qf3','qf4','sf1','sf2','final']});
vm.runInContext(stripTypeScriptTypes(code)+';globalThis.read=liveKnockout;',ctx);
(async()=>{
 const live=await ctx.read({tid:'12345'},'owner');
 assert.equal(live.archive.final.standings.length,16);assert.equal(live.archive.final.cut_size,16);assert.equal(live.archive.final.player_count,20);assert.equal(live.archive.knockout.updated_at,'rev');
 const history=await ctx.read({tid:'12345'},'guest',true);assert.equal(JSON.stringify(history.archive),JSON.stringify(live.archive));
 permitted=false;await assert.rejects(ctx.read({tid:'12345'},'guest'),/denied/);
 state={...state,final:{...state.final,player_count:19}};assert.equal((await ctx.read({tid:'12345'},'guest',true)).archive,null);
 console.log('PASS: verified narrow Master TOP16 live/history payload, same stored bracket, scoped member access, incomplete final rejected');
})().catch(e=>{console.error(e);process.exitCode=1;});
