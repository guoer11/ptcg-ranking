'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const js=fs.readFileSync('tournaments.js','utf8');
const fn=js.slice(js.indexOf('function formatEventDate('),js.indexOf('function eventSearchTerms('));
const format=new Function(fn+'return formatEventDate;')();
for(const [date,label] of [['2026-12-27','12/27(日)'],['2027-01-10','1/10(日)'],['2027-01-17','1/17(日)'],['2026-11-30','11/30(一)'],['2026-12-05','12/5(六)'],['','日期未定']])assert.equal(format(date).main,label);
assert.equal(format('2027-01-10','10:30-18:00').sub,'2027 · 10:30-18:00');
console.log('PASS: tournament weekday labels, cross-year dates and unchanged time subtitle');
