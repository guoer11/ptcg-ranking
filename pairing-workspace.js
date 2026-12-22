(() => {
'use strict';
const $=id=>document.getElementById(id), live=location.pathname.endsWith('pairing.html');
const groups={All:'全部',Junior:'孩童組',Senior:'少年組',Master:'大師組'};
const divisionOf=title=>{const s=String(title||'');if(/孩童|兒童|junior|\bJR\b/i.test(s))return 'Junior';if(/少年|senior|\bSR\b/i.test(s))return 'Senior';if(/大師|masters?|\bMA\b/i.test(s))return 'Master';return 'All';};
const defs=live?[['watch','配對追蹤','⌁'],['scout','牌組偵察','◎'],['odds','晉級預估','▥'],['top8','TOP8','♜'],['settings','設定','⚙']]:[['archive','對戰封存','▤'],['top8','TOP8 複賽','♜'],['history','歷史賽事','◷']];
let tab=defs[0][0],group='All',bar,main,shared,assist=null,own=null,assistBusy=false,assistRows=[],assistUser='',request=0,groupTouched=false,authKey='',archiveGroups=new Map();
const scrolls=new Map();
const role=()=>typeof pairingAuthorized!=='undefined'&&pairingAuthorized&&typeof pairingAccessRole!=='undefined'?pairingAccessRole:'none';
const uid=()=>String(pairingSession?.user?.id||'');
const isAssist=()=>!!assist;
const protectedChange=()=>window.PTCGTop8HasUnsaved?.()||window.PTCGScoutSaving?.()||assistBusy||(live&&$('pairingLookupButton')?.disabled);
const say=s=>{const n=$('workspaceStatus');if(n)n.textContent=s;};
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
function button(text,fn){const b=el('button','workspace-button',text);b.type='button';b.onclick=fn;return b;}
function selectTab(next,restore=true){
 if(!defs.some(d=>d[0]===next)||!main)return;
 if(next!==tab)scrolls.set(tab,window.scrollY);
 tab=next;main.dataset.workspaceTab=tab;
 bar.querySelectorAll('[data-workspace-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.workspaceTab===tab)));
 if(shared)shared.hidden=tab==='history';
 const ids=live?{watch:'pairingTrackingCollapse',scout:'pairingScoutCollapse',odds:'pairingOddsCollapse',top8:'historyKnockoutPanel'}:{archive:'matchArchive',top8:'historyKnockoutPanel',history:'pairingHistory'};
 const details=$(ids[tab]);if(details)details.open=true;
 if(!live&&tab==='top8'&&$('historyKnockoutPanel')?.hidden)$('workspaceTop8Empty').hidden=false;
 if(restore)requestAnimationFrame(()=>window.scrollTo({top:scrolls.get(tab)??Math.max(0,bar.getBoundingClientRect().top+window.scrollY-8),behavior:'instant'}));
}
function setGroup(next,automatic=false){
 if(!Object.hasOwn(groups,next)||live)return;
 if(window.PTCGTop8HasUnsaved?.()){say('請先儲存 TOP8 戰況，再切換組別。');return;}
 if(!automatic)groupTouched=true;
 group=next;bar.querySelectorAll('[data-workspace-group]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.workspaceGroup===group)));
 document.dispatchEvent(new CustomEvent('workspace:group',{detail:{group}}));filterHistory();
}
function filterHistory(){
 if(live)return;
 const list=$('pairingHistoryList');if(!list)return;
 list.querySelectorAll('[data-history-event]').forEach(row=>{row.hidden=group!=='All'&&archiveGroups.get(row.dataset.historyEvent)!==group;});
 list.querySelectorAll('[data-season]').forEach(season=>{const rows=[...season.querySelectorAll('[data-history-event]')];season.hidden=rows.length>0&&rows.every(r=>r.hidden);});
}
function syncEmpty(){const empty=$('workspaceTop8Empty');if(empty)empty.hidden=!$('historyKnockoutPanel')?.hidden;}
function setAssistUI(){
 if(!live||!main)return;
 main.classList.toggle('workspace-assist',!!assist);
 for(const id of ['pairingSourceUrl','pairingPlayerId'])if($(id))$(id).readOnly=!!assist;
 for(const n of document.querySelectorAll('#pairingExtraPlayers input'))n.readOnly=!!assist;
 if(assist){$('pairingLookupButton').textContent='查詢這一輪（協助）';$('pairingWatchStatus').textContent='協助查看';$('pairingWatchCopy').textContent='自己的追蹤及家長的通知均繼續運作；此模式只查詢配對、記錄共用牌組與 TOP8。';}
 $('workspaceOwn')?.setAttribute('aria-pressed',String(!assist));
 const select=$('workspaceAssistSelect');if(select)select.value=assist?String(assist.index):'';
}
function eventChanged(){document.dispatchEvent(new CustomEvent('pairing:round-context-changed'));document.dispatchEvent(new CustomEvent('pairing:current-event-changed'));$('pairingSourceUrl')?.dispatchEvent(new Event('change',{bubbles:true}));}
function clearResult(){clearMultiResults();const r=$('pairingResult');if(r){r.hidden=false;r.className='pairing-result is-waiting';r.textContent='請按查詢這一輪，載入目前賽事的配對。';delete r.dataset.rankTid;delete r.dataset.rankPlayer;}setPairingMessage('');}
function switchAssist(index){
 if(role()!=='admin'||uid()!==assistUser)return;
 if(protectedChange()){say('請先完成目前查詢，並儲存牌組或 TOP8，再切換賽事。');setAssistUI();return;}
 const w=assistRows[index];if(!w)return;
 try{
 const ids=w.player_ids.filter(x=>/^tw\d{1,16}$/i.test(x));if(!ids.length||ids.length>3)throw Error('追蹤玩家格式不完整');
 const parsed=normalizeRoundUrl(w.source_url,Math.max(1,Number(w.current_round)||Number(w.next_round)||1));if(parsed.tid!==String(w.tid))throw Error('賽事網址不符');
 if(!assist)own={user:uid(),url:sourceInput().value,round:roundInput().value,ids:[playerInput().value,...extraPlayerInputs().map(i=>i.value)],edited:pairingFormEdited};
 assist={...w,index,tid:parsed.tid,url:parsed.url,round:parsed.round,user:uid()};
 sourceInput().value=parsed.url;roundInput().value=String(parsed.round);playerInput().value=ids[0];restoreExtraPlayers(ids);pairingFormEdited=true;
 clearResult();setAssistUI();eventChanged();say('正在協助 '+(groups[divisionOf(w.title)]==='全部'?'其他賽事':groups[divisionOf(w.title)])+'｜TID '+w.tid+'；自己的通知不受影響。');
 void assistLookup();
 }catch(e){say(e.message);setAssistUI();}
}
function returnOwn(force=false){
 if(!assist)return;if(!force&&protectedChange()){say('請先儲存牌組或 TOP8，再切回自己的追蹤。');return;}
 ++request;
 const old=own,valid=old?.user===uid()&&role()!=='none';
 if(valid){sourceInput().value=old.url;roundInput().value=old.round;playerInput().value=old.ids[0]||'';restoreExtraPlayers(old.ids);}
 else{sourceInput().value='';roundInput().value='1';resetDefaultTrackingPlayers();}
 assist=null;own=null;assistBusy=false;setPairingBusy(false);clearResult();setAssistUI();eventChanged();pairingFormEdited=valid?old.edited:false;say('已回到自己的追蹤。');
 if(valid)void refreshWatchStatus();
}
async function assistLookup(){
 if(!assist||role()!=='admin'||assist.user!==uid()||assistBusy)return;
 const ctx=assist,token=++request;assistBusy=true;setPairingBusy(true);
 const valid=()=>token===request&&assist===ctx&&role()==='admin'&&uid()===ctx.user;
 try{
 const ids=trackingIds(),parsed=normalizeRoundUrl(sourceInput().value,Number(roundInput().value));if(parsed.tid!==ctx.tid)throw Error('請重新選擇協助賽事');
 if(ids.length>1){const data=await authorizedWatchRequest('lookup-multi',{url:parsed.url,player_ids:ids});if(valid())renderMultiCards(data.batch,data.cards);}
 else{const data=await fetchPairing(parsed.url,ids[0]);if(valid())await renderPairing(data);}
 if(valid())say('Round '+parsed.round+' 已查詢；協助模式不會啟動或停止通知。');
 }catch(e){if(valid())say('配對查詢失敗：'+e.message);}
 finally{if(token===request){assistBusy=false;setPairingBusy(false);setAssistUI();}}
}
async function loadAssist(){
 if(role()!=='admin'||assistBusy)return;
 const user=uid();assistUser=user;
 try{
 const data=await authorizedWatchRequest('assist-list');if(role()!=='admin'||uid()!==user)return;
 if(assist)return;assistRows=Array.isArray(data.watches)?data.watches:[];
 const select=$('workspaceAssistSelect');select.replaceChildren(new Option('選擇家長正在追蹤的賽事',''));
 assistRows.forEach((w,i)=>{const div=divisionOf(w.title);select.add(new Option((div==='All'?'組別待確認':groups[div])+'｜'+(w.title||'TID '+w.tid)+'｜'+(w.active?'追蹤中':'已完成'),String(i)));});
 say(assistRows.length?'選擇其他組別協助查看，不會變更任何追蹤。':'目前沒有其他家長進行中的追蹤。');
 }catch(e){say('協助賽事清單讀取失敗：'+e.message);}
}
function init(){
 main=live?document.querySelector('main.pairing-main'): $('historyProtectedMain');if(!main)return;
 main.classList.add('workspace-main',live?'workspace-live':'workspace-history');
 bar=el('div','workspace-bar');bar.setAttribute('aria-label','功能切換');
 const nav=el('nav','workspace-tabs');nav.setAttribute('aria-label','頁面功能');
 defs.forEach(([id,label,icon])=>{const b=button('',()=>selectTab(id));b.dataset.workspaceTab=id;b.append(el('span','workspace-icon',icon),el('span','',label));nav.append(b);});bar.append(nav);
 if(!live){
 const row=el('div','workspace-groups');row.setAttribute('aria-label','組別篩選');for(const [id,name] of Object.entries(groups)){const b=button(name,()=>setGroup(id));b.dataset.workspaceGroup=id;b.setAttribute('aria-pressed',String(id===group));row.append(b);}bar.append(row);
 shared=el('div','workspace-shared-event');const event=$('matchArchiveEvent');if(event?.parentElement)shared.append(event.parentElement);bar.append(shared);
 const empty=el('div','workspace-top8-empty','此賽事尚無 TOP8 資料，請選擇已有預賽最終排名的高級球孩童／少年組。');empty.id='workspaceTop8Empty';empty.hidden=true;const p=$('historyKnockoutPanel');p?.before(empty);if(p)new MutationObserver(syncEmpty).observe(p,{attributes:true,attributeFilter:['hidden']});
 const list=$('pairingHistoryList');if(list)new MutationObserver(filterHistory).observe(list,{childList:true,subtree:true});
 document.addEventListener('workspace:archive-list',e=>{archiveGroups=new Map((e.detail?.archives||[]).map(a=>[String(a.tid),divisionOf(a.title)]));filterHistory();});
 }else{
 const controls=el('div','workspace-assist-controls');controls.id='workspaceAssistControls';controls.hidden=true;
 const ownBtn=button('自己的追蹤',()=>returnOwn());ownBtn.id='workspaceOwn';ownBtn.setAttribute('aria-pressed','true');
 const select=el('select','search-input');select.id='workspaceAssistSelect';select.setAttribute('aria-label','最高管理者協助查看賽事');select.add(new Option('選擇其他家長的賽事',''));select.onchange=()=>select.value===''?returnOwn():switchAssist(Number(select.value));
 controls.append(ownBtn,select,button('↻',loadAssist));bar.append(controls);
 window.addEventListener('click',e=>{if(!assist)return;const b=e.target.closest?.('#pairingLookupButton,#pairingStopButton,#pairingStartButton,#pairingEndEventButton,#pairingTestButton,#pairingFinalTestButton,#pairingAddPlayer,#pairingExtraPlayers button');if(!b)return;e.preventDefault();e.stopImmediatePropagation();if(b.id==='pairingLookupButton')void assistLookup();else say('協助模式不能更動追蹤或通知。');},true);
 }
 const status=el('div','workspace-status');status.id='workspaceStatus';status.setAttribute('role','status');bar.append(status);main.prepend(bar);selectTab(tab,false);
 document.addEventListener('pairing:auth-ready',async e=>{
 const key=e.detail?.allowed?uid()+':'+role():'';
 if(key===authKey)return;authKey=key;
 if(live){
 if(assist&&(assist.user!==uid()||role()!=='admin'))returnOwn(true);
 $('workspaceAssistControls').hidden=role()!=='admin';
 if(role()==='admin')void loadAssist();else{assistRows=[];assistUser='';$('workspaceAssistSelect').replaceChildren(new Option('選擇其他家長的賽事',''));}
 }else{
 groupTouched=false;group='All';setGroup('All',true);if(role()==='guest'){const user=uid();try{const {data,error}=await pairingClient.rpc('pairing_my_guest_defaults');const g=data?.group||data?.default_group;if(!error&&uid()===user&&!groupTouched&&Object.hasOwn(groups,g))setGroup(g,true);}catch(_){}}
 }
 });
}
window.PTCGWorkspace={divisionOf,isAssist,isTab:name=>tab===name,assistContext:()=>role()==='admin'?assist:null};
document.addEventListener('DOMContentLoaded',init,{once:true});
})();
