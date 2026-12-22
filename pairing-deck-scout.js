(() => {
  'use strict';

  if (window.__pairingDeckScoutLoaded) return;
  window.__pairingDeckScoutLoaded = true;

  const TABLE_FUNCTION_URL = 'https://ceobnyikrudlxasyjukg.supabase.co/functions/v1/ptcg-pairing-table';
  let deckCatalog = [];
  let currentContext = null;
  let initializedForUser = '';
  let queryMode = 'table';
  let queryBusy = false;
  let scoutRevision = 0;
  let nameCandidates = null;
  let realtimeChannel=null,realtimeTimer=null,realtimeUser='',saving=0;
  let lastMainDetail=null;

  const $ = id => document.getElementById(id);

  function esc(value = '') {
    return String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function currentUserId() {
    return pairingSession?.user?.id || '';
  }

  function setStatus(text = '', type = '') {
    const el = $('pairingScoutMessage');
    if (!el) return;
    el.textContent = text;
    el.className = `pairing-scout-message${type ? ` ${type}` : ''}`;
  }

  function setBusy(busy) {
    queryBusy = busy;
    const table = queryMode === 'table' ? Number($('pairingScoutTable')?.value) : currentContext?.table;
    const canNavigate = Number.isSafeInteger(table) && table > 0;
    ['pairingScoutLoad','pairingScoutTable'].map($).filter(Boolean)
      .forEach(el => { el.disabled = busy; });
    ['pairingScoutPrev','pairingScoutNext'].map($).filter(Boolean)
      .forEach(el => { el.disabled = busy || !canNavigate; });
    document.querySelectorAll('[data-pairing-scout-mode]').forEach(button => { button.disabled = busy; });
  }

  function scoutSourceKey() {
    try {
      const parsed = normalizeRoundUrl(sourceInput()?.value, Number(roundInput()?.value || 1));
      return `${parsed.tid}:${parsed.round}`;
    } catch {
      return '';
    }
  }

  function isCurrentScout(data) {
    if (!data || currentContext?.data !== data) return false;
    const tid = String(data.tid || '');
    const round = Number(data.round);
    return Boolean(tid && Number.isInteger(round) &&
      String(currentContext.parsed?.tid) === tid &&
      Number(currentContext.parsed?.round) === round &&
      scoutSourceKey() === `${tid}:${round}`);
  }

  function invalidateScoutContext() {
    scoutRevision++;
    statsGeneration++;
    const stats=$('pairingScoutStats');if(stats)stats.innerHTML='<div class="pairing-scout-stats-empty">查詢後會顯示這場比賽的牌組分布。</div>';
    if (!currentContext && !queryBusy && !nameCandidates) return;
    currentContext = null;
    nameCandidates = null;
    const box = $('pairingScoutResult');
    if (box) {
      box.className = 'pairing-scout-result is-idle';
      box.innerHTML = '<strong>活動或輪次已變更</strong><span>舊配對已清除，請重新查詢這一輪，避免把牌組記到上一輪。</span>';
    }
    setStatus('已切換賽事或 Round，請重新查詢後再記錄牌組。');
    setBusy(queryBusy);
  }

  function samePairIds(record, ids) {
    const stored = [record?.player_a_id, record?.player_b_id].map(normalizePlayerId).filter(Boolean).sort();
    const current = (ids || []).map(normalizePlayerId).filter(Boolean).sort();
    return stored.length === 2 && current.length === 2 && stored.every((id, i) => id === current[i]);
  }

  function pairDeckConsistent(record, confirmed) {
    const decks = [String(record.deck_a || ''), String(record.deck_b || '')];
    const knownA = confirmed.get(normalizePlayerId(record.player_a_id)) || '';
    const knownB = confirmed.get(normalizePlayerId(record.player_b_id)) || '';
    if ((knownA && !decks.includes(knownA)) || (knownB && !decks.includes(knownB))) return false;
    if (knownA && knownB) return [knownA, knownB].sort().join('||') === decks.sort().join('||');
    return true;
  }

  function normalizeQueryPlayerId(value) {
    let id = String(value || '').trim().toLowerCase().replace(/\s+/g, '');
    if (/^\d{6,}$/.test(id)) id = `tw${id}`;
    return id;
  }

  function setQueryMode(mode, value = '') {
    scoutRevision++;
    queryMode = ['player','name'].includes(mode) ? mode : 'table';
    currentContext = null;
    nameCandidates = null;
    document.querySelectorAll('[data-pairing-scout-mode]').forEach(button => {
      const active = button.dataset.pairingScoutMode === queryMode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    const input = $('pairingScoutTable');
    if (input) {
      input.value = value;
      input.inputMode = queryMode === 'table' ? 'numeric' : 'text';
      input.placeholder = queryMode === 'table' ? '例如 1' : queryMode === 'name' ? '輸入完整或部分玩家姓名' : '例如 tw39371632';
      input.setAttribute('aria-label', queryMode === 'table' ? '桌號' : queryMode === 'name' ? '姓名' : 'PTCG ID');
    }
    if ($('pairingScoutValueLabel')) $('pairingScoutValueLabel').textContent = queryMode === 'table' ? '桌號' : queryMode === 'name' ? '姓名' : 'PTCG ID';
    const box = $('pairingScoutResult');
    if (box) {
      box.className = 'pairing-scout-result is-idle';
      box.innerHTML = `<strong>${queryMode === 'table' ? '輸入桌號查詢這桌的玩家與對手' : queryMode === 'name' ? '輸入姓名查詢玩家的桌號與對手' : '輸入 PTCG ID 查詢玩家的桌號與對手'}</strong><span>查詢後可直接記錄牌組；上方追蹤玩家與監控設定不會變更。</span>`;
    }
    setStatus('');
    setBusy(false);
  }

  async function loadCatalog() {
    if (!pairingClient || !pairingSession || !pairingAuthorized) return;
    const { data, error } = await pairingClient
      .from('pairing_deck_catalog')
      .select('id,name,sort_order')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (error) throw error;
    deckCatalog = data || [];

  }

  function scoutDeckName(value) {
    const name=String(value||'').trim();
    if(!name||Array.from(name).length>40)throw new Error('請輸入 1 至 40 字的牌組名稱。');
    return name;
  }
  function catalogMatch(name){return deckCatalog.find(item=>String(item.name).trim().toLowerCase()===name.toLowerCase());}
  async function ensureScoutCatalog(value,valid){
    if((typeof window!=='undefined'&&window.PTCGWorkspace?.isSimulation?.()))throw Error('模擬模式不儲存正式紀錄');
    const name=scoutDeckName(value);
    if(!valid())throw new Error('活動、輪次或登入帳號已變更，請重新查詢。');
    let item=catalogMatch(name);
    if(item)return item.name;
    // Refresh once for concurrent additions; the database has a normalized unique index.
    await loadCatalog();
    if(!valid())throw new Error('活動、輪次或登入帳號已變更，請重新查詢。');
    item=catalogMatch(name);if(item)return item.name;
    const {error}=await pairingClient.from('pairing_deck_catalog').insert({user_id:currentUserId(),name,sort_order:deckCatalog.length});
    if(error&&error.code!=='23505')throw error;
    await loadCatalog();
    if(!valid())throw new Error('活動、輪次或登入帳號已變更，請重新查詢。');
    item=catalogMatch(name);
    if(!item)throw new Error('新牌組尚未加入清單，請再試一次。');
    return item.name;
  }
  function scoutSearchKey(value){return String(value||'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,'');}
  function filteredScoutDecks(query=''){
    const key=scoutSearchKey(query);
    return deckCatalog.filter(item=>!key||scoutSearchKey(item.name).includes(key));
  }
  let scoutFieldSeq=0;
  function scoutDeckField(selected,attrs,label){
    const id='scoutDeckChoices'+(++scoutFieldSeq);
    return '<div class="pairing-scout-deck-field"><input type="text" maxlength="40" autocomplete="off" class="pairing-scout-deck-input search-input" '+attrs+' value="'+esc(selected)+'" data-saved-deck="'+esc(selected)+'" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="'+id+'" aria-label="'+esc(label)+'" placeholder="搜尋或輸入牌組名稱"><button type="button" class="pairing-scout-deck-toggle" aria-label="展開或收合牌組清單" aria-expanded="false" aria-controls="'+id+'">▾</button><div class="pairing-scout-deck-popup" hidden><div class="pairing-scout-deck-hint" role="status" aria-live="polite"></div><div id="'+id+'" class="pairing-scout-deck-options" role="listbox" aria-label="符合的牌組"></div></div></div>';
  }
  function closeScoutField(field){
    const popup=field.querySelector('.pairing-scout-deck-popup');
    if(!popup)return;
    popup.hidden=true;
    const input=field.querySelector('input'),toggle=field.querySelector('.pairing-scout-deck-toggle');
    input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');
    toggle.setAttribute('aria-expanded','false');
  }
  function closeScoutChoices(root=document,except=null){
    root.querySelectorAll('.pairing-scout-deck-field').forEach(field=>{if(field!==except)closeScoutField(field);});
  }
  function pendingScoutDeck(){
    return Array.from(document.querySelectorAll('#pairingScoutResult .pairing-scout-deck-input')).some(input=>input.value.trim()!==input.dataset.savedDeck);
  }
  function allowScoutNavigation(){
    if(saving){setStatus('正在儲存牌組，請稍後再切換。');return false;}
    return !pendingScoutDeck()||confirm('尚有未儲存的牌組名稱，確定離開這桌？');
  }
  function bindScoutField(input,onSave){
    if(!input)return;
    const field=input.parentElement,popup=field.querySelector('.pairing-scout-deck-popup'),
      list=field.querySelector('.pairing-scout-deck-options'),hint=field.querySelector('.pairing-scout-deck-hint'),
      toggle=field.querySelector('.pairing-scout-deck-toggle');
    let rows=[],active=-1,composing=false;
    const close=()=>{active=-1;closeScoutField(field);};
    const mark=(index,scroll=false)=>{
      active=index;
      const options=Array.from(list.querySelectorAll('[role="option"]'));
      options.forEach((option,i)=>option.setAttribute('aria-selected',String(i===active)));
      if(active>=0&&options[active]){
        input.setAttribute('aria-activedescendant',options[active].id);
        if(scroll)options[active].scrollIntoView?.({block:'nearest'});
      }else input.removeAttribute('aria-activedescendant');
    };
    const open=(all=false)=>{
      if(input.disabled||saving)return;
      closeScoutChoices(document,field);
      rows=filteredScoutDecks(all?'':input.value);
      list.innerHTML=rows.map((item,i)=>'<button type="button" tabindex="-1" role="option" aria-selected="false" id="'+esc(list.id)+'-'+i+'" data-scout-choice="'+i+'">'+esc(item.name)+'</button>').join('');
      hint.textContent=rows.length?(all||!scoutSearchKey(input.value)?'共 '+rows.length+' 個牌組':'找到 '+rows.length+' 個牌組'):'沒有符合的牌組，按「儲存」即可新增名稱。';
      popup.hidden=false;input.setAttribute('aria-expanded','true');toggle.setAttribute('aria-expanded','true');mark(-1);
    };
    const choose=index=>{
      if(input.disabled||saving||!rows[index])return;
      input.value=rows[index].name;close();
    };
    input.addEventListener('focus',()=>open());
    input.addEventListener('click',()=>{if(popup.hidden)open();});
    input.addEventListener('compositionstart',()=>{composing=true;});
    input.addEventListener('input',event=>{if(!composing&&!event.isComposing)open();});
    input.addEventListener('compositionend',()=>{composing=false;open();});
    toggle.addEventListener('click',()=>{if(popup.hidden)open(true);else close();});
    list.addEventListener('pointerdown',event=>{if(event.pointerType==='mouse'&&event.target.closest?.('[data-scout-choice]'))event.preventDefault();});
    list.addEventListener('click',event=>{
      const option=event.target.closest?.('[data-scout-choice]');
      if(option&&list.contains(option))choose(Number(option.dataset.scoutChoice));
    });
    field.addEventListener('focusout',event=>{if(event.relatedTarget&&!field.contains(event.relatedTarget))close();});
    input.addEventListener('keydown',event=>{
      if(composing||event.isComposing||event.keyCode===229)return;
      if(event.key==='Escape'){if(!popup.hidden){event.preventDefault();close();}return;}
      if(event.key==='Tab'){close();return;}
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){
        event.preventDefault();if(popup.hidden)open();if(!rows.length)return;
        mark(active<0?(event.key==='ArrowDown'?0:rows.length-1):(active+(event.key==='ArrowDown'?1:-1)+rows.length)%rows.length,true);return;
      }
      if(event.key==='Enter'){
        event.preventDefault();
        if(!popup.hidden&&active>=0){choose(active);return;}
        close();void onSave();
      }
    });
  }

  function matchFromRows(data, playerId) {
    for (const row of data?.matched_rows || []) {
      const ids = [...new Set((row?.cells || []).flatMap(cell => String(cell).match(/tw\d+/gi) || []).map(id => id.toLowerCase()))];
      if (ids.length < 2 || !ids.includes(playerId)) continue;
      return { table: String(row.cells?.[0] || ''), player: playerId, opponent: ids.find(id => id !== playerId) };
    }
    return null;
  }

  async function fetchLookup(value, mode) {
    if (!pairingAuthorized || !pairingSession?.access_token) throw new Error('請先登入授權帳號');
    const parsed = normalizeRoundUrl(sourceInput()?.value, Number(roundInput()?.value || 1));
    if (sourceInput()) sourceInput().value = parsed.url;
    if (roundInput()) roundInput().value = String(parsed.round);
    const byPlayer = mode === 'player';
    const response = await fetch(byPlayer ? PAIRING_FUNCTION_URL : TABLE_FUNCTION_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${pairingSession.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(byPlayer ? { url: parsed.url, player: value } : { url: parsed.url, table: String(value) })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.ok) throw new Error(data?.error || (byPlayer ? '玩家配對讀取失敗' : '桌號配對讀取失敗'));
    if (byPlayer && !data.match) data.match = matchFromRows(data, value);
    return { data, parsed };
  }

  async function scoutRows(tid, ids = []) {
    if (!tid || !pairingClient) return [];
    let query = pairingClient
      .from('pairing_shared_scouts')
      .select('player_id,deck_name,observed_round,table_no,updated_at,user_id,conflict,contributor_count,alternatives')
      .eq('tid', String(tid));
    if (ids.length) query = query.in('player_id', ids.map(normalizePlayerId));
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  async function pairObservationRows(tid) {
    if (!tid || !pairingClient) return [];
    const { data, error } = await pairingClient
      .from('pairing_shared_pairs')
      .select('round_no,table_no,player_a_id,player_b_id,deck_a,deck_b,created_at,updated_at,user_id,conflict,contributor_count')
      .eq('tid', String(tid))
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function pairObservation(tid, round, table) {
    if (!tid || !pairingClient) return null;
    const { data, error } = await pairingClient
      .from('pairing_shared_pairs')
      .select('round_no,table_no,player_a_id,player_b_id,deck_a,deck_b,created_at,updated_at,user_id,conflict,contributor_count')
      .eq('tid', String(tid))
      .eq('round_no', Number(round))
      .eq('table_no', String(table))
      .maybeSingle();
    if (error) throw error;
    return data || null;
  }

  async function saveScout(tid, round, table, playerId, deckName) {
    if((typeof window!=='undefined'&&window.PTCGWorkspace?.isSimulation?.()))throw Error('模擬模式不儲存正式紀錄');
    if (!deckName || !playerId) return;
    const { error } = await pairingClient.from('pairing_deck_scouts').upsert({
      user_id: currentUserId(),
      tid: String(tid),
      player_id: normalizePlayerId(playerId),
      deck_name: deckName,
      observed_round: Number(round) || null,
      table_no: String(table || ''),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,tid,player_id' });
    if (error) throw error;
  }

  window.PTCGScoutSaving = () => saving > 0 || pendingScoutDeck();

  async function savePairObservation(tid, round, table, playerA, playerB, deckA, deckB) {
    if((typeof window!=='undefined'&&window.PTCGWorkspace?.isSimulation?.()))throw Error('模擬模式不儲存正式紀錄');
    if (!deckA || !deckB) return;
    const { error } = await pairingClient.from('pairing_deck_pair_observations').upsert({
      user_id: currentUserId(),
      tid: String(tid),
      round_no: Number(round),
      table_no: String(table),
      player_a_id: normalizePlayerId(playerA),
      player_b_id: normalizePlayerId(playerB),
      deck_a: deckA,
      deck_b: deckB,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,tid,round_no,table_no' });
    if (error) throw error;
  }

  async function deletePairObservation(tid, round, table) {
    if((typeof window!=='undefined'&&window.PTCGWorkspace?.isSimulation?.()))throw Error('模擬模式不儲存正式紀錄');
    const { error } = await pairingClient
      .from('pairing_deck_pair_observations')
      .delete()
      .eq('user_id',currentUserId())
      .eq('tid', String(tid))
      .eq('round_no', Number(round))
      .eq('table_no', String(table));
    if (error) throw error;
  }

  function possibleDecksForPlayer(playerId, exactRows, pairRows) {
    const id = normalizePlayerId(playerId);
    const conflict=exactRows.find(row=>normalizePlayerId(row.player_id)===id&&row.conflict);
    if(conflict)return {confirmed:'',possible:conflict.alternatives||[],conflict:true};
    const exact = new Map(exactRows.filter(row=>!row.conflict).map(row => [normalizePlayerId(row.player_id), row.deck_name]));
    if (exact.has(id)) return { confirmed: exact.get(id), possible: [] };

    const possible = new Set();
    for (const row of pairRows) {
      if (row.conflict || !pairDeckConsistent(row, exact)) continue; // Ignore conflicting historical guesses.
      const a = normalizePlayerId(row.player_a_id);
      const b = normalizePlayerId(row.player_b_id);
      if (a !== id && b !== id) continue;
      const other = a === id ? b : a;
      const decks = [row.deck_a, row.deck_b].filter(Boolean);
      const otherDeck = exact.get(other) || '';
      if (row.deck_a === row.deck_b) {
        possible.add(row.deck_a);
      } else if (otherDeck && decks.includes(otherDeck)) {
        decks.filter(deck => deck !== otherDeck).forEach(deck => possible.add(deck));
      } else {
        decks.forEach(deck => possible.add(deck));
      }
    }
    return { confirmed: '', possible: [...possible] };
  }

  async function deckKnowledge(tid, playerId) {
    const [exactRows, pairRows] = await Promise.all([
      scoutRows(tid),
      pairObservationRows(tid)
    ]);
    return possibleDecksForPlayer(playerId, exactRows, pairRows);
  }

  function playerLabel(id, index, names, match) {
    return names[id] || (index === 0 ? match.player_name : match.opponent_name) || id;
  }

  async function renderScoutMatch(data, table, target = '') {
    const box = $('pairingScoutResult');
    if (!box) return;
    if (!data?.available) {
      box.className = 'pairing-scout-result is-waiting';
      box.innerHTML = `<strong>Round ${esc(data?.round || '—')} 尚未公布</strong><span>等配對公布後再開始逐桌紀錄。</span>`;
      return;
    }
    const match = data?.match;
    if (!match) {
      box.className = 'pairing-scout-result is-error';
      box.innerHTML = `<strong>找不到配對</strong><span>Round ${esc(data?.round || '—')} 找不到 ${target ? esc(target) : `第 ${esc(table)} 桌`}。</span>`;
      return;
    }

    const ids = [normalizePlayerId(match.player), normalizePlayerId(match.opponent)].filter(Boolean);
    const [names, saved, allPairs] = await Promise.all([
      lookupRealNames(ids),
      scoutRows(data.tid),
      pairObservationRows(data.tid)
    ]);
    if (!isCurrentScout(data)) return;
    // Focus can change while the three lookups above are in flight.
    if (editingScoutDeck() || pendingScoutDeck() || saving) {
      scheduleSharedSync();
      return;
    }
    const savedAtTable = allPairs.find(row =>
      Number(row.round_no) === Number(data.round) &&
      String(row.table_no) === String(match.table || table)
    ) || null;
    const pairSaved = savedAtTable && samePairIds(savedAtTable, ids) ? savedAtTable : null;
    if (savedAtTable && !pairSaved) {
      box.className = 'pairing-scout-result is-error';
      box.innerHTML = '<strong>這桌先前記錄的玩家 ID 與官方配對不同</strong><span>已暫停這桌的牌組編輯，原紀錄保留。請先人工核對，避免覆寫其他玩家的牌組。</span>';
      setStatus('偵測到不同玩家 ID 的舊紀錄：請先人工複核，未變更任何原有資料。', 'error');
      return;
    }
    const savedMap = Object.fromEntries(saved.map(row => [normalizePlayerId(row.player_id), row.deck_name]));
    const cards = ids.map((id, index) => {
      const display = playerLabel(id, index, names, match);
      const selected = savedMap[id] || '';
      const record=saved.find(r=>normalizePlayerId(r.player_id)===id);
      const conflict=record?.conflict;
      const source=record?`<small>共用紀錄 · ${Number(record.contributor_count||1)} 人登記${record.user_id===currentUserId()?' · 包含自己的紀錄':''}</small>`:'';
      const conflictUI=conflict?`<small style="color:#b45309;font-weight:700">牌組衝突：${(record.alternatives||[]).map(esc).join(' / ')}（暫不計入統計）</small>${typeof pairingAccessRole!=='undefined'&&pairingAccessRole==='admin'?(record.alternatives||[]).map(deck=>`<button type="button" class="secondary-btn" data-resolve-player="${esc(id)}" data-resolve-deck="${esc(deck)}">採用 ${esc(deck)}</button>`).join(''):''}`:'';
      const knowledge = possibleDecksForPlayer(id, saved, allPairs);
      const possible = !selected && knowledge.possible.length
        ? `<em class="pairing-scout-player-possible">可能：${knowledge.possible.map(esc).join(' / ')}</em>`
        : '';
      return `
        <article class="pairing-scout-player">
          <div><span>玩家 ${index + 1}</span><strong>${esc(display)}</strong><small>${esc(id)}</small>${possible}${source}${conflictUI}</div>
          <div class="pairing-scout-deck-entry">${scoutDeckField(selected,'data-scout-player="'+esc(id)+'"','玩家 '+(index+1)+' 牌組')}<button type="button" class="secondary-btn" data-scout-save>儲存</button></div>
        </article>`;
    }).join('');

    box.className = 'pairing-scout-result is-found';
    box.innerHTML = `
      <div class="pairing-scout-result-head"><strong>第 ${esc(match.table || table)} 桌</strong><span>Round ${esc(data.round || '—')} · TID ${esc(data.tid || '—')}</span></div>
      ${pairSaved?.conflict?`<div class="pairing-scout-message error">同桌牌組紀錄有衝突，暫不列入統計。${typeof pairingAccessRole!=='undefined'&&pairingAccessRole==='admin'?'<button type="button" class="secondary-btn" id="pairingResolvePair">選擇採用的登記</button>':''}</div>`:''}
      <label class="pairing-scout-unknown-toggle">
        <input id="pairingScoutUnknownToggle" type="checkbox" ${pairSaved ? 'checked' : ''}>
        <span><strong>不知道哪位是哪副牌</strong><small>只記這桌看到的兩副牌，不必先認出玩家。</small></span>
      </label>
      <div id="pairingScoutExactMode" ${pairSaved ? 'hidden' : ''}>
        <div class="pairing-scout-players">${cards}</div>
      </div>
      <div id="pairingScoutPairMode" class="pairing-scout-pair-mode" ${pairSaved ? '' : 'hidden'}>
        <div class="pairing-scout-pair-people">
          <span>這桌玩家</span>
          <strong>${esc(playerLabel(ids[0], 0, names, match))}</strong>
          <b>／</b>
          <strong>${esc(playerLabel(ids[1], 1, names, match))}</strong>
          <small>不用判斷哪個人是哪副牌</small>
        </div>
        <div class="pairing-scout-pair-decks">
          <div><span>看到的牌組 1</span>${scoutDeckField(pairSaved?.deck_a||'','id="pairingScoutPairDeckA"','看到的牌組 1')}</div>
          <b>VS</b>
          <div><span>看到的牌組 2</span>${scoutDeckField(pairSaved?.deck_b||'','id="pairingScoutPairDeckB"','看到的牌組 2')}</div>
        </div>
        <button type="button" class="secondary-btn pairing-scout-pair-save" id="pairingScoutPairSave">儲存這桌兩副牌</button><small class="pairing-scout-pair-tip">可直接輸入或選擇牌組；新名稱儲存時加入共用清單。之後若確認其中一人的牌組，系統會縮小另一人的可能牌組。</small>
      </div>`;

    const toggle = $('pairingScoutUnknownToggle');
    const exactMode = $('pairingScoutExactMode');
    const pairMode = $('pairingScoutPairMode');
    toggle?.addEventListener('change', () => {
      closeScoutChoices(box);
      if (!isCurrentScout(data)) return setStatus('活動或輪次已變更，請先重新查詢。', 'error');
      if (exactMode) exactMode.hidden = toggle.checked;
      if (pairMode) pairMode.hidden = !toggle.checked;
      // Mode switching must not remove existing pair-deck observations.
      if (!toggle.checked && pairSaved) setStatus('已切換成玩家辨識模式，原雙牌組紀錄仍保留。', 'success');
    });

    box.querySelectorAll('[data-resolve-player]').forEach(button=>button.addEventListener('click',async()=>{
      if((typeof window!=='undefined'&&window.PTCGWorkspace?.isSimulation?.())||!isCurrentScout(data)||pairingAccessRole!=='admin')return;
      const id=button.dataset.resolvePlayer;
      const record=saved.find(r=>normalizePlayerId(r.player_id)===id),chosen=button.dataset.resolveDeck||'';
      if(!record?.alternatives?.includes(chosen))return setStatus('請先選擇現有衝突紀錄中的牌組。','error');
      const {error}=await pairingClient.from('pairing_scout_resolutions').upsert({tid:String(data.tid),player_id:id,deck_name:chosen,resolved_by:currentUserId(),resolved_at:new Date().toISOString()},{onConflict:'tid,player_id'});
      if(error)return setStatus(error.message,'error');
      await syncSharedScouting();
    }));
    $('pairingResolvePair')?.addEventListener('click',async()=>{
      if((typeof window!=='undefined'&&window.PTCGWorkspace?.isSimulation?.())||!isCurrentScout(data)||pairingAccessRole!=='admin')return;
      const {data:records,error}=await pairingClient.from('pairing_deck_pair_observations').select('user_id,player_a_id,player_b_id,deck_a,deck_b').eq('tid',String(data.tid)).eq('round_no',Number(data.round)).eq('table_no',String(match.table||table));
      if(error)return setStatus(error.message,'error');
      const choices=records||[];
      const panel=document.createElement('div');panel.className='pairing-scout-message';
      for(const record of choices){
        const option=document.createElement('button');option.type='button';option.className='secondary-btn';option.textContent=(record.user_id===currentUserId()?'自己':'其他家長')+'：'+record.deck_a+' / '+record.deck_b;
        option.addEventListener('click',async()=>{
          if((typeof window!=='undefined'&&window.PTCGWorkspace?.isSimulation?.()))return;
          const {error}=await pairingClient.from('pairing_pair_resolutions').upsert({tid:String(data.tid),round_no:Number(data.round),table_no:String(match.table||table),chosen_user_id:record.user_id,deck_a:record.deck_a,deck_b:record.deck_b,player_a_id:record.player_a_id,player_b_id:record.player_b_id,resolved_by:currentUserId(),resolved_at:new Date().toISOString()},{onConflict:'tid,round_no,table_no'});
          if(error)return setStatus(error.message,'error');await syncSharedScouting();
        });panel.append(option);
      }
      $('pairingResolvePair')?.replaceWith(panel);
    });
    function validSave(uid){return !(typeof window!=='undefined'&&window.PTCGWorkspace?.isSimulation?.())&&pairingAuthorized&&currentUserId()===uid&&isCurrentScout(data);}
    function lockFields(root,locked){if(locked)closeScoutChoices(root);root.querySelectorAll('input,select,button').forEach(el=>{el.disabled=locked;});}
    box.querySelectorAll('[data-scout-player]').forEach(input=>{
      const entry=input.closest('.pairing-scout-deck-entry');
      const save=async()=>{
        if(saving)return;
        const uid=currentUserId(),valid=()=>validSave(uid);
        if(!valid())return setStatus('活動或 Round 已變更，請重新查詢配對後再存檔。','error');
        lockFields(entry,true);saving++;
        try{
          const deckName=await ensureScoutCatalog(input.value,valid);
          if(!valid())return;
          await saveScout(data.tid,data.round,match.table||table,input.dataset.scoutPlayer,deckName);
          input.value=deckName;input.dataset.savedDeck=deckName;
          if(!valid())return;
          const latest=await scoutRows(data.tid,[input.dataset.scoutPlayer]);
          if(!valid())return;
          setStatus(latest[0]?.conflict?'已保存你的登記；與其他紀錄衝突，等待管理者確認。':'已確認：'+deckName,latest[0]?.conflict?'error':'success');
          await refreshStats(data.tid);
        }catch(error){if(valid())setStatus('儲存失敗：'+(error?.message||error),'error');}
        finally{lockFields(entry,false);saving--;scheduleSharedSync();}
      };
      bindScoutField(input,save);
      entry.querySelector('[data-scout-save]').addEventListener('click',save);
    });
    async function saveUnknownPairIfReady(){
      if(saving)return;
      const uid=currentUserId(),valid=()=>validSave(uid);
      if(!valid())return setStatus('活動或 Round 已變更，請重新查詢配對後再存檔。','error');
      if(!toggle?.checked)return;
      const a=$('pairingScoutPairDeckA'),b=$('pairingScoutPairDeckB');
      if(!a?.value.trim()||!b?.value.trim())return setStatus('請輸入或選擇這桌的兩副牌。');
      lockFields(pairMode,true);saving++;
      try{
        const deckA=await ensureScoutCatalog(a.value,valid),deckB=await ensureScoutCatalog(b.value,valid);
        if(!valid())return;
        await savePairObservation(data.tid,data.round,match.table||table,ids[0],ids[1],deckA,deckB);
        a.value=a.dataset.savedDeck=deckA;b.value=b.dataset.savedDeck=deckB;
        if(!valid())return;
        setStatus('已記錄這桌：'+deckA+' vs '+deckB+'（尚未對應玩家）','success');
        await refreshStats(data.tid);
      }catch(error){if(valid())setStatus('儲存失敗：'+(error?.message||error),'error');}
      finally{lockFields(pairMode,false);saving--;scheduleSharedSync();}
    }
    bindScoutField($('pairingScoutPairDeckA'),saveUnknownPairIfReady);
    bindScoutField($('pairingScoutPairDeckB'),saveUnknownPairIfReady);
    $('pairingScoutPairSave')?.addEventListener('click',saveUnknownPairIfReady);
    if(pairSaved)setStatus('已載入這桌的未辨識紀錄：'+pairSaved.deck_a+' vs '+pairSaved.deck_b,'success');
    if((typeof window!=='undefined'&&window.PTCGWorkspace?.isSimulation?.())){box.querySelectorAll('input,select,button').forEach(el=>{el.disabled=true;});setStatus('模擬模式：牌組紀錄僅供查看。');}
  }

  let scoutRosterCache = null;
  async function getScoutRoster() {
    const parsed = normalizeRoundUrl(sourceInput()?.value, Number(roundInput()?.value || 1));
    const key = currentUserId()+':'+parsed.tid+':'+parsed.round;
    if (scoutRosterCache?.key === key && Date.now()-scoutRosterCache.at < 30000)
      return scoutRosterCache.ids;
    const response = await fetch('https://ceobnyikrudlxasyjukg.supabase.co/functions/v1/ptcg-pairing-archive',{
      method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+pairingSession.access_token,'Content-Type':'application/json'},
      body:JSON.stringify({action:'scout-roster',tid:parsed.tid,round:parsed.round})
    });
    const data = await response.json().catch(()=>({}));
    if (!response.ok || !data.ok) throw new Error(data.error || '本輪參賽名單讀取失敗');
    if (String(data.tid)!==String(parsed.tid) || Number(data.round)!==Number(parsed.round))
      throw new Error('參賽名單與目前賽事或 Round 不一致');
    if (!data.available) throw new Error('本輪配對尚未公布，請稍後再查詢姓名');
    if (key!==currentUserId()+':'+scoutSourceKey()) throw new Error('活動或輪次已變更，請重新查詢');
    const ids=[...new Set((data.player_ids||[]).map(normalizeQueryPlayerId).filter(id=>/^tw\d+$/.test(id)))];
    if (!ids.length) throw new Error('本輪參賽名單尚未完整');
    scoutRosterCache={key,at:Date.now(),ids};
    return ids;
  }
  async function searchScoutNames(raw) {
    if (!pairingAuthorized || !pairingSession?.user?.id || !pairingClient)
      throw new Error('請先登入授權帳號');
    const term = String(raw || '').trim();
    if (!term || Array.from(term).length > 40 || /[%_*\\]/.test(term))
      throw new Error('請輸入有效的玩家姓名');
    const ids = await getScoutRoster(), allowed = new Set(ids);
    const chunks=[];
    for(let i=0;i<ids.length;i+=100) chunks.push(ids.slice(i,i+100));
    const results=[];
    // Only request identities belonging to the selected round; no global search.
    for(let i=0;i<chunks.length;i+=4){
      const batch=await Promise.all(chunks.slice(i,i+4).map(chunk=>pairingClient.from('player_identities')
        .select('player_id,real_name').in('player_id',chunk).ilike('real_name','%'+term+'%')
        .order('real_name').order('player_id')));
      for(const result of batch){
        if(result.error)throw result.error;
        results.push(...(result.data||[]));
      }
    }
    const rows=new Map();
    for(const row of results){
      const id=normalizeQueryPlayerId(row.player_id);
      if(allowed.has(id)&&row.real_name)rows.set(id,{id,name:String(row.real_name)});
    }
    return [...rows.values()].sort((a,b)=>a.name.localeCompare(b.name,'zh-TW')||a.id.localeCompare(b.id)).slice(0,31);
  }
  function renderNameCandidates(rows, raw) {
    const box = $('pairingScoutResult');
    if (!box) return;
    nameCandidates = {source:scoutSourceKey(), revision:scoutRevision, rows:rows.slice(0,30)};
    box.className = 'pairing-scout-result is-idle';
    if (!rows.length) {
      box.innerHTML = '<strong>查無姓名資料</strong><span>請確認姓名，或使用 PTCG ID 查詢。</span>';
      setStatus('本場、本輪沒有符合的已知姓名。');
      return;
    }
    box.innerHTML = '<strong>本輪找到多位符合的玩家，請選擇</strong><div class="pairing-scout-name-options">'+
      nameCandidates.rows.map((row,index) => '<button type="button" class="secondary-btn" data-scout-name-index="'+index+'"><strong>'+esc(row.name)+'</strong> <small>'+esc(row.id)+'</small></button>').join('')+
      '</div>'+(rows.length>30?'<span>符合結果過多，請輸入更完整的姓名。</span>':'');
    setStatus('請選擇正確的姓名與 PTCG ID。');
  }
  async function loadSelection(value, mode = queryMode, resolvedId = '') {
    if (queryBusy || !allowScoutNavigation()) return;
    const raw = String(value || '').trim();
    const byName = mode === 'name';
    const byPlayer = mode === 'player' || byName;
    let selected = byName ? normalizeQueryPlayerId(resolvedId) : byPlayer ? normalizeQueryPlayerId(raw) : Number(raw);
    if (mode === 'player' && !/^tw\d+$/.test(selected)) return setStatus('請輸入有效的 PTCG ID，例如 tw39371632。', 'error');
    if (!byPlayer && (!/^\d+$/.test(raw) || !Number.isSafeInteger(selected) || selected < 1)) return setStatus('桌號請輸入 1 以上的整數。', 'error');
    const requestRevision = ++scoutRevision;
    nameCandidates = null;
    currentContext = null;
    const box = $('pairingScoutResult');
    if (box) {
      box.className = 'pairing-scout-result is-idle';
      box.innerHTML = '<strong>正在查詢…</strong>';
    }
    setBusy(true);
    setStatus('正在讀取配對與牌組紀錄…');
    try {
      if (byName && !selected) {
        const rows = await searchScoutNames(raw);
        if (requestRevision !== scoutRevision) return;
        if (rows.length !== 1) { renderNameCandidates(rows,raw); return; }
        selected = rows[0].id;
      }
      const { data, parsed } = await fetchLookup(selected, byPlayer ? 'player' : 'table');
      if (requestRevision !== scoutRevision) return;
      if (String(data.tid) !== parsed.tid || Number(data.round) !== parsed.round) throw new Error('後端配對的賽事或 Round 與查詢條件不一致，請重新查詢。');
      const matchedTable = Number(data.match?.table);
      currentContext = { data, parsed, table: Number.isSafeInteger(matchedTable) && matchedTable > 0 ? matchedTable : (byPlayer ? null : selected), target: byPlayer ? selected : '' };
      const input = $('pairingScoutTable');
      if (input) input.value = byName ? raw : String(selected);
      await renderScoutMatch(data, currentContext.table, currentContext.target);
      if (requestRevision !== scoutRevision) return;
      await refreshStats(parsed.tid);
      if (requestRevision !== scoutRevision) return;
      if (data.match && !$('pairingScoutUnknownToggle')?.checked) {
        setStatus('查詢完成。認得玩家就輸入或選擇牌組，不認得就勾「不知道哪位是哪副牌」。', 'success');
      } else if (!data.match) {
        setStatus(data.available ? '這一輪已公布，但找不到指定配對。' : '這一輪尚未公布。');
      }
    } catch (error) {
      if (requestRevision !== scoutRevision) return;
      currentContext = null;
      const box = $('pairingScoutResult');
      if (box) {
        box.className = 'pairing-scout-result is-error';
        box.innerHTML = '<strong>查詢失敗</strong><span>請確認網址、Round 與查詢條件後重試。</span>';
      }
      setStatus(error?.message || String(error), 'error');
    } finally {
      setBusy(false);
    }
  }

  function navigateTable(offset) {
    if (queryBusy || !allowScoutNavigation()) return;
    const table = queryMode === 'table' ? Number($('pairingScoutTable')?.value) : currentContext?.table;
    if (!Number.isSafeInteger(table) || table < 1) return;
    const next = Math.max(1, table + offset);
    setQueryMode('table', String(next));
    loadSelection(String(next), 'table');
  }

  let statsGeneration=0;
  async function refreshStats(tid) {
    const box = $('pairingScoutStats');
    if (!box || !tid) return;
    const generation=++statsGeneration,uid=currentUserId();
    const [exactRows,pairRows,meta]=await Promise.all([scoutRows(tid),pairObservationRows(tid),window.PTCGDistribution.metadata(pairingClient,tid)]);
    if(generation!==statsGeneration||!pairingAuthorized||currentUserId()!==uid||String(currentContext?.data?.tid)!==String(tid))return;
    window.PTCGDistribution.render(box,window.PTCGDistribution.build(exactRows,pairRows),tid,meta);
  }

  async function decorateMainPairing(detail) {
    lastMainDetail=detail;
    const data = detail?.data;
    const opponentId = normalizePlayerId(detail?.opponentId);
    const tid = String(data?.tid || '');
    if (!opponentId || !tid) return;

    const knowledge = await deckKnowledge(tid, opponentId).catch(() => ({ confirmed: '', possible: [] }));
    const article = document.querySelector('#pairingResult .pairing-match-grid article:nth-child(3)');
    if (!article) return;
    article.querySelector('.pairing-scout-known')?.remove();

    const badge = document.createElement('div');
    if(knowledge.conflict){badge.className='pairing-scout-known possible';badge.textContent='牌組衝突：'+knowledge.possible.join(' / ');}
    else if (knowledge.confirmed) {
      badge.className = 'pairing-scout-known';
      badge.innerHTML = `已記錄牌組：<strong>${esc(knowledge.confirmed)}</strong>`;
    } else if (knowledge.possible.length) {
      badge.className = 'pairing-scout-known possible';
      badge.innerHTML = `可能牌組：<strong>${knowledge.possible.map(esc).join(' / ')}</strong>`;
    } else {
      badge.className = 'pairing-scout-known unknown';
      badge.textContent = '牌組尚未記錄';
    }
    article.appendChild(badge);
  }

  function inject() {
    const section = $('pairingDeckScout');
    if (!section) return;
    if (section.dataset.scoutBound === '1') return;
    section.dataset.scoutBound = '1';
    document.querySelectorAll('[data-pairing-scout-mode]').forEach(button => {
      button.addEventListener('click', () => {if(allowScoutNavigation())setQueryMode(button.dataset.pairingScoutMode);});
    });
    $('pairingScoutLoad')?.addEventListener('click', () => loadSelection($('pairingScoutTable')?.value));
    $('pairingScoutResult')?.addEventListener('click', event => {
      const button = event.target.closest?.('[data-scout-name-index]');
      if (!button || queryBusy || queryMode !== 'name' || !nameCandidates ||
          nameCandidates.revision !== scoutRevision || nameCandidates.source !== scoutSourceKey()) return;
      const row = nameCandidates.rows[Number(button.dataset.scoutNameIndex)];
      if (row) void loadSelection(row.name,'name',row.id);
    });
    $('pairingScoutPrev')?.addEventListener('click', () => navigateTable(-1));
    $('pairingScoutNext')?.addEventListener('click', () => navigateTable(1));
    [sourceInput(), roundInput()].filter(Boolean).forEach(input => {
      input.addEventListener('input', invalidateScoutContext);
      input.addEventListener('change', invalidateScoutContext);
    });
    $('pairingScoutTable')?.addEventListener('input', () => {
      if (nameCandidates) invalidateScoutContext();
      setBusy(queryBusy);
    });
    $('pairingScoutTable')?.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      loadSelection($('pairingScoutTable')?.value);
    });
    setBusy(false);
  }

  function editingScoutDeck(){
    const active=document.activeElement;
    return Boolean(active?.closest?.('#pairingScoutResult .pairing-scout-deck-field, #pairingScoutResult [data-scout-save], #pairingScoutPairSave')||document.querySelector?.('#pairingScoutResult .pairing-scout-deck-popup:not([hidden])'));
  }
  async function syncSharedScouting(){
    if(!pairingAuthorized||!currentUserId()||saving||queryBusy||pendingScoutDeck()||editingScoutDeck())return;
    await loadCatalog();
    if(saving||queryBusy||pendingScoutDeck()||editingScoutDeck()){scheduleSharedSync();return;}
    const context=currentContext;
    if(context&&isCurrentScout(context.data)){
      await renderScoutMatch(context.data,context.table,context.target);
      await refreshStats(context.data.tid);
      document.dispatchEvent(new CustomEvent('pairing:scout-rendered',{detail:context.data}));
    }
    if(lastMainDetail)await decorateMainPairing(lastMainDetail);
  }
  function scheduleSharedSync(){
    clearTimeout(realtimeTimer);realtimeTimer=setTimeout(()=>{if(saving||queryBusy||editingScoutDeck()||pendingScoutDeck()){scheduleSharedSync();return;}void syncSharedScouting().catch(error=>console.warn('共用牌組同步失敗',error));},300);
  }
  function bindSharedRealtime(){
    const uid=pairingAuthorized?currentUserId():'';
    if(uid===realtimeUser)return;
    if(realtimeChannel){void pairingClient?.removeChannel(realtimeChannel);realtimeChannel=null;}
    realtimeUser=uid;
    if(!uid||!pairingClient?.channel)return;
    let channel=pairingClient.channel('ptcg-shared-scout-'+uid);
    for(const table of ['pairing_deck_scouts','pairing_deck_pair_observations','pairing_scout_resolutions','pairing_pair_resolutions','pairing_deck_catalog'])
      channel=channel.on('postgres_changes',{event:'*',schema:'public',table},scheduleSharedSync);
    realtimeChannel=channel.subscribe(status=>{if(status==='SUBSCRIBED')scheduleSharedSync();});
  }
  async function onAuthorized() {
    bindSharedRealtime();
    if (!pairingAuthorized || !pairingSession?.user?.id) {initializedForUser='';lastMainDetail=null;invalidateScoutContext();return;}
    if (initializedForUser === pairingSession.user.id) return;
    initializedForUser = pairingSession.user.id;
    try { await loadCatalog(); }
    catch (error) { setStatus(`牌組清單讀取失敗：${error?.message || error}`, 'error'); }
  }

  document.addEventListener('pointerdown',event=>{if(!event.target.closest?.('.pairing-scout-deck-field'))closeScoutChoices();});
  document.addEventListener('pairing:auth-ready', onAuthorized);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&pairingAuthorized)scheduleSharedSync();});
  document.addEventListener('deck-catalog-updated', async () => {
    if (!pairingAuthorized || !pairingSession?.user?.id) return;
    try {
      await loadCatalog();
      if (editingScoutDeck()||pendingScoutDeck()) scheduleSharedSync();
      else if (currentContext) await renderScoutMatch(currentContext.data, currentContext.table, currentContext.target);
    } catch (error) {
      setStatus(`牌組清單讀取失敗：${error?.message || error}`, 'error');
    }
  });
  document.addEventListener('pairing:match-rendered', event => decorateMainPairing(event.detail));
  document.addEventListener('pairing:round-context-changed', invalidateScoutContext);
  document.addEventListener('pairing:tracking-started', () => {
    if (currentContext && !isCurrentScout(currentContext.data)) invalidateScoutContext();
  });
  document.addEventListener('DOMContentLoaded', () => {
    inject();
    setTimeout(onAuthorized, 500);
  }, { once: true });
})();
