'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const j=fs.readFileSync('deck-settings-ui.js','utf8'),g=fs.readFileSync('pairing-guest-admin.js','utf8');
new vm.Script(j);new vm.Script(g);
const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',disabled:false,innerHTML:'',textContent:'',querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){}});return nodes.get(id);};
let calls=[],scoped=false;
const q={select(){return q},eq(){scoped=true;return q},order(){return q},then(resolve){return Promise.resolve({data:[{id:1,name:'原牌組',sort_order:0}],error:null}).then(resolve)},insert:async row=>{calls.push(row);return {error:null}}};
const ctx=vm.createContext({$:node,session:{user:{id:'guest'}},member:true,admin:false,busy:false,editing:null,catalog:[],generation:0,client:{from:()=>q},escapeHtml:s=>s,document:{querySelectorAll:()=>[],dispatchEvent(){}},CustomEvent:class{},console});
vm.runInContext(j.slice(j.indexOf('  function setMessage('),j.indexOf('  async function refreshSession(')),ctx);
(async()=>{
 await ctx.loadCatalog();assert.equal(scoped,false);assert.match(node('deckSettingsList').innerHTML,/原牌組/);assert.doesNotMatch(node('deckSettingsList').innerHTML,/data-deck-settings-(?:rule|delete|edit)/);
 assert.equal(node('deckSettingsAdd').disabled,false);
 node('deckSettingsName').value='新牌組';await ctx.addDeck();assert.equal(calls.length,1);assert.equal(calls[0].user_id,'guest');assert.equal(calls[0].name,'新牌組');
 ctx.member=false;await ctx.addDeck();assert.equal(calls.length,1);ctx.render();assert.equal(node('deckSettingsAdd').disabled,true);
 ctx.member=true;ctx.admin=true;await ctx.loadCatalog();assert.equal(scoped,true);assert.match(node('deckSettingsList').innerHTML,/data-deck-settings-rule/);
 assert.match(g,/node\.hidden=!\['admin','guest'\]\.includes\(role\(\)\)/);
 console.log('PASS: authorized guest shared list/read/add, admin-only rename/delete/rules, unauthorized denied');
})().catch(e=>{console.error(e);process.exitCode=1;});
