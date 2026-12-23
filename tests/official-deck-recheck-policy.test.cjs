'use strict';
const assert=require('node:assert/strict');
(async()=>{
 const {DECK_LEAGUES,eligibleLeague,automaticWindowStart,nextDeckCheck,RECHECK_DAYS}=await import('../supabase/functions/ptcg-official-deck-archive/recheck-policy.ts');
 assert.deepEqual([...DECK_LEAGUES],['Ultra','Premier','Master']);
 for(const value of DECK_LEAGUES)assert(eligibleLeague(value));
 for(const value of ['Great','Open','',null])assert(!eligibleLeague(value));
 assert.deepEqual(RECHECK_DAYS,[3,7,14,21,28,35,42,49,56,63,70,77,84,90,104,118,132,146,160,174,180]);
 const first='2026-12-23T09:00:00+08:00',start=Date.parse('2026-12-23T00:00:00+08:00'),day=86400000;
 let now=Date.parse(first);
 for(const n of RECHECK_DAYS){
  const next=Date.parse(nextDeckCheck(first,now));
  assert.equal(next,start+n*day,'checkpoint '+n);
  now=next+60000;
 }
 assert.equal(Date.parse(nextDeckCheck(first,now)),start+181*day);
 assert.equal(Date.parse(automaticWindowStart(start+180*day+23*3600000)),start);
 assert.equal(Date.parse(automaticWindowStart(start+181*day)),start+day);
 assert.equal(Date.parse(nextDeckCheck(first,start+60*day)),start+63*day);
 assert.equal(Date.parse(nextDeckCheck(first,start+181*day)),start+181*day+20*60000);
 assert.throws(()=>nextDeckCheck('bad',now));
 assert.throws(()=>nextDeckCheck(first,start));
 console.log('PASS: league allowlist, 21 exact checkpoints, Taipei 180-day window, late first scan, explicit recheck cooldown');
})().catch(e=>{console.error(e);process.exitCode=1;});
