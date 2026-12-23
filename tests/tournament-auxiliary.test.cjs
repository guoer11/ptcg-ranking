'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const js=fs.readFileSync('tournaments.js','utf8');
const src=js.slice(js.indexOf('function auxiliaryEventKind('),js.indexOf('function formatEventDate('));
const {eventStatus,eventStatusLabel,auxiliaryEndedStatus}=new Function("const todayTaipei=()=> '2026-12-23';"+src+";return {eventStatus,eventStatusLabel,auxiliaryEndedStatus};")();
const data=JSON.parse(fs.readFileSync('data/tournaments.json','utf8'));
const cases=data.events.filter(e=>['69315','69316','69317','72182','72179','72178'].includes(e.event_id));
assert.equal(cases.length,6);
for(const e of cases){
 const expected=e.title.startsWith('Day')?'checkin-ended':'waitlist-ended';
 assert.equal(eventStatus(e),expected);
 assert.equal(eventStatusLabel(expected),expected==='checkin-ended'?'報到已結束':'候補已結束');
 assert.equal(eventStatus({...e,results:[{rank:1}]}),'results');
 assert.equal(eventStatus({...e,date:'2026-12-23'}),'upcoming');
 assert.equal(eventStatus({...e,date:'2027-01-01'}),'upcoming');
 assert.equal(eventStatus({...e,league:'Ultra'}),'waiting');
 assert.equal(eventStatus({...e,title:'Day2 Final: official tournament'}),'waiting');
 assert.equal(eventStatus({...e,results_status:'withdrawn'}),'withdrawn');
 assert.equal(eventStatus({...e,replaced_by_event_id:'1'}),'superseded');
}
const mains=data.events.filter(e=>['64989','64990','64991'].includes(e.event_id));assert.equal(mains.length,3);
for(const e of mains)assert.equal(eventStatus(e),'results');
assert.match(js,/tournamentStatus === 'auxiliary-ended' && Boolean\(auxiliaryEndedStatus\(event\)\)/);
assert.match(js,/tournament-card-auxiliary-ended/);assert.match(js,/tournament-auxiliary-link/);
assert.match(fs.readFileSync('tournaments.css','utf8'),/\.tournament-card\.tournament-card-auxiliary-ended\.tournament-card-auxiliary-ended/);
assert.match(fs.readFileSync('tournaments.html','utf8'),/value="auxiliary-ended"/);
console.log('PASS: all six closed ancillary activities, all three real results, future activities, genuine missing results, official links and closed filter');
