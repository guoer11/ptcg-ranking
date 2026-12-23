(() => {
  'use strict';
  if(window.__ptcgHistoryKnockout)return;
  window.__ptcgHistoryKnockout=true;
  const $=id=>document.getElementById(id);
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ENDPOINT='https://ceobnyikrudlxasyjukg.supabase.co/functions/v1/ptcg-pairing-archive';
  const names=['champion','runner_up','semi_one','semi_two'];
  const labels=['冠軍 · 100 LP','亞軍 · 75 LP','四強 · 50 LP','四強 · 50 LP'];
  let current=null,eventId='',mapped=null,generation=0;
  let tournamentsCache=null,knockoutCache=null;
  const publicRequests=new Map();
  const PUBLIC_CACHE_MS=60*1000;

  async function publicJson(path){
    const existing=publicRequests.get(path);
    if(existing && Date.now()-existing.at<PUBLIC_CACHE_MS)return existing.promise;
    const promise=(async()=>{
      const response=await fetch(path,{cache:'no-cache'});
      if(!response.ok)throw new Error('無法讀取 '+path);
      return response.json();
    })();
    publicRequests.set(path,{at:Date.now(),promise});
    try{return await promise;}catch(error){if(publicRequests.get(path)?.promise===promise)publicRequests.delete(path);throw error;}
  }
  function status(message,failed=false){
    const el=$('historyKnockoutStatus');
    if(!el)return;
    el.textContent=message;
    el.dataset.error=failed?'1':'0';
  }
  function ultraTop8Group(title){
    if(!/(UBL|高級球|Ultra)/i.test(title)||/(大師組|Master)/i.test(title))return '';
    const junior=/(孩童|Junior)/i.test(title),senior=/(少年|Senior)/i.test(title);
    return junior===senior?'':junior?'Junior':'Senior';
  }
  function getTop(archive){
    const rows=archive?.final?.standings;
    const size=masterTitle(String(archive?.event?.title||''))?16:8;
    const narrow=size===16&&archive?.final?.cut_size===16;
    if(!Array.isArray(rows)||rows.length<(narrow?size:size+1))return null;
    const top=rows.filter(row=>Number.isInteger(row.rank)&&row.rank>=1&&row.rank<=size)
      .sort((a,b)=>a.rank-b.rank);
    if(size===16&&((narrow?(rows.length!==16||!Number.isInteger(archive.final.player_count)||archive.final.player_count<17):Number(archive.final.player_count)!==rows.length)||!['official_final','completed_last_round'].includes(String(archive.final.source_status))))return null;
    if(top.length!==size||new Set(top.map(p=>p.rank)).size!==size
      ||new Set(top.map(p=>String(p.id).toLowerCase())).size!==size
      ||(size===16&&top.some(p=>!/^tw\d{6,12}$/i.test(String(p.id)))))return null;
    return top;
  }
  function labelFor(row){
    const id=String(row.id||'').toLowerCase();
    const real=current?.context?.real_names?.[id];
    const name=real||row.name||id;
    return `預賽 ${row.rank} · ${name}${name===id?'':('（'+id+'）')}`;
  }
  function selected(){
    return names.map(name=>String($('historyKnockout_'+name)?.value||'').toLowerCase());
  }
  function drawPreview(){
    if(!current)return;
    const top=getTop(current)||[];
    const chosen=selected();
    const unique=chosen.every(Boolean)&&new Set(chosen).size===4;
    const ids=new Set(top.map(p=>String(p.id).toLowerCase()));
    const valid=unique&&chosen.every(id=>ids.has(id));
    $('historyKnockoutSave').disabled=!valid;
    const results=top.map(p=>{
      const id=String(p.id).toLowerCase(),at=chosen.indexOf(id);
      const finish=at===0?'冠軍':at===1?'亞軍':at>=2?'四強':'八強';
      const points=at===0?100:at===1?75:at>=2?50:25;
      return {p,finish,points};
    });
    $('historyKnockoutPreview').innerHTML=`<table><thead><tr><th>預賽名次</th><th>玩家</th><th>複賽成績</th><th>LP</th></tr></thead><tbody>
      ${results.map(({p,finish,points})=>`<tr><td>${p.rank}</td><td>${escape(current.context?.real_names?.[String(p.id).toLowerCase()]||p.name||p.id)}
        <small>${escape(p.id)}</small></td><td>${valid?finish:'尚未完成設定'}</td><td>${valid?points:'—'}</td></tr>`).join('')}
      </tbody></table>`;
    if(!valid)status('請從預賽前八名選出四位不重複的選手。其餘四位將自動成為八強。');
    else status('檢查通過：冠軍 1 位、亞軍 1 位、四強 2 位，其他 4 位自動八強。');
  }
  function savedSelections(results){
    if(!Array.isArray(results)||results.length!==8)return null;
    const champion=results.find(x=>x.final_rank===1)?.player_id;
    const runner=results.find(x=>x.final_rank===2)?.player_id;
    const semis=results.filter(x=>x.final_rank===3).map(x=>x.player_id);
    if(!champion||!runner||semis.length!==2)return null;
    return [champion,runner,...semis];
  }
  // 七場固定籤位；不從既有冠亞軍名次反向猜測個別對戰勝負。
// A separate historical TOP16 bracket, never used by the existing TOP8 LP workflow.
// This is a conventional seeded proposal; actual first-round pairs must be
// confirmed by the administrator for this specific TID before recording wins.
const MASTER_PAIRS=[[1,16],[8,9],[4,13],[5,12],[3,14],[6,11],[7,10],[2,15]];
const MASTER_GAMES=[
  ...MASTER_PAIRS.map((seeds,i)=>({key:'r16'+(i+1),stage:'r16',label:'十六強 '+(i+1),seeds})),
  ...Array.from({length:4},(_,i)=>({key:'qf'+(i+1),stage:'qf',label:'八強 '+(i+1),from:['r16'+(2*i+1),'r16'+(2*i+2)]})),
  {key:'sf1',stage:'sf',label:'四強 ①',from:['qf1','qf2']},
  {key:'sf2',stage:'sf',label:'四強 ②',from:['qf3','qf4']},
  {key:'final',stage:'final',label:'冠軍決賽',from:['sf1','sf2']}
];
function masterTitle(title){
  return /(?:UBL|高級球|Ultra)/i.test(title)&&/(?:大師組|Master)/i.test(title)&&!/(?:孩童|Junior|少年|Senior)/i.test(title);
}

  const TOP8_GAMES=[
    {key:'qf1',stage:'qf',label:'八強 ①',seeds:[1,8]},
    {key:'qf2',stage:'qf',label:'八強 ②',seeds:[4,5]},
    {key:'qf3',stage:'qf',label:'八強 ③',seeds:[3,6]},
    {key:'qf4',stage:'qf',label:'八強 ④',seeds:[2,7]},
    {key:'sf1',stage:'sf',label:'四強 ①',from:['qf1','qf2']},
    {key:'sf2',stage:'sf',label:'四強 ②',from:['qf3','qf4']},
    {key:'final',stage:'final',label:'冠軍決賽',from:['sf1','sf2']}
  ];
  let bracketGames=TOP8_GAMES,bracketKeys=TOP8_GAMES.map(game=>game.key),masterMode=false,masterConfirmed=false,masterRevision=null;
  let bracketWinners={},bracketBase={},bracketConflict=null,bracketDirty=false,bracketStage='qf',bracketBusy=false;
  // A shared presentation preference, not a second bracket or data store.
  const VIEW_KEY='ptcg:bracket-view';
  const desktop=window.matchMedia?.('(min-width: 901px)');
  function readBracketView(){
    try{return window.localStorage?.getItem(VIEW_KEY)==='detail'?'detail':'overview';}
    catch(_){return 'overview';}
  }
  let bracketView=readBracketView(),temporaryDetail=false;
  const overviewActive=()=>desktop?.matches===true&&bracketView==='overview'&&!temporaryDetail;
  function changeBracketView(view){
    if(!['overview','detail'].includes(view))return;
    bracketView=view;temporaryDetail=false;
    try{window.localStorage?.setItem(VIEW_KEY,view);}catch(_){}
    drawBracket();
  }
  const fullscreenPanel=()=>$('historyKnockoutPanel');
  function isBracketFullscreen(){return !!fullscreenPanel()&&document.fullscreenElement===fullscreenPanel();}
  function closeBracketFullscreen(){
    if(isBracketFullscreen()&&typeof document.exitFullscreen==='function')
      Promise.resolve(document.exitFullscreen()).catch(()=>{});
  }
  async function toggleBracketFullscreen(){
    const panel=fullscreenPanel();
    try{
      if(isBracketFullscreen())await document.exitFullscreen();
      else if(panel&&typeof panel.requestFullscreen==='function'){
        panel.open=true;await panel.requestFullscreen();
      }
    }catch(_){bracketStatus('瀏覽器未允許全螢幕；仍可使用一般全覽模式。',true);}
  }
  function bracketViewControls(){
    if(desktop?.matches!==true)return '';
    const overview=overviewActive();
    const fullscreen=typeof fullscreenPanel()?.requestFullscreen==='function'&&document.fullscreenEnabled!==false;
    return '<div class="history-bracket-view-tools" role="group" aria-label="對戰樹顯示模式">'+
      '<button type="button" data-bracket-view="overview" aria-pressed="'+overview+'">全覽模式</button>'+
      '<button type="button" data-bracket-view="detail" aria-pressed="'+!overview+'">詳細模式</button>'+
      (fullscreen?'<button type="button" data-bracket-fullscreen="1">'+(isBracketFullscreen()?'離開全螢幕':'全螢幕')+'</button>':'')+'</div>';
  }
  function overviewOption(game,slot){
    const player=slot.id?bracketPlayer(slot.id):null;
    const winner=!!player&&bracketWinners[game.key]===slot.id;
    const loser=!!player&&!!bracketWinners[game.key]&&!winner;
    const result=winner?(game.key==='final'?'冠軍':'晉級'):loser?'淘汰':'';
    const cls='history-overview-player'+(winner?' is-winner':loser?' is-eliminated':'')+(!player?' is-unavailable':'');
    const name=player?player.name:'待確認';
    const label=player?'第'+player.rank+'名':slot.hint;
    const contents='<span class="history-overview-seed">'+escape(label)+'</span><strong class="history-overview-name">'+escape(name)+'</strong>'+
      (result?'<span class="history-overview-result">'+result+'</span>':'');
    if(!player)return '<div class="'+cls+'">'+contents+'</div>';
    return '<button type="button" class="'+cls+'" data-bracket-inspect="'+game.key+'" title="'+escape(label+' · '+name+' · 查看詳細資料')+
      '" aria-label="'+escape(label+' '+name+(result?' '+result:'')+'，查看詳細資料')+'">'+contents+'</button>';
  }
  function overviewTree(stages){
    return '<div class="history-overview" data-overview-size="'+(masterMode?16:8)+'">'+stages.map(stage=>
      '<section class="history-overview-stage" data-overview-stage="'+stage[0]+'"><h4>'+stage[1]+'</h4><div class="history-overview-matches">'+
      bracketGames.filter(g=>g.stage===stage[0]).map(game=>
        '<div class="history-overview-slot"><div class="history-overview-match" aria-label="'+escape(game.label)+'">'+
        bracketSlots(game).map(slot=>overviewOption(game,slot)).join('')+'</div></div>'
      ).join('')+'</div></section>'
    ).join('')+'</div>';
  }
  function inspectBracketGame(key){
    const game=bracketGames.find(g=>g.key===key);
    if(!game||!current)return;
    temporaryDetail=true;bracketStage=game.stage;drawBracket();
    $('historyKnockoutBracket')?.querySelector?.('[data-bracket-game="'+game.key+'"]')?.scrollIntoView?.({block:'nearest'});
  }
  const isLive=()=>typeof location!=='undefined'&&location.pathname.endsWith('pairing.html');
  const isAdmin=()=>typeof pairingAccessRole!=='undefined'&&pairingAccessRole==='admin';
  const canEdit=()=>pairingAuthorized&&(isLive()||isAdmin())&&!window.PTCGWorkspace?.isSimulation?.()&&(!masterMode||masterConfirmed);
  function bracketCount(){return bracketKeys.filter(key=>Boolean(bracketWinners[key])).length;}
  function bracketPlayer(id){
    const row=(getTop(current)||[]).find(p=>String(p.id).toLowerCase()===id);
    // Only this event's recorded deck; never substitute a previous-event deck.
    const recorded=String(current?.context?.decks?.[id]?.current?.deck||'').trim();
    return row?{id,rank:row.rank,name:String(current?.context?.real_names?.[id]||row.name||id),
      deck:recorded}:null;
  }
  function bracketSlots(game) {
    if(game.seeds){
      const top=getTop(current)||[];
      return game.seeds.map(seed=>{
        const row=top.find(p=>p.rank===seed);
        return {id:row?String(row.id).toLowerCase():'',hint:'第'+seed+'名'};
      });
    }
    return game.from.map((from,i)=>({id:bracketWinners[from]||'',
      hint:(bracketGames.find(g=>g.key===from)?.label||from)+' 勝者'}));
  }
  function bracketOption(game,slot) {
    const player=slot.id?bracketPlayer(slot.id):null;
    const selected=!!player&&bracketWinners[game.key]===slot.id;
    const eliminated=!!bracketWinners[game.key]&&!!player&&!selected;
    const cls='history-bracket-pick'+(selected?' is-winner':'')+(eliminated?' is-eliminated':'')+
      (!player?' is-unavailable':'');
    // Text stays outside buttons so Chrome and iOS can select just the name or PTCG ID.
    const action=player&&canEdit()
      ?'<button type="button" class="history-bracket-result" data-bracket-pick="'+game.key+
       '" data-player-id="'+escape(slot.id)+'" aria-pressed="'+String(selected)+'">'+
       (selected?'✓ 晉級':(eliminated?'淘汰':'選為勝者'))+'</button>'
      :'<span class="history-bracket-result is-pending">'+(selected?'✓ 晉級':eliminated?'淘汰':'待確認')+'</span>';
    return '<div class="'+cls+'">'+
      '<div class="history-bracket-pick-main">'+
      '<span class="history-bracket-seed">'+escape(slot.hint)+'</span>'+
      '<span class="history-bracket-player-line"><strong class="history-bracket-copytext">'+escape(player?player.name:'待確認')+'</strong>'+
      (player?.deck?'<span class="history-bracket-deck history-bracket-copytext" title="本場已記錄牌組（不代表逐輪確認）">'+escape(player.deck)+'</span>':'')+
      '</span>'+
      (player?'<small class="history-bracket-copytext">'+escape(player.id)+'</small><span class="history-bracket-history" data-top8-history-player="'+escape(player.id)+'" hidden></span>':'')+
      '</div>'+action+'</div>';
  }
  function bracketMatch(game){
    const slots=bracketSlots(game),selected=bracketWinners[game.key]||'';
    return '<div class="history-bracket-match" data-bracket-game="'+game.key+'"><div class="history-bracket-match-title"><span>'+
      escape(game.label)+'</span><span>'+(selected?'勝者已確認':'尚未確認')+'</span></div>'+
      slots.map(slot=>bracketOption(game,slot)).join('')+'</div>';
  }
  function bracketStatus(message,failed=false){
    const el=$('historyBracketStatus');
    if(el){el.textContent=message;el.dataset.error=failed?'1':'0';}
  }
  function drawBracket(){
    const root=$('historyKnockoutBracket'),saveBtn=$('historyBracketSave');
    if(!root||!current)return;
    const stages=masterMode?[['r16','十六強'],['qf','八強'],['sf','四強'],['final','決賽']]:[['qf','八強'],['sf','四強'],['final','決賽']];
    const count=bracketCount(),winner=bracketPlayer(bracketWinners.final||'');
    root.dataset.cut=masterMode?'16':'8';
    const overview=overviewActive();
    root.dataset.view=overview?'overview':'detail';
    root.innerHTML=
      '<div class="history-bracket-head"><strong class="history-bracket-progress">'+escape(current.event.title||'')+' · TOP'+(masterMode?16:8)+' · 已確認 '+count+' / '+bracketKeys.length+' 場</strong>'+
      bracketViewControls()+'</div><p class="history-bracket-notice">'+(overview?'全覽模式只呈現姓名、預賽名次及晉級狀態。點選選手可查看完整牌組與戰況，或切換詳細模式登記勝負。':canEdit()?'姓名與 PTCG ID 可直接選取複製；按「選為勝者」確認戰況，再按一次取消。變更上一輪會清除不符合的後續結果。':'歷史複賽戰況（唯讀）；未登記的場次不推測勝負。')+'</p>'+
      (masterMode?'<p class="history-bracket-notice">TOP16 採預賽名次建議籤位，須比對當場官方實際複賽對戰。僅供歷史紀錄，不影響 LP 試算。</p>'+
        (isAdmin()&&!masterConfirmed?'<button type="button" class="secondary-btn" data-master-confirm="1">確認本場為 TOP16 且籤位相符</button>':(!masterConfirmed?'<p class="history-bracket-notice">籤位尚待管理者確認。</p>':'')):'')+
      (overview?overviewTree(stages):'<div class="history-bracket-tabs" aria-label="切換複賽輪次">'+stages.map(stage=>
        '<button type="button" class="history-bracket-tab'+(bracketStage===stage[0]?' active':'')+
        '" data-bracket-stage="'+stage[0]+'" aria-pressed="'+String(bracketStage===stage[0])+'">'+stage[1]+'</button>'
      ).join('')+'</div>'+
      '<div class="history-bracket-columns">'+stages.map(stage=>
        '<section class="history-bracket-stage'+(bracketStage===stage[0]?' is-mobile-active':'')+'">'+
        '<h4>'+stage[1]+'</h4><div class="history-bracket-matches">'+
        bracketGames.filter(game=>game.stage===stage[0]).map(bracketMatch).join('')+
        '</div></section>'
      ).join('')+'</div>')+
      (winner?'<div class="history-bracket-champion">🏆 冠軍：'+escape(winner.name)+'（預賽第'+winner.rank+'名）</div>':'');
    window.PTCGOfficialDecks?.renderHistoryLinks?.(root,String(current.event.tid),String(current.event.title||''));
    const legacy=$('historyKnockoutLegacy');
    if(legacy)legacy.hidden=masterMode||!isAdmin()||count>0||!!current?.knockout?.podium?.bracket||isLive()||!eventId;
    if(bracketConflict){
      const names=bracketConflict.games.map(key=>bracketGames.find(g=>g.key===key)?.label||key);
      root.innerHTML+='<div class="history-bracket-champion" role="alert">戰況衝突：'+escape(names.join('、'))+'。暫停 LP 更新。'+(isAdmin()?'<p>現有紀錄與另一份登記均已保存，請選擇採用的完整戰況。</p><div>'+bracketConflict.games.map(key=>escape((bracketGames.find(g=>g.key===key)?.label||key)+'：現有 '+(bracketPlayer(bracketConflict.stored[key])?.name||'未確認')+' ／另一份 '+(bracketPlayer(bracketConflict.incoming[key])?.name||'未確認'))).join('<br>')+'</div><button type="button" class="secondary-btn" data-bracket-resolve="keep">保留現有戰況</button> <button type="button" class="secondary-btn" data-bracket-resolve="adopt">採用另一份戰況</button>':' 等待管理者裁決。')+'</div>';
    }
    if(saveBtn){saveBtn.hidden=!canEdit();saveBtn.disabled=!canEdit()||bracketBusy||!bracketDirty||!!bracketConflict;saveBtn.textContent=bracketBusy?'儲存中…':'儲存目前戰況';}
    if(bracketDirty&&$('historyBracketStatus')?.dataset.error!=='1')bracketStatus(masterMode
      ?'尚未儲存：已確認 '+count+' / 15 場；只記錄實際戰況，不更新 LP。'
      :count===7?'尚未儲存：七場已填完，儲存後會同步冠亞軍、四強與 LP。'
      :'尚未儲存：已確認 '+count+' / 7 場；不完整戰況只會保存，不會更新 LP。');
  }
  function updateBracketWinner(key,id){
    const game=bracketGames.find(g=>g.key===key);
    if(!canEdit()||!game||bracketBusy||bracketConflict||!id||!bracketSlots(game).some(slot=>slot.id===id))return;
    bracketWinners[key]=bracketWinners[key]===id?'':id;
    // 上游勝者改變時，只清空受影響的四強或決賽結果。
    for(const later of bracketGames.filter(g=>g.from)){
      const slots=bracketSlots(later).map(slot=>slot.id);
      if(bracketWinners[later.key]&&!slots.includes(bracketWinners[later.key]))
        bracketWinners[later.key]='';
    }
    bracketDirty=true;
    bracketStatus('',false);
    drawBracket();
  }
  async function saveBracket(resolve=''){
    if(masterMode){if(!resolve)await saveMaster();return;}
    if(!canEdit()||bracketBusy||(!bracketDirty&&!resolve)||(!resolve&&bracketConflict)||!pairingAuthorized||!pairingSession?.access_token||!current)return;
    if(resolve&&(!isAdmin()||!bracketConflict))return;
    const targetTid=String(current.event.tid),targetEvent=eventId;
    if(isLive()){try{const input=$('pairingSourceUrl')?.value;if(input&&new URL(input).searchParams.get('tid')!==targetTid){bracketStatus('賽事網址已變更，請先切回原賽事再儲存。',true);return;}}catch(_){return;}}
    const currentWinners=Object.fromEntries(bracketKeys.map(k=>[k,bracketWinners[k]||'']));
    bracketBusy=true;drawBracket();bracketStatus('正在儲存已確認的複賽戰況…');
    try{
      const response=await fetch(ENDPOINT,{method:'POST',cache:'no-store',headers:{
        Authorization:'Bearer '+pairingSession.access_token,'Content-Type':'application/json'
      },body:JSON.stringify({action:'save-knockout-bracket',tid:targetTid,
        event_id:targetEvent,winners:currentWinners,base_winners:bracketBase,...(resolve?{resolve_conflict:resolve,conflict_id:bracketConflict.id}:{})})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok||!data.ok)throw new Error(data.error||'儲存失敗');
      if(String(current?.event?.tid)!==targetTid||(isLive()&&selectedLiveTid()!==targetTid))return;
      bracketWinners=data.winners||currentWinners;bracketBase={...bracketWinners};bracketConflict=data.conflict||null;bracketDirty=false;
      if(current.knockout?.podium)current.knockout.podium.bracket={winners:bracketWinners,conflict:bracketConflict};
      document.dispatchEvent?.(new CustomEvent('archive:invalidate',{detail:{tid:targetTid}}));
      if(data.conflict){bracketStatus('雙方紀錄已保留；有衝突，暫停 LP 更新。',true);}
      else if(data.sync_waiting){bracketStatus('戰況已儲存；官方賽事對應或試算尚未完成，系統將自動重試同步。');}
      else if(data.complete){
        bracketStatus(data.sync_triggered
          ?'七場戰況已儲存，冠亞軍及 LP 試算同步已啟動。官方成績仍優先。'
          :'戰況已儲存，但積分試算同步失敗：'+(data.sync_error||'請稍後再試'),!data.sync_triggered);
      }else bracketStatus('已儲存 '+data.confirmed+' / 7 場；其餘保留待確認，不會推測勝負。');
    }catch(e){bracketStatus('儲存失敗：'+String(e.message||e),true);}
    finally{bracketBusy=false;drawBracket();}
  }

  async function saveMaster(){
    if(!masterMode||!canEdit()||!bracketDirty||bracketBusy||!current||!pairingSession?.access_token)return;
    const tid=String(current.event.tid),user=pairingSession.user?.id;
    if(isLive()&&selectedLiveTid()!==tid){bracketStatus('賽事網址已變更，請先切回原賽事再儲存。',true);return;}
    bracketBusy=true;drawBracket();bracketStatus('正在儲存大師組複賽戰況…');
    try{
      const response=await fetch(ENDPOINT,{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+pairingSession.access_token,'Content-Type':'application/json'},
        body:JSON.stringify({action:'save-master-bracket',tid,confirmed:true,base_revision:masterRevision,winners:Object.fromEntries(bracketKeys.map(k=>[k,bracketWinners[k]||'']))})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok||!data.ok)throw Error(data.error||'儲存失敗');
      if(!pairingAuthorized||pairingSession?.user?.id!==user||String(current?.event?.tid)!==tid||(isLive()&&selectedLiveTid()!==tid))return;
      masterRevision=data.revision;bracketWinners=data.winners;bracketBase={...data.winners};bracketDirty=false;
      current.knockout={...(current.knockout||{}),updated_at:data.revision,podium:{...(current.knockout?.podium||{}),master_bracket:data.bracket}};
      document.dispatchEvent(new CustomEvent('archive:invalidate',{detail:{tid}}));
      bracketStatus('已儲存 '+data.confirmed_games+' / 15 場；不更新 LP。');
    }catch(e){bracketStatus('儲存失敗：'+String(e.message||e),true);}
    finally{bracketBusy=false;if(current&&String(current.event.tid)===tid)drawBracket();}
  }
  function renderMaster(archive,tid,panel){
    const same=masterMode&&String(current?.event?.tid)===String(tid)&&panel.dataset.ready==='1';
    if(same&&(bracketBusy||bracketDirty))return;
    const priorStage=bracketStage;
    const first=!same;
    if(first)temporaryDetail=false;
    ++generation;current=archive;eventId='';masterMode=true;bracketGames=MASTER_GAMES;bracketKeys=bracketGames.map(g=>g.key);
    const saved=archive.knockout?.podium?.master_bracket;
    const currentSeeds=getTop(archive).map(p=>[p.rank,String(p.id).toLowerCase()]);
    if(saved&&JSON.stringify(saved.seeds)!==JSON.stringify(currentSeeds)){
      masterConfirmed=false;bracketWinners={};bracketBase={};bracketDirty=false;bracketBusy=false;
      panel.dataset.ready='0';panel.hidden=false;
      $('historyKnockoutBracket').textContent='官方預賽名次已變更，既有 TOP16 戰況已保留；暫停編輯，請先確認原始籤位。';
      if($('historyBracketSave'))$('historyBracketSave').hidden=true;
      if($('historyKnockoutLegacy'))$('historyKnockoutLegacy').hidden=true;
      bracketStatus('籤位不一致，未覆寫任何歷史結果。',true);return;
    }
    masterConfirmed=saved?.confirmed===true;
    masterRevision=archive.knockout?.updated_at||null;
    bracketWinners=Object.fromEntries(bracketKeys.map(k=>[k,String(saved?.winners?.[k]||'').toLowerCase()]));
    bracketBase={...bracketWinners};bracketConflict=null;bracketDirty=false;bracketBusy=false;bracketStage=first?'r16':priorStage;
    panel.dataset.ready='1';panel.hidden=false;
    if(isLive()){const actions=$('historyBracketActions');if(actions)actions.hidden=false;if(first)panel.open=true;}
    drawBracket();
    bracketStatus(masterConfirmed?'戰況已載入：目前確認 '+bracketCount()+' / 15 場。':'請先確認本場實際 TOP16 籤位。');
  }
  async function render(archive,tid){
    if(!pairingAuthorized)return;
    const panel=$('historyKnockoutPanel');
    if(!panel)return;
    const top=getTop(archive);
    const title=String(archive?.event?.title||'');
    const group=ultraTop8Group(title);
    if(masterTitle(title)&&top&&archive?.event?.final_seen_at){renderMaster(archive,tid,panel);return;}
    masterMode=false;masterConfirmed=false;masterRevision=null;bracketGames=TOP8_GAMES;bracketKeys=bracketGames.map(g=>g.key);
    if(!top||!group
        ||!archive?.event?.final_seen_at){if(isLive())showLiveEmpty('等待預賽最終排名');else{panel.hidden=true;current=null;eventId='';}return;}
    // Do not overwrite the owner's unsaved selections when changing only the
    // viewed Round of the same archived event.
    if(current?.event?.tid===tid&&panel.dataset.ready==='1'){
      if(bracketBusy||bracketDirty)return;
      current=archive;
      bracketWinners=Object.fromEntries(bracketKeys.map(k=>[k,String(archive.knockout?.podium?.bracket?.winners?.[k]||'').toLowerCase()]));
      bracketBase={...bracketWinners};bracketConflict=archive.knockout?.podium?.bracket?.conflict||null;
      drawBracket();
      if(bracketConflict)bracketStatus('戰況有衝突，等待管理者裁決。',true);
      else if(archive.knockout?.podium?.bracket?.sync_pending)bracketStatus('七場已儲存，等待 LP 自動同步。');
      else bracketStatus('戰況已同步：目前確認 '+bracketCount()+' / 7 場。');
      return;
    }
    const request=++generation;
    temporaryDetail=false;
    current=archive;eventId='';if(!isLive())panel.hidden=true;panel.dataset.ready='0';
    try{
      const [sources,oldKnockout,tournaments]=isLive()?[{sources:[]},{events:{}},{events:[]}]:await Promise.all([
        publicJson('data/preliminary_sources.json'),
        knockoutCache||publicJson('data/knockout_results.json'),
        tournamentsCache||publicJson('data/tournaments.json')
      ]);
      if(request!==generation)return;
      knockoutCache=oldKnockout;tournamentsCache=tournaments;
      const source=(sources.sources||[]).find(x=>String(x.tid)===String(tid)
        &&x.league==='Ultra'&&x.group===group);
      
      const match=(tournaments.events||[]).find(e=>String(e.event_id)===String(source?.event_id||'')
        &&e.league==='Ultra'&&e.group===group);
      eventId=match?String(source.event_id):'';
      const configured=archive.knockout?.podium?.results
        ||oldKnockout.events?.[eventId]?.results||[];
      const initial=savedSelections(configured)||['','','',''];
      const options='<option value="">請選擇選手</option>'+top.map(row=>
        `<option value="${escape(String(row.id).toLowerCase())}">${escape(labelFor(row))}</option>`).join('');
      if($('historyKnockoutForm'))$('historyKnockoutForm').innerHTML=names.map((name,i)=>
        `<label for="historyKnockout_${name}">${labels[i]}<select class="search-input" id="historyKnockout_${name}">${options}</select></label>`).join('');
      names.forEach((name,i)=>{
        const select=$('historyKnockout_'+name);
        if(!select)return;
        select.value=initial[i];
        select.addEventListener('change',drawPreview);
      });
      // 先載入逐場手動記錄；既有名次不能用來推算任何一場的勝者。
      bracketWinners=Object.fromEntries(bracketKeys.map(k=>[
        k,String(archive.knockout?.podium?.bracket?.winners?.[k]||'').toLowerCase()
      ]));
      bracketBase={...bracketWinners};bracketConflict=archive.knockout?.podium?.bracket?.conflict||null;
      bracketDirty=false;bracketStage='qf';bracketBusy=false;
      panel.dataset.ready='1';panel.hidden=false;
      if(isLive()){$('historyBracketActions').hidden=false;panel.open=true;}
      if($('historyKnockoutForm')&&eventId)drawPreview();drawBracket();
      if(!bracketCount()&&configured.length===8)
        bracketStatus('已保留原本登錄的冠亞軍名次，但缺少逐場勝負；請從八強開始手動確認，系統不會倒推。');
      else bracketStatus('戰況已載入：目前確認 '+bracketCount()+' / 7 場。');
      if(match?.results?.length){
        status('官方正式成績已公布：試算一律使用官方資料，這裡的複賽名次僅供歷史紀錄。');
      }else if(configured.length===8){
        status('已載入先前儲存的複賽成績，可修改後重新儲存。');
      }
    }catch(e){
      panel.hidden=false;status('讀取八強設定失敗：'+String(e.message||e),true);
    }
  }
  async function save(){
    if(!isAdmin()||!pairingAuthorized||!pairingSession?.access_token||!current||!eventId)return;
    const [champion,runner_up,semi_one,semi_two]=selected();
    const valid=[champion,runner_up,semi_one,semi_two].every(Boolean)
      &&new Set([champion,runner_up,semi_one,semi_two]).size===4;
    if(!valid)return;
    $('historyKnockoutSave').disabled=true;
    status('正在儲存複賽成績並觸發試算同步…');
    try{
      const response=await fetch(ENDPOINT,{method:'POST',cache:'no-store',headers:{
        Authorization:'Bearer '+pairingSession.access_token,
        'Content-Type':'application/json'
      },body:JSON.stringify({action:'save-knockout',
        tid:String(current.event.tid),event_id:eventId,
        champion,runner_up,semifinalists:[semi_one,semi_two]})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok||!data.ok)throw new Error(data.error||'成績儲存失敗');
      document.dispatchEvent?.(new CustomEvent('archive:invalidate',{detail:{tid:String(current.event.tid)}}));
      if(data.sync_triggered)status('複賽成績已儲存，本站試算同步已啟動；官方正式成績仍優先。');
      else status('複賽成績已儲存，但試算同步未啟動：'+(data.sync_error||'請稍後再試'),true);
    }catch(e){status('儲存失敗：'+String(e.message||e),true);}
    finally{if($('historyKnockoutSave'))$('historyKnockoutSave').disabled=false;}
  }
  document.addEventListener('archive:loaded',event=>{
    const archive=event.detail?.archive,tid=event.detail?.tid;
    if(archive&&tid)void render(archive,tid);
  });
  document.addEventListener('pairing:auth-ready',e=>{
    if(e.detail?.allowed&&!isAdmin()&&(!isLive()||masterMode&&current?.knockout?.podium?.master_bracket?.confirmed!==true)){bracketDirty=false;if(current){bracketWinners={...bracketBase};if(masterMode)masterConfirmed=current.knockout?.podium?.master_bracket?.confirmed===true;drawBracket();}}
    if(!e.detail?.allowed){closeBracketFullscreen();if(isLive())showLiveEmpty('目前尚無複賽資料');else{generation++;current=null;eventId='';
      const el=$('historyKnockoutPanel');if(el)el.hidden=true;}}
  });
  // Both pages refresh the same narrow endpoint. Realtime is backed by a 5s
  // fallback (including after the watch stops at preliminary final ranking).
  let liveBusy=false,liveChannel=null,liveUser='',liveTimer=null;
  function selectedLiveTid(){
    if(!isLive()||typeof readCurrentPairingEvent!=='function')return '';
    const saved=window.PTCGWorkspace?.assistContext?.()||window.PTCGWorkspace?.historyContext?.()||readCurrentPairingEvent();if(!saved)return '';
    try{const raw=$('pairingSourceUrl')?.value||'';const url=new URL(raw);return url.hostname==='tcg.sfc-jpn.jp'&&url.searchParams.get('tid')===String(saved.tid)?String(saved.tid):'';}catch(_){return '';}
  }
  function showLiveEmpty(message){
    if(!isLive())return;
    const panel=$('historyKnockoutPanel'),root=$('historyKnockoutBracket'),actions=$('historyBracketActions');
    if(!panel||!root)return;
    const changed=!!current||panel.dataset.ready==='1'||panel.dataset.empty!==message;
    if(changed){closeBracketFullscreen();temporaryDetail=false;generation++;current=null;eventId='';bracketWinners={};bracketBase={};bracketConflict=null;bracketDirty=false;masterMode=false;masterConfirmed=false;masterRevision=null;bracketGames=TOP8_GAMES;bracketKeys=TOP8_GAMES.map(g=>g.key);panel.dataset.ready='0';panel.dataset.empty=message;panel.open=window.PTCGWorkspace?.isTab?.('top8')===true;root.textContent=message;}
    panel.hidden=false;if(actions)actions.hidden=true;
  }
  window.PTCGTop8HasUnsaved=()=>bracketDirty||bracketBusy;
  document.addEventListener('workspace:archive-empty',()=>{if(!isLive()){closeBracketFullscreen();temporaryDetail=false;generation++;current=null;eventId='';bracketWinners={};bracketBase={};bracketDirty=false;const p=$('historyKnockoutPanel');if(p){p.hidden=true;p.dataset.ready='0';}}});
  async function refreshLive(){
    if(!pairingAuthorized||!pairingSession?.access_token)return;
    // Both views reuse the existing refresh lifecycle; no additional timer.
    if(!isLive()&&!current?.event?.tid)return;
    const tid=isLive()?selectedLiveTid():String(current.event.tid);
    if(isLive()&&!tid){showLiveEmpty('目前尚無複賽資料');return;}
    if(isLive()&&current&&String(current.event.tid)!==tid)showLiveEmpty('等待預賽最終排名');
    if(liveBusy||bracketBusy||bracketDirty)return;
    const user=pairingSession.user?.id;
    liveBusy=true;
    try{
      const response=await fetch(ENDPOINT,{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+pairingSession.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:isLive()?'top8-live':'top8-history',tid})});
      const data=await response.json();
      if(!pairingAuthorized||pairingSession?.user?.id!==user||(isLive()?selectedLiveTid()!==tid:String(current?.event?.tid)!==tid))return;
      if(!response.ok||!data.ok)throw Error(data.error||'讀取 TOP8 失敗');
      if(data.archive&&String(data.tid)===tid){
        if(isLive() && data.archive.event?.final_seen_at && typeof showPairingRanks==='function')
          showPairingRanks(tid,data.archive.final?.standings);
        await render(data.archive,tid);
      }
      else if(isLive())showLiveEmpty('等待預賽最終排名');
    }catch(error){if(isLive()&&selectedLiveTid()===tid&&!current)showLiveEmpty('等待預賽最終排名（暫時無法讀取）');console.warn('TOP8 同步',error);}
    finally{liveBusy=false;}
  }
  function startLive(){
    const user=pairingAuthorized?pairingSession?.user?.id:'';
    if(user===liveUser)return;
    if(liveChannel&&typeof pairingClient!=='undefined')void pairingClient?.removeChannel(liveChannel);
    liveChannel=null;liveUser=user||'';
    clearInterval(liveTimer);liveTimer=null;
    if(!user)return;
    if(typeof pairingClient!=='undefined'&&pairingClient?.channel){
      liveChannel=pairingClient.channel('top8-shared-'+user).on('postgres_changes',{event:'*',schema:'public',table:'pairing_top8_changes'},event=>{if(String(event.new?.tid)===String(isLive()?selectedLiveTid():current?.event?.tid))void refreshLive();}).subscribe();
    }
    liveTimer=setInterval(()=>{if(!document.hidden)void refreshLive();},5000);
    void refreshLive();
  }
  document.addEventListener('pairing:auth-ready',startLive);
  for(const event of ['pairing:tracking-started','pairing:history-mode','pairing:tracking-stopped','pairing:current-event-changed'])document.addEventListener(event,()=>{if(isLive())void refreshLive();});
  document.addEventListener('pairing:current-event-ended',()=>showLiveEmpty('目前尚無複賽資料'));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshLive();});
  document.addEventListener('official-deck:changed',()=>{const root=$('historyKnockoutBracket');if(root&&current)void window.PTCGOfficialDecks?.renderHistoryLinks?.(root,String(current.event.tid),String(current.event.title||''));});
  desktop?.addEventListener?.('change',()=>{if(current&&$('historyKnockoutPanel')?.dataset.ready==='1')drawBracket();});
  document.addEventListener('fullscreenchange',()=>{if(current&&$('historyKnockoutPanel')?.dataset.ready==='1')drawBracket();});
  document.addEventListener('DOMContentLoaded',()=>{
    if(isLive()){
      showLiveEmpty('目前尚無複賽資料');
      $('pairingSourceUrl')?.addEventListener('input',()=>{void refreshLive();});
      $('pairingSourceUrl')?.addEventListener('change',()=>{void refreshLive();});
    }
    $('historyKnockoutSave')?.addEventListener('click',()=>{void save();});
    $('historyBracketSave')?.addEventListener('click',()=>{void saveBracket();});
    $('historyKnockoutBracket')?.addEventListener('click',event=>{
      const button=event.target.closest('button');
      if(!button)return;
      if(button.dataset.bracketView){changeBracketView(button.dataset.bracketView);return;}
      if(button.dataset.bracketFullscreen){void toggleBracketFullscreen();return;}
      if(button.dataset.bracketInspect){inspectBracketGame(button.dataset.bracketInspect);return;}
      if(button.dataset.masterConfirm&&masterMode&&isAdmin()&&pairingAuthorized&&!bracketBusy){
        masterConfirmed=true;bracketDirty=true;drawBracket();return;
      }
      if(button.dataset.bracketStage){
        bracketStage=button.dataset.bracketStage;drawBracket();return;
      }
      if(button.dataset.bracketResolve){void saveBracket(button.dataset.bracketResolve);return;}
      if(button.dataset.bracketPick)updateBracketWinner(button.dataset.bracketPick,button.dataset.playerId);
    });
  },{once:true});
})();
