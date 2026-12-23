(() => {
  "use strict";
  if(window.__ptcgMatchArchiveUi) return;
  window.__ptcgMatchArchiveUi=true;
  const URL_API="https://ceobnyikrudlxasyjukg.supabase.co/functions/v1/ptcg-pairing-archive";
  const $=id=>document.getElementById(id);
  const escape=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  let archives=[],view=null,activeTid="",selectedRound="final";
  // Private, per-account in-memory cache only. Never persist archived player/deck
  // context in localStorage or share cached data across sign-ins.
  const archiveCache=new Map(),lastRoundByTid=new Map(),lastTidByGroup=new Map(),lastSearchByTid=new Map();
  let archiveGroup="All";
  const CACHE_MS=90*1000;
  const COMPLETED_CACHE_MS=5*60*1000;
  let archiveGeneration=0,loadedForUser="",refreshPromise=null;
  let manualArchiveController=null;
  const token=()=>typeof pairingSession!=="undefined"&&pairingAuthorized?pairingSession?.access_token:null;
  // Resolve the current SDK session rather than reusing a stale in-memory token
  // after iOS restores the page. Retry only read requests, never mutations.
  async function archiveAuth(user,rejectedToken=null) {
    const valid=()=>pairingAuthorized&&accountId()===user&&!!user;
    if(!valid())throw new Error("請先登入即時配對授權帳號");
    const auth=typeof pairingClient!=="undefined"?pairingClient?.auth:null;
    if(!auth?.getSession)return rejectedToken?null:token();
    const current=await auth.getSession();
    if(!valid()||current.error||current.data?.session?.user?.id!==user)throw new Error("登入已失效，請回玩家排行重新登入");
    let session=current.data.session;
    if(rejectedToken&&session.access_token===rejectedToken){
      if(!auth.refreshSession)return null;
      const renewed=await auth.refreshSession();
      if(!valid()||renewed.error||renewed.data?.session?.user?.id!==user)throw new Error("登入已失效，請回玩家排行重新登入");
      session=renewed.data.session;
    }
    return session.access_token||null;
  }
  async function api(action,extra={}) {
    const user=accountId(),auth=await archiveAuth(user);
    if(!auth)throw new Error("請先登入即時配對授權帳號");
    const send=async credential=>{
      if(!pairingAuthorized||accountId()!==user)throw new Error("登入帳號已變更");
      const response=await fetch(URL_API,{method:"POST",headers:{
        "Authorization":"Bearer "+credential,"Content-Type":"application/json"
      },body:JSON.stringify({action,...extra}),cache:"no-store"});
      const data=await response.json().catch(()=>({}));
      if(!pairingAuthorized||accountId()!==user)throw new Error("登入帳號已變更");
      return {response,data};
    };
    let {response,data}=await send(auth);
    if(["list","get"].includes(action)&&(response.status===401||((response.status===403||response.status===400)&&data.error==="授權驗證失敗"))){
      const next=await archiveAuth(user,auth);
      if(next&&next!==auth)({response,data}=await send(next));
    }
    if(!response.ok||!data.ok)throw new Error(data.error==="授權驗證失敗"?"授權驗證失敗，請回玩家排行重新登入或再按更新封存清單":data.error||"封存服務回應失敗");
    return data;
  }
  const accountId=()=>String(pairingSession?.user?.id||"");
  const numericRound=value=>/^\d+$/.test(String(value||""))?Number(value):null;
  async function archiveGet(tid,round=null,{force=false}={}){
    const user=accountId();
    const key=user+":"+tid+":"+(round??"final");
    const cached=archiveCache.get(key);
    if(!force&&cached&&Date.now()-cached.at<(cached.archive?.event?.status==='completed'?COMPLETED_CACHE_MS:CACHE_MS))return cached.archive;
    const result=await api("get",{tid,round});
    // A response returned after sign-out must not populate another user's cache.
    if(user&&user===accountId()&&token())archiveCache.set(key,{at:Date.now(),archive:result.archive});
    return result.archive;
  }
  function useArchive(data,tid,round){
    view=data;
    selectedRound=String(round||"final");
    renderRows();
    if(data)document.dispatchEvent(new CustomEvent("archive:loaded",{detail:{archive:data,tid}}));
    message(data?.event?.last_error
      ?"部分封存讀取失敗："+String(data.event.last_error)+"；已取得的資料仍保留。"
      :"顯示本站封存資料（不需官方網站仍開放）。",Boolean(data?.event?.last_error));
  }
  const message=(text,error=false)=>{if($("matchArchiveStatus")){$("matchArchiveStatus").textContent=text;$("matchArchiveStatus").dataset.error=error?"1":"0";}};
  const archiveTitle=a=>(a.title||"TCG Meister")+" · TID "+a.tid+
    (a.parent_tid?" (Day 2)":"")+" · "+(a.final_seen_at?"最終排名已封存":a.interim_round?"Round "+a.interim_round+" 暫定排名已封存":a.last_round?"Round "+a.last_round:a.last_error?"抓取異常・持續回查":a.status==="expired"?"已停止回查":"尚未取得官方資料");
  const normalizedId=p=>String(p?.id||"").toLowerCase();
  const realName=p=>view?.context?.real_names?.[normalizedId(p)]||"";
  const deckInfo=p=>view?.context?.decks?.[normalizedId(p)]||{};
  const deckTerm=p=>[deckInfo(p)?.current?.deck,deckInfo(p)?.previous?.deck].filter(Boolean).join(" ");
  function currentMatchRows() {
    if(!view?.selected?.matches)return [];
    const term=$("matchArchiveSearch")?.value.trim().toLowerCase()||"";
    return view.selected.matches.filter(row=>[row.table,
      row.a?.name,row.a?.id,realName(row.a),deckTerm(row.a),
      row.b?.name,row.b?.id,realName(row.b),deckTerm(row.b)]
      .some(t=>String(t||"").toLowerCase().includes(term)));
  }
  function standingRows(source=view?.final) {
    const term=$("matchArchiveSearch")?.value.trim().toLowerCase()||"";
    return (source?.standings||[]).filter(row=>[
      row.rank,row.name,row.id,realName(row),deckTerm(row)
    ].some(t=>String(t||"").toLowerCase().includes(term)));
  }
  const shortDate=iso=>{
    const d=new Date(String(iso||""));
    return Number.isNaN(d.valueOf())?"":d.toLocaleDateString("zh-TW",{timeZone:"Asia/Taipei"});
  };
  const deckHTML=p=>{
    const deck=deckInfo(p);
    if(deck.current?.deck)return `<span class="archive-deck archive-deck-current"><b>本場已記錄牌組</b>${escape(deck.current.deck)}${deck.current.round?`<small>記錄於 Round ${escape(deck.current.round)}</small>`:""}</span>`;
    if(deck.previous?.deck)return `<span class="archive-deck archive-deck-history"><b>其他場歷史參考</b>${escape(deck.previous.deck)}
      <small>${escape(shortDate(deck.previous.date))} · TID ${escape(deck.previous.tid)}（非本場確認）</small></span>`;
    return "";
  };
  function editableDeckHTML(p){
    const id=normalizedId(p),markup=deckHTML(p);
    if(!/^tw\d+$/.test(id)||!pairingAuthorized||pairingAccessRole!=="admin")return markup||"—";
    return '<button class="archive-deck-edit" type="button" data-archive-edit-player="'+escape(id)+'" aria-label="修改本場牌組">'+(markup||'<span class="archive-deck archive-deck-empty">尚未記錄牌組</span>')+'<small class="archive-deck-edit-label"><span aria-hidden="true">✎</span><span class="archive-deck-edit-text">'+(deckInfo(p)?.current?.deck?'修改':'補登')+'</span></small></button>';
  }
  function archiveDeckSearchKey(value){return String(value||"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g,"");}
  function archiveDeckOptions(catalog,query=""){
    const key=archiveDeckSearchKey(query),rows=catalog.filter(name=>!key||archiveDeckSearchKey(name).includes(key));
    return {rows,html:'<option value="">'+(rows.length?'請選擇牌組':'沒有符合的牌組')+'</option>'+rows.map(name=>'<option value="'+escape(name)+'">'+escape(name)+'</option>').join("")};
  }
  function applyArchiveDeckSearch(catalog,search,select,count){
    const previous=select.value,{rows,html}=archiveDeckOptions(catalog,search.value);
    select.innerHTML=html;
    select.value=rows.includes(previous)?previous:"";
    count.textContent=rows.length?'找到 '+rows.length+' / '+catalog.length+' 個牌組':search.value.trim()?'沒有符合的牌組，按「儲存」即可新增名稱。':'清單目前沒有牌組，輸入名稱後即可新增。';
  }
  function archiveDeckNameKey(value){return String(value||"").trim().toLowerCase();}
  function archiveDeckSaveName(catalog,query,selected){
    const name=String(query||"").trim();
    if(selected&&catalog.includes(selected))return selected;
    const exact=catalog.find(item=>archiveDeckNameKey(item)===archiveDeckNameKey(name));
    if(exact)return exact;
    if(!name||Array.from(name).length>40)throw new Error("請輸入 1 至 40 字的牌組名稱。");
    if(archiveDeckOptions(catalog,name).rows.length)throw new Error("請從符合的牌組中選擇名稱，或輸入完整的新名稱。");
    return name;
  }
  async function ensureArchiveDeckCatalog(client,uid,name,valid,onAdded){
    const check=()=>{if(!valid())throw new Error("賽事或登入帳號已變更，請重新編輯。");};
    const load=async()=>{
      const {data,error}=await client.from("pairing_deck_catalog").select("name,sort_order").eq("user_id",uid).order("sort_order",{ascending:true});
      if(error)throw error;check();return data||[];
    };
    const find=rows=>rows.find(row=>archiveDeckNameKey(row.name)===archiveDeckNameKey(name));
    check();let rows=await load(),existing=find(rows);
    if(existing)return existing.name;
    check();
    const {error}=await client.from("pairing_deck_catalog").insert({user_id:uid,name,sort_order:rows.length});
    if(error&&error.code!=="23505")throw error;
    if(!error)onAdded();
    check();rows=await load();existing=find(rows);
    if(!existing)throw new Error("新牌組尚未加入清單，請再試一次。");
    return existing.name;
  }
  let editor=null;
  function closeDeckEditor(){if(editor){editor.close();editor.remove();editor=null;}}
  async function openDeckEditor(id){
    if(pairingAccessRole!=="admin"||!token()||!activeTid||String(view?.event?.tid)!==activeTid||!/^tw\d+$/.test(id)||!pairingClient||!["final","interim"].includes(selectedRound))return;
    const tid=activeTid,uid=accountId(),p=(selectedRound==="final"?view?.final:view?.interim)?.standings?.find(row=>normalizedId(row)===id);
    if(!p)return;
    closeDeckEditor();
    const dialog=document.createElement("dialog");editor=dialog;dialog.className="archive-deck-dialog";
    dialog.innerHTML='<h3>修改本場牌組</h3><p>'+escape(realName(p)||p.name||id)+' · '+escape(id)+'</p><p class="archive-deck-editor-event">'+escape(view.event?.title||tid)+'</p><p data-editor-message role="status">正在讀取牌組清單…</p><div data-editor-controls hidden><label>搜尋或輸入牌組<input type="search" class="search-input" data-editor-search placeholder="搜尋既有牌組，或輸入新名稱" autocomplete="off"></label><small class="archive-deck-search-count" data-editor-count role="status" aria-live="polite"></small><label>牌組名稱<select class="search-input" data-editor-select></select></label><div class="archive-deck-dialog-actions"><button class="secondary-btn" type="button" data-editor-clear>清除本場牌組</button><button class="primary-btn" type="button" data-editor-save>儲存</button></div></div><button class="secondary-btn" type="button" data-editor-close>取消</button>';
    document.body.append(dialog);dialog.showModal();
    const msg=dialog.querySelector("[data-editor-message]"),select=dialog.querySelector("[data-editor-select]"),controls=dialog.querySelector("[data-editor-controls]"),search=dialog.querySelector("[data-editor-search]"),count=dialog.querySelector("[data-editor-count]"),save=dialog.querySelector("[data-editor-save]"),clear=dialog.querySelector("[data-editor-clear]"),cancel=dialog.querySelector("[data-editor-close]");
    let busy=false,revision="",pairCount=0,hasCurrentDeck=false,catalog=[];
    const valid=()=>pairingAccessRole==="admin"&&editor===dialog&&token()&&accountId()===uid&&activeTid===tid&&["final","interim"].includes(selectedRound);
    cancel.onclick=()=>{if(!busy)closeDeckEditor();};
    dialog.addEventListener("cancel",e=>{e.preventDefault();if(!busy)closeDeckEditor();});
    const rpc=async(action,deck=null)=>{const {data,error}=await pairingClient.rpc("edit_archived_player_deck",{p_tid:tid,p_player_id:id,p_action:action,p_deck:deck,p_revision:revision||null});if(error)throw error;return data;};
    async function submit(action){
      if(!valid()||busy)return;
      let name=null,added=false;
      if(action==="save"){
        try{name=archiveDeckSaveName(catalog,search.value,select.value);}
        catch(e){msg.textContent=e.message;return;}
      }
      if(action==="clear"&&!confirm("確定清除這位玩家在本場的牌組？"+(pairCount?"另有 "+pairCount+" 桌相關雙牌組推估紀錄也會清除；其他玩家已確認的牌組不變。":"")+"（歷史異動仍保留）"))return;
      busy=true;save.disabled=clear.disabled=cancel.disabled=select.disabled=search.disabled=true;msg.textContent="正在儲存…";
      try{
        if(action==="save"){
          name=await ensureArchiveDeckCatalog(pairingClient,uid,name,valid,()=>{added=true;});
          if(!catalog.includes(name))catalog.push(name);
          if(!valid())return;
        }
        await rpc(action,name);
        archiveCache.clear();
        if(!valid())return;
        closeDeckEditor();
        document.dispatchEvent(new CustomEvent("archive:deck-updated",{detail:{tid,player_id:id}}));
        await choose(tid,true);
        if(accountId()===uid&&activeTid===tid)message(action==="clear"?"已清除本場牌組。":"已儲存本場牌組，統計與共用紀錄已更新。");
      }catch(e){if(valid())msg.textContent=(added?"新名稱已加入牌組清單，但本場紀錄未確認儲存：":"操作失敗：")+String(e.message||e);}
      finally{if(added)document.dispatchEvent(new CustomEvent("deck-catalog-updated"));busy=false;save.disabled=cancel.disabled=select.disabled=search.disabled=false;clear.disabled=!hasCurrentDeck&&!pairCount;}
    }
    try{
      const data=await rpc("read");if(!valid())return;
      revision=data.revision;pairCount=Number(data.pair_count||0);
      catalog=[...new Set(data.catalog||[])];
      hasCurrentDeck=Boolean(data.deck);
      applyArchiveDeckSearch(catalog,search,select,count);
      if(catalog.includes(data.deck))select.value=data.deck;
      const filter=()=>{if(valid()&&!busy)applyArchiveDeckSearch(catalog,search,select,count);};
      search.addEventListener("input",filter);
      search.addEventListener("compositionend",filter);
      msg.textContent=data.conflict?"目前有牌組衝突："+(data.alternatives||[]).join("／")+"，儲存將採用你選擇的牌組。":data.deck?"目前牌組："+data.deck:"尚未確認本場牌組。";
      controls.hidden=false;clear.disabled=!data.deck&&!pairCount;save.onclick=()=>submit("save");clear.onclick=()=>submit("clear");
    }catch(e){if(valid())msg.textContent="讀取失敗："+String(e.message||e);}
  }
  const playerHTML=(p,includeDeck=true)=>{
    if(!p)return "<span>輪空／未公布</span>";
    const id=normalizedId(p),real=realName(p),official=String(p.name||"");
    const primary=real||official||id;
    const deckMarkup=includeDeck?deckHTML(p):"";
    return `<div class="archive-player${deckMarkup?" has-deck":""}"><div class="archive-player-identity"><strong>${escape(primary)}</strong>
      ${primary!==id?`<small>${escape(id)}</small>`:""}
      ${real&&official&&real!==official?`<small>官方名稱：${escape(official)}</small>`:""}
      </div>${deckMarkup}</div>`;
  };
  const score=p=>{
    const r=p?.record;
    if(!r)return selectedRound==="1"?"首輪（無前輪積分）":"—";
    if(r.points!==null&&r.points!==undefined&&Number.isFinite(Number(r.points)))
      return `${escape(r.points)} pt`;
    if([r.wins,r.losses,r.ties].every(v=>Number.isFinite(Number(v))))
      return `${escape(r.wins)}/${escape(r.losses)}/${escape(r.ties)}`;
    return "—";
  };
  const observationHTML=row=>{
    const item=view?.context?.observations?.[`${selectedRound}:${row.table}`];
    if(!item?.deck_a&&!item?.deck_b)return "";
    return `<div class="archive-pair-observation">該桌曾記錄：${escape([item.deck_a,item.deck_b].filter(Boolean).join(" ／ "))}<small>只知道這桌的牌組，尚未確認各牌組分別屬於哪位玩家</small></div>`;
  };
  function renderRows() {
    const root=$("matchArchiveRows");
    if(!root||!view)return;
    const term=$("matchArchiveSearch")?.value.trim()||"";
    if(selectedRound==="final"||selectedRound==="interim") {
      const provisional=selectedRound==="interim";
      const source=provisional?view.interim:view.final;
      if(!source){root.innerHTML=`<p class="archive-empty">${provisional?"尚未封存暫定排名":"尚未封存正式最終排名"}。</p>`;return;}
      const rows=standingRows(source);
      const fromLastRound=source?.source_status==="completed_last_round";
      const title=provisional?`Round ${source.round_no} 暫定排名（非最終成績）`:
        fromLastRound?`第 ${view.event.expected_rounds||"最後"} 輪結束排名（本場最終）`:"官方最終排名";
      const reference=view.final_score_references;
      const roundBefore=reference?.before_round;
      const fallbackCount=!provisional?rows.filter(p=>p.points==null&&
        reference?.points?.[normalizedId(p)]!=null).length:0;
      root.innerHTML=`<p class="archive-subtitle">${escape(title)} · ${rows.length} 位${term?"（篩選結果）":""} · ${escape(source.captured_at||"")}</p>
        ${fallbackCount?`<p class="archive-empty">最終排名的 TtlScore 尚未全部取得；標示 R${escape(roundBefore)} 前的數字是最後一輪開始前的積分，<strong>不是最終分數</strong>。</p>`:""}
        <div class="archive-scroll archive-standings-scroll"><table class="archive-standings-table official-deck-five" style="width:100%;min-width:0;table-layout:fixed"><colgroup><col style="width:9%"><col style="width:27%"><col style="width:32%"><col style="width:19%"><col style="width:13%"></colgroup><thead><tr><th>名次</th><th>選手</th><th>牌組</th><th>官方牌組</th><th>TtlScore</th></tr></thead><tbody>
        ${rows.map(p=>`<tr><td>${escape(p.rank)}</td><td>${playerHTML(p,false)}</td><td>${editableDeckHTML(p)}</td><td class="official-deck-cell" data-official-player="${escape(normalizedId(p))}">—</td>
          <td>${p.points!=null?escape(p.points):!provisional&&reference?.points?.[normalizedId(p)]!=null
            ?`${escape(reference.points[normalizedId(p)])} <small>R${escape(roundBefore)} 前</small>`:"—"}</td></tr>`).join("")}
        </tbody></table></div>
        ${provisional?'<p class="archive-empty">這是官方各輪結束後的暫定排名，尚未確認已打完全部輪次。</p>':
      fromLastRound?'<p class="archive-empty">這場賽事的總輪數已確認完成。來源頁雖標示 interim result，本站依最後輪結果保存本場最終名次。</p>':""}`;
      void window.PTCGOfficialDecks?.renderArchive(root,String(view.event?.tid||activeTid));
      return;
    }
    if(!view.selected){root.innerHTML='<p class="archive-empty">該輪尚無封存資料。</p>';return;}
    const rows=currentMatchRows();
    root.innerHTML=`<p class="archive-subtitle">Round ${escape(selectedRound)} · ${rows.length} 桌${term?"（篩選結果）":""} · ${escape(view.selected.captured_at||"")}</p>
      <div class="archive-scroll archive-matches-scroll"><table style="width:100%;min-width:0;table-layout:fixed"><colgroup><col style="width:clamp(52px,15vw,70px)"><col><col><col style="width:clamp(58px,16vw,150px)"></colgroup><thead><tr><th style="white-space:nowrap!important;overflow-wrap:normal!important;text-align:center">桌號</th><th>選手 A／歷史牌組</th><th>選手 B／歷史牌組</th><th><span class="archive-score-desktop">對戰前積分（TtlScore）</span><span class="archive-score-mobile">對戰前<br>TtlScore</span></th></tr></thead><tbody>
      ${rows.map(r=>`<tr><td style="white-space:nowrap!important;overflow-wrap:normal!important;word-break:normal!important;padding-inline:2px;text-align:center"><span class="archive-table-number" style="display:inline-block;white-space:nowrap!important;overflow-wrap:normal!important;word-break:normal!important">${escape(r.table)}</span></td><td>${playerHTML(r.a)}</td><td>${playerHTML(r.b)}</td>
        <td><small>A：${score(r.a)}</small><small>B：${score(r.b)}</small>${observationHTML(r)}</td></tr>`).join("")}
      </tbody></table></div>`;
  }
  async function loadSelected() {
    const tid=activeTid,value=$("matchArchiveRound")?.value||"final";
    if(!tid)return;
    const request=++archiveGeneration;
    selectedRound=value;
    lastRoundByTid.set(tid,value);
    try {
      message("正在讀取已保存的比賽資料…");
      const data=await archiveGet(tid,numericRound(value));
      if(request!==archiveGeneration||tid!==activeTid||!token())return;
      if(!data)throw new Error("找不到這場賽事的封存");
      useArchive(data,tid,value);
    }catch(e){if(request===archiveGeneration)message(String(e.message||e),true);}
  }
  async function choose(tid="",force=false) {
    const previous=activeTid;
    if(previous&&$("matchArchiveSearch"))lastSearchByTid.set(previous,$("matchArchiveSearch").value);
    activeTid=tid||$("matchArchiveEvent")?.value||"";
    if(previous!==activeTid){if($("matchArchiveSearch"))$("matchArchiveSearch").value=lastSearchByTid.get(activeTid)||"";
      view=null; if($("matchArchiveRows"))$("matchArchiveRows").textContent="正在讀取封存資料…";if($("matchArchiveRound"))$("matchArchiveRound").innerHTML="";document.dispatchEvent(new CustomEvent("workspace:archive-empty"));}
    if(activeTid)lastTidByGroup.set(archiveGroup,activeTid);
    const chosen=activeTid,request=++archiveGeneration;
    if(!chosen){
      view=null;
      $("matchArchiveRows").innerHTML='<p class="archive-empty">目前尚無已追蹤並封存的賽事。</p>';
      return;
    }
    const item=archives.find(x=>String(x.tid)===chosen);
    const preferred=lastRoundByTid.get(chosen);
    // Finished events normally display the final ranking. Otherwise fetch the
    // latest available round in the same request (no second archive GET).
    const firstRound=preferred||((item?.final_seen_at)?"final":String(item?.last_round||"final"));
    const requestedRound=numericRound(firstRound);
    try {
      message("正在讀取已保存的比賽資料…");
      const data=await archiveGet(chosen,requestedRound,{force});
      if(request!==archiveGeneration||chosen!==activeTid||!token())return;
      if(!data)throw new Error("目前查不到封存紀錄");
      const expected=$("matchArchiveExpectedRounds"),button=$("matchArchiveSetRounds");
      if(expected) {
        expected.value=data.event.expected_rounds==null?"":String(data.event.expected_rounds);
        expected.disabled=Boolean(data.event.final_seen_at)||data.event.status==="completed";
      }
      if(button)button.disabled=Boolean(expected?.disabled);
      const options=(data.rounds||[]).map(r=>`<option value="${escape(r.round_no)}">Round ${escape(r.round_no)}（${escape(r.table_count)} 桌）</option>`);
      if(data.interim)options.push(`<option value="interim">Round ${escape(data.interim.round_no)} 暫定排名</option>`);
      if(data.final)options.push('<option value="final">最終排名</option>');
      const select=$("matchArchiveRound");
      select.innerHTML=options.join("");
      let wanted=firstRound;
      const validValues=(data.rounds||[]).map(r=>String(r.round_no));
      if(data.interim)validValues.push("interim");
      if(data.final)validValues.push("final");
      if(!validValues.includes(wanted))
        wanted=data.final?"final":data.interim?"interim":String(data.rounds?.at(-1)?.round_no||"");
      select.value=wanted;
      lastRoundByTid.set(chosen,wanted);
      if(!wanted){
        view=data;
        const error=data.event.last_error;
        const expired=data.event.status==="expired";
        $("matchArchiveRows").textContent=expired?"已停止回查，尚未取得官方對戰資料。":"已建立封存，尚未取得官方對戰資料，系統將持續回查。";
        message(error?"官方資料抓取異常："+String(error):expired?"已停止自動回查。":"尚未取得有效的封存資料。",Boolean(error));
        return;
      }
      // A missing/changed preferred round should never display the wrong rows.
      if(numericRound(wanted)!==requestedRound){
        await loadSelected();
        return;
      }
      useArchive(data,chosen,wanted);
    }catch(e){if(request===archiveGeneration)message("讀取封存資料失敗："+String(e.message||e),true);}
  }
  function applyArchiveGroup(group=archiveGroup,force=false){
    const select=$("matchArchiveEvent");if(!select)return;
    if(loadedForUser!==accountId()||!loadedForUser){archiveGroup=group;return;}
    if(activeTid)lastTidByGroup.set(archiveGroup,activeTid);
    archiveGroup=group;
    const filtered=archives.filter(a=>group==="All"||window.PTCGWorkspace?.divisionOf(a.title)===group);
    const previous=lastTidByGroup.get(group);
    const wanted=filtered.find(a=>String(a.tid)===String(previous))||filtered.find(a=>String(a.tid)===activeTid)||filtered[0];
    select.innerHTML=filtered.map(a=>`<option value="${escape(a.tid)}">${escape(archiveTitle(a))}</option>`).join("");
    select.value=wanted?String(wanted.tid):"";
    $("matchArchiveLinkDay1").innerHTML='<option value="">Day 1（不設定）</option>'+archives.filter(a=>String(a.tid)!==select.value).map(a=>`<option value="${escape(a.tid)}">${escape(a.tid)} · ${escape(a.title||"賽事")}</option>`).join("");
    document.dispatchEvent(new CustomEvent("workspace:archive-list",{detail:{archives:archives.map(a=>({tid:String(a.tid),title:a.title||""}))}}));
    return choose(select.value,force);
  }
  async function refresh(force=false) {
    if(!token())return;
    if(refreshPromise)return refreshPromise;
    refreshPromise=(async()=>{
      try {
        const user=accountId();
        message("正在讀取封存清單…");
        if(loadedForUser!==user&&$("matchArchiveRows"))$("matchArchiveRows").textContent="正在讀取已封存的賽事…";
        const data=await api("list");
        if(!token()||accountId()!==user)return;
        archives=data.archives||[];
        loadedForUser=user;
        manualArchiveController?.render(archives);
        if(force)archiveCache.clear();
        await applyArchiveGroup(archiveGroup,force);
      }catch(e){if(!token())return;message("讀取封存清單失敗："+String(e.message||e),true);if(!loadedForUser&&$("matchArchiveRows"))$("matchArchiveRows").textContent="封存清單尚未成功載入，並非沒有封存資料。請按更新封存清單重試。";}
    })();
    try{return await refreshPromise;}finally{refreshPromise=null;}
  }
  async function registerFromTracking(ev) {
    const source=ev.detail?.parsed?.url||ev.detail?.watch?.source_url;
    if(!source)return;
    try {
      await api("register-tracked",{url:source});
      message("已啟動整場賽事封存；每 5 分鐘檢查新配對與最終排名。");
      if($("matchArchive"))await refresh();
    }catch(e){message("追蹤通知已啟動，但封存登記失敗："+String(e.message||e),true);}
  }
  async function configureRounds() {
    if(pairingAccessRole!=="admin")return;
    const input=$("matchArchiveExpectedRounds");
    const number=Number(input?.value);
    if(!activeTid||!Number.isInteger(number)||number<1||number>40) {
      message("請先選擇賽事並輸入現場確認的總輪數（1～40）。",true);return;
    }
    try {
      await api("configure-rounds",{tid:activeTid,expected_rounds:number});
      message("已確認本場總共 "+number+" 輪；官方最後一輪的 End of Round 排名將自動判定為本場最終成績。");
      await refresh(true);
    }catch(e){message(String(e.message||e),true);}
  }
  async function linkDay1() {
    if(pairingAccessRole!=="admin")return;
    const parent=$("matchArchiveLinkDay1").value;
    if(!activeTid||!parent)return;
    try {await api("link",{tid:activeTid,day1_tid:parent});message("已將目前 TID 設為 Day 2，並與 Day 1 封存關聯。");await refresh();}
    catch(e){message(String(e.message||e),true);}
  }
  function manualArchives(){return loadedForUser===accountId()&&token()?archives:[];}
  async function inspectManualArchive(tid){
    if(!pairingAuthorized||pairingAccessRole!=="admin")throw Error("僅管理者可管理賽事封存");
    if(window.PTCGTop8HasUnsaved?.())throw Error("請先儲存 TOP8 戰況，再切換賽事。");
    const item=manualArchives().find(a=>String(a.tid)===String(tid));
    if(!item)throw Error("封存清單尚未更新，請先更新清單。");
    const select=$("matchArchiveEvent");
    if(!select)throw Error("封存賽事選單未載入");
    if(!Array.from(select.options).some(o=>o.value===String(tid))){
      document.querySelector('[data-workspace-group="All"]')?.click();
    }
    if(!Array.from(select.options).some(o=>o.value===String(tid)))throw Error("請切換至「全部」組別後選擇賽事。");
    closeDeckEditor();
    select.value=String(tid);
    await choose(String(tid));
  }
  function init() {
    document.addEventListener("pairing:tracking-started",registerFromTracking);
    // A private knockout save must invalidate its cached podium immediately.
    document.addEventListener("archive:invalidate",event=>{
      const tid=String(event.detail?.tid||"");
      if(!tid)return;
      const prefix=accountId()+":"+tid+":";
      for(const key of archiveCache.keys())if(key.startsWith(prefix))archiveCache.delete(key);
    });
    if(!$("matchArchive"))return;
    manualArchiveController=window.PTCGManualArchive?.mount({doc:document,request:api,currentUser:accountId,
      isAdmin:()=>pairingAuthorized&&pairingAccessRole==="admin",getArchives:manualArchives,
      hasUnsaved:()=>Boolean(window.PTCGTop8HasUnsaved?.()),inspect:inspectManualArchive,
      reload:async()=>{if(refreshPromise)await refreshPromise;if(window.PTCGTop8HasUnsaved?.())return null;await refresh(true);return manualArchives();}})||null;
    manualArchiveController?.render(manualArchives());
    $("matchArchiveEvent")?.addEventListener("change",e=>{if(window.PTCGTop8HasUnsaved?.()){e.target.value=activeTid;message("請先儲存 TOP8 戰況再切換賽事。",true);return;}closeDeckEditor();void choose(e.target.value);});
    document.addEventListener("workspace:group",e=>{if(window.PTCGTop8HasUnsaved?.())return;closeDeckEditor();const group=e.detail?.group||"All";if(loadedForUser!==accountId()||!loadedForUser){archiveGroup=group;void refresh();return;}void applyArchiveGroup(group);});
    $("matchArchiveRound")?.addEventListener("change",()=>{closeDeckEditor();void loadSelected();});
    $("matchArchiveSearch")?.addEventListener("input",renderRows);
    $("matchArchiveRows")?.addEventListener("click",event=>{const button=event.target.closest?.("[data-archive-edit-player]");if(button)void openDeckEditor(button.dataset.archiveEditPlayer);});
    $("matchArchiveRefresh")?.addEventListener("click",()=>{void refresh(true);});
    $("matchArchiveLinkButton")?.addEventListener("click",()=>{void linkDay1();});
    $("matchArchiveSetRounds")?.addEventListener("click",()=>{void configureRounds();});
    $("matchArchive")?.addEventListener("toggle",e=>{
      if(e.target.open&&(!archives.length||loadedForUser!==accountId()))void refresh();
    });
    document.addEventListener("pairing:auth-ready",ev=>{
      if(!ev.detail?.allowed){
        closeDeckEditor();++archiveGeneration;archiveCache.clear();lastRoundByTid.clear();
        archives=[];view=null;activeTid="";loadedForUser="";lastTidByGroup.clear();lastSearchByTid.clear();archiveGroup="All";
        manualArchiveController?.render([]);
        if($("matchArchiveRows"))$("matchArchiveRows").textContent="目前尚未載入封存賽事。";if($("matchArchiveEvent"))$("matchArchiveEvent").innerHTML="";
        return;
      }
      if(pairingAccessRole!=="admin")closeDeckEditor();
      manualArchiveController?.render(manualArchives());
      if(view)renderRows();
      if($("matchArchive")?.open&&(!archives.length||loadedForUser!==accountId()))void refresh();
    });
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true}); else init();
})();
