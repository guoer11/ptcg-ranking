const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('official-decks.js','utf8');
const bracket=fs.readFileSync('history-knockout.js','utf8');
const page=fs.readFileSync('top8-deck.html','utf8');
assert.match(bracket,/data-top8-history-player/);
assert.match(bracket,/renderHistoryLinks/);
assert.match(page,/history-center\.js/);
assert.match(page,/historyProtectedMain" hidden/);
assert.match(page,/name="referrer" content="no-referrer"/);
assert.match(source,/a\.target='_blank';a\.rel='noopener noreferrer'/);
assert.match(source,/slice\(5\)\.replace\('-','\/'\)/);
assert.match(source,/r\.tid\?'社群補登牌組':'歷史官方牌組'/);
assert.match(source,/openDeck\(r,c,user,false\)/);
const fn=source.slice(source.indexOf('async function renderHistoryLinks'),source.indexOf('async function openTop8DeckPage'));
assert.doesNotMatch(fn,/manualPicture\(|imageUrl\(|deck-img|recipeGrid\(/);
(async()=>{
 let lookups=0;
 function host(id){return {dataset:{top8HistoryPlayer:id},isConnected:true,hidden:true,replaceChildren(){this.children=[]},append(a){this.children.push(a)}}}
 const a=host('tw1'),b=host('tw1'),empty=host('tw2'),root={querySelectorAll:()=>[a,b,empty],contains:()=>true};
 const ctx={ensureUser:()=> 'user',uid:()=> 'user',client:()=>({}),validId:id=>/^tw\d+$/.test(id),historyCache:new Map(),fetchCached:(_m,_k,fn)=>fn(),latestRow:async(_tid,_title,id)=>{lookups++;return {row:id==='tw1'?{event_date:'2026-12-19'}:null}},URLSearchParams,document:{createElement:()=>({})},console};
 await vm.runInNewContext(fn+';renderHistoryLinks(root,"123","2026/12/21")',{...ctx,root});
 assert.equal(lookups,2);
 assert.equal(a.hidden,false);assert.equal(b.hidden,false);assert.equal(empty.hidden,true);
 assert.equal(a.children[0].textContent,'12/19 歷史官方牌組 ↗');assert.equal(a.children[0].target,'_blank');
 assert.equal(a.children[0].rel,'noopener noreferrer');
 console.log('TOP8 historical links passed');
})().catch(e=>{console.error(e);process.exitCode=1});
