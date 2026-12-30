'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('supabase/functions/ptcg-archive-export/index.ts','utf8');
const start=source.indexOf('function finitePoints(');
const end=source.indexOf('\nasync function getArchive',start);
assert(start>=0&&end>start,'inference helpers must exist before getArchive');
let helper=source.slice(start,end);
helper=helper
 .replace('function finitePoints(value: unknown): number | null','function finitePoints(value)')
 .replace('function inferRoundResults(rounds: any[], final: any)','function inferRoundResults(rounds, final)')
 .replaceAll('(round: any)','(round)')
 .replaceAll('(match: any)','(match)')
 .replace(/: (?:string|number)/g,'')
 .replace(/new Map<.*>\(\)/g,'new Map()')
 .replace(/new Set<.*>\(\)/g,'new Set()');
const context=vm.createContext({});
vm.runInContext(helper+';globalThis.inferRoundResults=inferRoundResults;',context);
const rounds=[
 {round_no:1,matches:[
  {kind:'match',table:'642',a:{id:'tw68276836',record:{points:3}},b:{id:'tw71688252',record:{points:3}}},
  {kind:'match',table:'643',a:{id:'tw10000003',record:{points:0}},b:{id:'tw10000004',record:{points:0}}}
 ]},
 {round_no:2,matches:[
  {kind:'match',table:'1',a:{id:'tw68276836',record:{points:6}},b:{id:'tw10000005',record:{points:0}}},
  {kind:'match',table:'2',a:{id:'tw10000003',record:{points:0}},b:{id:'tw10000004',record:{points:0}}}
 ]}
];
const final={source_status:'official_final',player_count:4,standings:[
 {id:'tw68276836',points:6},{id:'tw10000003',points:0},{id:'tw10000004',points:0},{id:'tw10000005',points:0}
]};
const result=context.inferRoundResults(rounds,final);
const droppedMatch=result[0].matches[0].inferred_result;
assert.equal(droppedMatch.outcome,'a_win');
assert.equal(droppedMatch.winner_player_id,'tw68276836');
assert.deepEqual(Array.from(droppedMatch.dropped_player_ids),['tw71688252']);
assert.equal(droppedMatch.method,'ttl_score_plus_opponent_drop');
assert.equal(result[0].matches[1].inferred_result.outcome,'double_loss');
assert.equal(result[1].matches[1].inferred_result.outcome,'double_loss');
assert.equal(result[1].matches[0].inferred_result.outcome,'double_loss');
console.log('PASS: dropout detection from absence in later rounds and final standings; opponent +3 infers win; 0/0 remains double loss.');


assert.match(source,/ptcg_match_archive_knockouts/,'read the saved knockout bracket results');
assert.match(source,/knockout:\s*knockout\s*\?/,'include knockout results in exported archive payload');
assert.match(source,/podium:\s*knockout\.podium/,'preserve actual bracket podium and final placements');
assert.match(source,/for \(const result of knockout\?\.podium\?\.results \|\| \[\]\) addPlayer/,'include bracket finalists in player/deck snapshots');
assert.match(source,/access\?\.role/,'allow authorized research members to read archive data');
assert.doesNotMatch(source,/access\?\.role !== "admin"/,'read-only archive export must not be admin-only');
assert.match(source,/UBL\|Ultra/i,'recognize UBL as Ultra Ball League');
console.log('PASS: archive export includes actual saved knockout bracket results and supports authorized read-only research access');

 // A missing next-round score must not crash the entire export or use a later final
 // score for an intermediate round. Cover both Junior/Senior seven-round and Master
 // nine-round events.
for(const count of [7,9]){
 const a='tw10000001',b='tw10000002';
 const rounds=Array.from({length:count},(_,i)=>({round_no:i+1,matches:[{kind:'match',a:{id:a,record:{points:i===1?null:i*3}},b:{id:b,record:{points:0}}}]}));
 const final={source_status:'official_final',player_count:2,standings:[{id:a,points:count*3},{id:b,points:0}]};
 const results=context.inferRoundResults(rounds,final);
 assert.equal(results.length,count);
 assert.equal(results[0].matches[0].inferred_result.outcome,'unknown');
 assert.equal(results[0].matches[0].inferred_result.points_after.a,null);
 assert.equal(results[count-1].matches[0].inferred_result.outcome,'a_win');
 assert.equal(results[count-1].matches[0].inferred_result.method,'final_standings_ttl_score');
}
console.log('PASS: seven- and nine-round exports tolerate missing intermediate scores without guessing a result.');
