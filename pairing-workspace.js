(() => {
'use strict';
const $=id=>document.getElementById(id), live=location.pathname.endsWith('pairing.html');
const groups={All:'全部',Junior:'孩童組',Senior:'少年組',Master:'大師組'};
const divisionOf=title=>{const s=String(title||'');if(/孩童|兒童|junior|\bJR\b/i.test(s))return 'Junior';if(/少年|senior|\bSR\b/i.test(s))return 'Senior';if(/大師|masters?|\bMA\b/i.test(s))return 'Master';return 'All';};
const defs=live?[['watch','配對追蹤'],['scout','牌組偵察'],['top8','TOP8'],['odds','晉級預估']]:[['archive','對戰封存'],['top8','TOP8 複賽'],['history','歷史賽事']];
const shapes={
 watch:'<circle cx="12" cy="12" r="2"/><path d="M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7"/>',
 scout:'<path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3"/><circle cx="11" cy="11" r="4"/><path d="m14 14 3 3"/>',
 odds:'<path d="M3 3v18h18M7 15l4-4 4 3 6-8M17 6h4v4"/>',
 top8:'<path d="M8 21h8M12 17v4M7 4h10v7a5 5 0 0 1-10 0V4ZM7 6H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4"/>',
 settings:'<path d="m10 3-.6 2.4-2.1 1.2-2.4-.7-2 3.4 1.8 1.8v2.4L3 15.3l2 3.4 2.4-.7 2.1 1.2L10 22h4l.6-2.8 2.1-1.2 2.4.7 2-3.4-1.8-1.8v-2.4L21 9.3l-2-3.4-2.4.7-2.1-1.2L14 3z"/><circle cx="12" cy="12.5" r="3"/>',
 archive:'<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
 history:'<path d="M3 12a9 9 0 1 1 2.6 6.4M3 12V4m0 8h7M12 7v5l3 2"/>',
 menu:'<path d="M4 7h16M4 12h10"/>',
 check:'<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="m7.5 12 3 3 6-6" stroke="white" stroke-width="2.1"/>'
};
function svgIcon(name){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');svg.setAttribute('class','workspace-icon');svg.innerHTML=shapes[name]||'';return svg;}
let tab=defs[0][0],group='All',bar,main,shared,assist=null,own=null,assistBusy=false,assistRows=[],assistUser='',request=0,groupTouched=false,authKey='',archiveGroups=new Map();
const scrolls=new Map(),eventTitles=new Map();
let simulated=null,simulationBusy=false;const dismissedAssist=new Set();
let ownWatch=null,historyView=null,assistListBusy=false,cardStamp='',titleCheckAt=0,authEpoch=0;
const assistKey=w=>(w?.simulated?'test:':'')+String(w?.tid||'')+':'+(w?.player_ids||[]).map(String).sort().join(',');
const visibleAssistRows=()=>role()==='admin'?[...assistRows.filter(w=>w.active===true||(w.completed===true&&!dismissedAssist.has(assistKey(w)))),...(simulated?[simulated]:[])]:[];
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
 main.classList.toggle('workspace-simulation',!!assist?.simulated);
 if(assist){$('pairingLookupButton').textContent='查詢這一輪（協助）';$('pairingWatchStatus').textContent='協助查看';$('pairingWatchCopy').textContent=assist.simulated?'模擬模式：只讀取歷史資料，不啟動追蹤、不發通知、不儲存正式牌組或 TOP8。':'自己的追蹤及家長的通知均獨立運作；此模式可查詢配對、記錄共用牌組與 TOP8。';}
 renderTrackingCards();
}
function eventChanged(){document.dispatchEvent(new CustomEvent('pairing:round-context-changed'));document.dispatchEvent(new CustomEvent('pairing:current-event-changed'));$('pairingSourceUrl')?.dispatchEvent(new Event('change',{bubbles:true}));}
function clearResult(){clearMultiResults();const r=$('pairingResult');if(r){r.hidden=false;r.className='pairing-result is-waiting';r.textContent='請按查詢這一輪，載入目前賽事的配對。';delete r.dataset.rankTid;delete r.dataset.rankPlayer;}setPairingMessage('');}
function switchAssist(w){
 if(role()!=='admin'||uid()!==assistUser)return;
 if(protectedChange()){say('請先完成目前查詢，並儲存牌組或 TOP8，再切換賽事。');setAssistUI();return;}
 if(!w||!visibleAssistRows().some(row=>assistKey(row)===assistKey(w)))return;
 try{
 const ids=w.player_ids.filter(x=>/^tw\d{1,16}$/i.test(x));if(!ids.length||ids.length>3)throw Error('追蹤玩家格式不完整');
 const parsed=normalizeRoundUrl(w.source_url,Math.max(1,Number(w.current_round)||Number(w.next_round)||1));if(parsed.tid!==String(w.tid))throw Error('賽事網址不符');
 if(!assist)own={user:uid(),url:sourceInput().value,round:roundInput().value,ids:[playerInput().value,...extraPlayerInputs().map(i=>i.value)],edited:pairingFormEdited};
 assist={...w,key:assistKey(w),tid:parsed.tid,url:parsed.url,round:parsed.round,user:uid()};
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
 if(valid){void refreshWatchStatus();void loadAssist();}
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
function watchTitle(w){
 const tid=String(w?.tid||'');
 return String(w?.title||eventTitles.get(tid)||'');
}
function watchRound(w){const n=Number(w?.current_round)||0;return n>0?'Round '+n:w?.active?'等待首輪':'';}
function cardData(w,personal){
 const title=watchTitle(w),div=divisionOf(title),round=watchRound(w);
 return {group:div,label:div==='All'?(personal?(w?.tid?'組別待確認':'自己的追蹤'):'組別待確認'):groups[div],
 sub:(w?.simulated?'模擬家長':w?.historyView?'自己的查詢':personal?(w?.tid?'自己的追蹤':'尚未開始'):'協助家長')+(round?' · '+round:''),
 status:w?.simulated?(w.active?'模擬追蹤中':'模擬已完成'):w?.historyView?'歷史查詢':w?.active?'追蹤中':w?.completed||w?.final_notified||w?.multi_state?.completion_reason==='archive_completed_missing'?'已完成':w?.tid?'已停止':'等待設定',active:!!w?.active,title};
}
const OWN_RETENTION_MS=24*60*60*1000;
// Only known completed watches expire; a manually stopped, unknown or live
// watch must never be ended on the basis of an estimated timestamp.
function ownExpiryAt(context){
 if(!context||context.active)return null;
 const completed=context.final_notified===true||['archive_completed','archive_completed_missing'].includes(context.multi_state?.completion_reason);
 const time=context.historyView?Number(context.viewedAt):completed?Date.parse(context.updated_at||''):NaN;
 return Number.isFinite(time)&&time>0?time+OWN_RETENTION_MS:null;
}
function canAutoEnd(context,watch=ownWatch,now=Date.now()){
 if(!context?.tid||context.active||watch?.active&&String(watch.tid)===String(context.tid))return false;
 // For real watches verify the fresh backend row, not a cached completion.
 const verified=context.historyView?context:watch&&String(watch.tid)===String(context.tid)?watch:null;
 const expires=ownExpiryAt(verified);
 return expires!==null&&now>=expires;
}
function autoFormMatches(context){
 // Never erase a new URL, player selection, or a field currently being edited.
 if(document.activeElement?.matches?.('input,textarea,select,[contenteditable="true"]'))return false;
 const raw=sourceInput()?.value?.trim();
 if(!raw)return true;
 try{
  const parsed=normalizeRoundUrl(raw,Number(roundInput()?.value||1));
  if(String(parsed.tid)!==String(context.tid))return false;
  const expected=context.player_ids||[context.player_id].filter(Boolean);
  return expected.length>0&&JSON.stringify(trackingIds())===JSON.stringify(expected);
 }catch(_){return false;}
}
async function autoCloseOwn(){
 if(!live||role()==='none'||document.hidden||assist||protectedChange())return;
 const context=personalContext();
 if(!canAutoEnd(context)||!autoFormMatches(context))return;
 await handleEndCurrentEvent(true);
}
function personalContext(){
 if(role()==='none')return null;
 if(historyView?.user===uid())return historyView;
 if(ownWatch?.active)return ownWatch;
 const saved=typeof readCurrentPairingEvent==='function'?readCurrentPairingEvent():null;
 if(!saved?.tid)return null;
 if(String(ownWatch?.tid)===String(saved.tid))return ownWatch;
 return {tid:String(saved.tid),current_round:Number(saved.round)||1,active:false,user_id:uid()};
}
function renderTrackingCards(){
 const root=$('workspaceTrackingCards');if(!live||!root)return;
 const isAdmin=role()==='admin';
 const rows=visibleAssistRows();
 if(isAdmin&&assist&&!rows.some(w=>assistKey(w)===assist.key))rows.push({...assist,active:false});
 const personal=personalContext(),items=[];
 if(personal?.tid)items.push({key:'own',data:cardData(personal,true),selected:!assist,endable:!assist,click:()=>{if(assist)returnOwn();else selectTab('watch');}});
 if(assist&&!personal?.tid)items.push({key:'return',returnOnly:true,click:()=>returnOwn()});
 if(historyView&&ownWatch?.active&&String(ownWatch.tid)!==historyView.tid){
  items.push({key:'running-own',data:cardData(ownWatch,true),selected:false,click:()=>{if(protectedChange()){say('請先儲存目前牌組或 TOP8。');return;}if(assist)returnOwn();historyView=null;pairingFormEdited=false;renderTrackingCards();void refreshWatchStatus();selectTab('watch');}});
 }
 for(const w of rows){
  const key=assistKey(w);
  items.push({key,data:cardData(w,false),selected:assist?.key===key,simulated:!!w.simulated,completed:!w.active&&!!w.completed,click:()=>{if(assist?.key!==key)switchAssist(w);}});
 }
 const stamp=JSON.stringify(items.map(({key,data,selected,endable,simulated,completed})=>({key,data,selected,endable,simulated,completed})));
 root.hidden=items.length===0;
 if(stamp===cardStamp)return;cardStamp=stamp;
 root.replaceChildren();
 for(const item of items){
  if(item.returnOnly){const back=button('返回自己的查詢',item.click);back.className='workspace-return-own';root.append(back);continue;}
  const shell=el('div','workspace-track-shell');
  const d=item.data,b=button('',item.click);b.className='workspace-track-card';b.dataset.division=d.group;b.dataset.trackKey=item.key;
  b.setAttribute('aria-pressed',String(item.selected));if(d.title)b.title=d.title;
  const head=el('span','workspace-track-head');head.append(el('span','workspace-track-name',d.label));if(item.selected)head.append(svgIcon('check'));
  const sub=el('span','workspace-track-sub',d.sub),state=el('span','workspace-track-state'+(d.active?' is-active':''));state.append(el('span','workspace-track-dot'),document.createTextNode(d.status));
  b.append(head,sub,state);shell.append(b);
  if(item.endable){shell.classList.add('has-end');const end=button('結束本次賽事',()=>{if(protectedChange()){say('請先儲存 TOP8 或牌組，再結束本次賽事。');return;}void handleEndCurrentEvent();});end.className='workspace-track-end';shell.append(end);}
  if(item.simulated||item.completed){shell.classList.add('has-end');const actions=el('div','workspace-assist-actions');if(item.simulated&&!item.completed)actions.append(button('模擬比賽結束',()=>finishSimulation()));actions.append(button(item.simulated?'結束模擬':'收起協助',()=>hideAssist(item.key,item.simulated)));shell.append(actions);}
  root.append(shell);
 }
 root.classList.toggle('workspace-single-track',items.length===1);
}
function noteHistory(detail){
 if(!live||role()==='none'||assist)return;
 const parsed=detail?.parsed,tid=String(parsed?.tid||'');
 if(!/^\d{1,16}$/.test(tid)||!detail?.ranking?.is_final)return;
 const title=String(detail.pairing?.title||detail.ranking?.title||eventTitles.get(tid)||'');
 if(title)eventTitles.set(tid,title);
 historyView={tid,title,current_round:Number(parsed.round)||1,active:false,historyView:true,user:uid(),viewedAt:Date.now(),player_ids:detail.playerIds||[detail.playerId].filter(Boolean)};
 renderTrackingCards();
}
function noteOwnWatch(w){
 if(!live||role()==='none')return;
 if(w&&String(w.user_id||'')!==uid())return;
 ownWatch=w||null;
 if(w?.title&&w?.tid)eventTitles.set(String(w.tid),String(w.title));
 renderTrackingCards();
}
function noteEvent(data){
 if(!live||role()==='none'||!data?.tid||!data?.title)return;
 eventTitles.set(String(data.tid),String(data.title));renderTrackingCards();
}
async function loadOwnTitle(){
 const viewed=historyView||ownWatch;
 if(!viewed?.tid||watchTitle(viewed)||Date.now()-titleCheckAt<30000)return;
 const user=uid(),epoch=authEpoch;titleCheckAt=Date.now();
 try{
  const response=await fetch(PAIRING_SUPABASE_URL+'/functions/v1/ptcg-pairing-archive',{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+pairingSession.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'list'})});
  const data=await response.json();if(!response.ok||!data.ok||uid()!==user||epoch!==authEpoch||role()==='none')return;
  for(const a of data.archives||[])if(a.tid&&a.title)eventTitles.set(String(a.tid),String(a.title));renderTrackingCards();
 }catch(_){}
}
async function loadAssist(){
 if(role()!=='admin'||assistListBusy||document.hidden)return;
 const user=uid(),epoch=authEpoch;assistUser=user;assistListBusy=true;
 try{
  const [data,status]=await Promise.all([authorizedWatchRequest('assist-list'),authorizedWatchRequest('status')]);
  if(role()!=='admin'||uid()!==user||epoch!==authEpoch)return;
  noteOwnWatch(status.watch);
  assistRows=Array.isArray(data.watches)?data.watches:[];
  for(const row of assistRows)if(row.active)dismissedAssist.delete(assistKey(row));
  if(assist&&!assist.simulated){const latest=visibleAssistRows().find(w=>assistKey(w)===assist.key);if(latest)Object.assign(assist,{title:latest.title,current_round:latest.current_round,next_round:latest.next_round,active:latest.active,completed:latest.completed});}
  for(const w of assistRows)if(w.title)eventTitles.set(String(w.tid),String(w.title));
  if(assist&&!assist.simulated&&!visibleAssistRows().some(w=>assistKey(w)===assist.key)&&!protectedChange()){returnOwn();say('協助賽事已結束追蹤，已回到自己的追蹤。');}else renderTrackingCards();void loadOwnTitle();
 }catch(e){if(uid()===user&&epoch===authEpoch)console.warn('協助清單讀取失敗',e);}
 finally{assistListBusy=false;}
}
function hideAssist(key,test=false){
 if(role()!=='admin'||protectedChange()){say('請先完成目前查詢及儲存，再收起協助。');return;}
 if(test){if(!simulated||assistKey(simulated)!==key)return;simulated=null;}
 else dismissedAssist.add(key);
 if(assist?.key===key)returnOwn();
 renderTrackingCards();
}
function finishSimulation(){
 if(role()!=='admin'||!simulated)return;
 simulated={...simulated,active:false,completed:true};
 if(assist?.simulated)Object.assign(assist,{active:false,completed:true});
 renderTrackingCards();say('模擬賽事已完成；仍可切換查看 TOP8，按結束模擬才收起。');
}
async function simulationArchive(action,extra={}){
 const user=uid(),epoch=authEpoch;
 if(role()!=='admin')throw Error('僅限最高管理者');
 const {data,error}=await pairingClient.auth.getSession();
 if(error||data?.session?.user?.id!==user||role()!=='admin'||epoch!==authEpoch)throw Error('請重新登入');
 const response=await fetch(PAIRING_SUPABASE_URL+'/functions/v1/ptcg-pairing-archive',{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action,...extra})});
 const result=await response.json();
 if(role()!=='admin'||uid()!==user||epoch!==authEpoch)throw Error('登入帳號已變更');
 if(!response.ok||!result.ok)throw Error(result.error||'讀取封存失敗');return result;
}
async function loadSimulationEvents(){
 if(role()!=='admin'||simulationBusy)return;
 simulationBusy=true;const select=$('workspaceSimulationEvent');try{
 const result=await simulationArchive('list');
 select.replaceChildren(new Option('選擇已完成封存的賽事',''));
 for(const a of result.archives||[])if(a.status==='completed'&&a.final_seen_at&&divisionOf(a.title)!=='All')select.add(new Option(a.title||a.tid,String(a.tid)));
 say('選擇另一組別的歷史賽事，再開始模擬。');
 }catch(e){say(e.message);}finally{simulationBusy=false;}
}
async function startSimulation(){
 if(role()!=='admin'||simulationBusy||protectedChange()||assist)return;
 const tid=$('workspaceSimulationEvent')?.value||'';
 if(!/^\d{1,16}$/.test(tid)){say('請先讀取並選擇已封存的賽事。');return;}
 if(String(personalContext()?.tid)===tid){say('請選擇與自己目前不同的賽事。');return;}
 simulationBusy=true;try{
 const result=await simulationArchive('get',{tid,round:null}),a=result.archive;
 if(String(a?.event?.tid)!==tid||a.event.status!=='completed'||!a.final?.standings?.length)throw Error('該賽事未完成封存');
 const player=a.final.standings.find(p=>/^tw\d{1,16}$/i.test(String(p.id||'')));
 if(!player)throw Error('封存沒有可供測試的玩家');
 const round=Number(a.rounds?.[0]?.round_no)||1;
 simulated={simulated:true,active:true,completed:false,tid,title:a.event.title||'',player_ids:[String(player.id)],current_round:round,source_url:'https://tcg.sfc-jpn.jp/tour.asp?tid='+tid};
 assistUser=uid();renderTrackingCards();say('模擬家長卡片已出現。可切換配對、牌組偵察、TOP8，並模擬比賽結束。');
 }catch(e){say(e.message);}finally{simulationBusy=false;}
}
function init(){
 main=live?document.querySelector('main.pairing-main'): $('historyProtectedMain');if(!main)return;
 main.classList.add('workspace-main',live?'workspace-live':'workspace-history');
 bar=el('div','workspace-bar');bar.setAttribute('aria-label','功能切換');
 const title=el('div','workspace-titlebar'),heading=el('div','workspace-title-heading');heading.append(svgIcon('menu'),el('strong','',live?'即時配對':'賽事歷史中心'));title.append(heading,el('span','workspace-version',window.PTCG_SITE_VERSION||'v3.12.1'));bar.append(title);
 if(live){const cards=el('div','workspace-track-grid workspace-single-track');cards.id='workspaceTrackingCards';cards.hidden=true;cards.setAttribute('aria-label','追蹤賽事切換');bar.append(cards);}
 const nav=el('nav','workspace-tabs');nav.setAttribute('aria-label','頁面功能');
 defs.forEach(([id,label])=>{const b=button('',()=>selectTab(id));b.dataset.workspaceTab=id;b.append(svgIcon(id),el('span','',label));nav.append(b);});bar.append(nav);

 if(!live){
 const row=el('div','workspace-groups');row.setAttribute('aria-label','組別篩選');for(const [id,name] of Object.entries(groups)){const b=button(name,()=>setGroup(id));b.dataset.workspaceGroup=id;b.setAttribute('aria-pressed',String(id===group));row.append(b);}bar.append(row);
 shared=el('div','workspace-shared-event');const event=$('matchArchiveEvent');if(event?.parentElement)shared.append(event.parentElement);bar.append(shared);
 const empty=el('div','workspace-top8-empty','此賽事尚無 TOP8 資料，請選擇已有預賽最終排名的高級球孩童／少年組。');empty.id='workspaceTop8Empty';empty.hidden=true;const p=$('historyKnockoutPanel');p?.before(empty);if(p)new MutationObserver(syncEmpty).observe(p,{attributes:true,attributeFilter:['hidden']});
 const list=$('pairingHistoryList');if(list)new MutationObserver(filterHistory).observe(list,{childList:true,subtree:true});
 document.addEventListener('workspace:archive-list',e=>{archiveGroups=new Map((e.detail?.archives||[]).map(a=>[String(a.tid),divisionOf(a.title)]));filterHistory();});
 }else{
 $('workspaceSimulationLoad')?.addEventListener('click',loadSimulationEvents);$('workspaceSimulationStart')?.addEventListener('click',startSimulation);
 window.addEventListener('click',e=>{if(!assist)return;const b=e.target.closest?.('#pairingLookupButton,#pairingStopButton,#pairingStartButton,#pairingEndEventButton,#pairingTestButton,#pairingFinalTestButton,#pairingAddPlayer,#pairingExtraPlayers button');if(!b)return;e.preventDefault();e.stopImmediatePropagation();if(b.id==='pairingLookupButton')void assistLookup();else say('協助模式不能更動追蹤或通知。');},true);
 }
 const status=el('div','workspace-status');status.id='workspaceStatus';status.setAttribute('role','status');bar.append(status);main.prepend(bar);selectTab(tab,false);
 document.addEventListener('pairing:auth-ready',async e=>{
 const key=e.detail?.allowed?uid()+':'+role():'';
 if(key===authKey){if(live){renderTrackingCards();void loadOwnTitle();}return;}authKey=key;authEpoch++;
 if(live){
 if(assist&&(assist.user!==uid()||role()!=='admin'))returnOwn(true);
 assistRows=[];assistUser='';historyView=null;simulated=null;dismissedAssist.clear();eventTitles.clear();titleCheckAt=0;
 if($('workspaceSimulationTools'))$('workspaceSimulationTools').hidden=role()!=='admin';
 ownWatch=role()!=='none'&&activePairingWatch?.user_id===uid()?activePairingWatch:null;
 renderTrackingCards();if(role()==='admin')void loadAssist();else if(role()!=='none')void loadOwnTitle();
 }else{
 groupTouched=false;group='All';setGroup('All',true);if(role()==='guest'){const user=uid();try{const {data,error}=await pairingClient.rpc('pairing_my_guest_defaults');const g=data?.group||data?.default_group;if(!error&&uid()===user&&!groupTouched&&Object.hasOwn(groups,g))setGroup(g,true);}catch(_){}}
 }
 });
 if(live){
  renderTrackingCards();
  document.addEventListener('pairing:match-rendered',e=>noteEvent(e.detail?.data));
  document.addEventListener('pairing:tracking-started',e=>{historyView=null;noteEvent(e.detail?.pairing);noteOwnWatch(e.detail?.watch);void loadOwnTitle();});
  document.addEventListener('pairing:tracking-stopped',e=>noteOwnWatch(e.detail?.watch));
  document.addEventListener('pairing:history-mode',e=>{noteHistory(e.detail);document.dispatchEvent(new CustomEvent('pairing:current-event-changed'));void loadOwnTitle();});
  document.addEventListener('pairing:current-event-ended',e=>{historyView=null;noteOwnWatch(e.detail?.remainingWatch||null);say('');selectTab('watch',false);});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&role()==='admin')void loadAssist();if(!document.hidden)void autoCloseOwn();});
  window.setInterval(()=>{if(!document.hidden&&role()==='admin')void loadAssist();else if(!document.hidden&&role()!=='none')void loadOwnTitle();void autoCloseOwn();},15000);
 }
}
window.PTCGWorkspace={divisionOf,isAssist,isSimulation:()=>!!assist?.simulated,isTab:name=>tab===name,assistContext:()=>role()==='admin'?assist:null,historyContext:()=>!assist&&historyView?.user===uid()?historyView:null,personalContext:()=>!assist?personalContext():null,canAutoEnd:(context,watch)=>!assist&&canAutoEnd(context,watch)&&autoFormMatches(context),noteOwnWatch,noteEvent};
document.addEventListener('DOMContentLoaded',init,{once:true});
})();
