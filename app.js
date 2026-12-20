const GROUP_LABELS = { Master: '大師組', Senior: '少年組', Junior: '孩童組' };
const WORLD_SLOTS = { Master: null, Senior: null, Junior: null };

const DEMO_ROWS = [
  { name: 'Andrew', real_name: '', player_id: 'tw39371632', points: 205, region: '臺南市' },
  { name: 'Yule', real_name: '', player_id: 'tw64474352', points: 195, region: '高雄市' },
  { name: 'Kaikaiwang', real_name: '', player_id: 'tw06034751', points: 160, region: '臺北市' }
].map((row, index) => ({ ...row, rank: index + 1, demo_key: `demo-${index + 1}` }));

let rankingData = { updated_at: null, groups: { Master: [], Senior: [], Junior: [] } };
let identityData = { updated_at: null, count: 0, players: {} };
let activeGroup = 'Junior';
let rankingGroupManuallySelected = false;
let rankingDefaultAppliedUser = '';
if(typeof window!=='undefined')window.PTCGApplyGuestRankingDefault = function(group,userId){
  if(!['Junior','Senior','Master'].includes(group)||!userId||rankingDefaultAppliedUser===userId)return;
  rankingDefaultAppliedUser=userId;
  if(rankingGroupManuallySelected)return;
  document.querySelector('.tab[data-group="'+group+'"]')?.click();
};
let searchKeyword = '';
let tournamentDataCache = null;
let rankingView = 'official';
let projectedRankingRows = null;
let projectionRequestId = 0;

function isProjectedView() {
  return ['Junior','Senior'].includes(activeGroup) && rankingView === 'trial';
}

function displayedRankingRows() {
  if (isProjectedView()) return projectedRankingRows;
  return rankingData.groups[activeGroup] || [];
}

function updateRankingModeButtons() {
  const mode = document.getElementById('rankingModeSwitch');
  if (!mode) return;
  mode.hidden = !['Junior','Senior'].includes(activeGroup);
  for (const button of mode.querySelectorAll('[data-ranking-mode]')) {
    const active = button.dataset.rankingMode === rankingView;
    button.setAttribute('aria-pressed', String(active));
    button.classList.toggle('active', active);
  }
}

async function refreshProjectedRanking() {
  if (!isProjectedView()) return;
  const requestId = ++projectionRequestId;
  projectedRankingRows = null;
  updateRankingModeButtons();
  renderRanking();
  try {
    if (typeof window.buildProjectedRankingRows !== 'function') {
      throw new Error('試算模組尚未載入');
    }
    const group=activeGroup;
    const rows = await window.buildProjectedRankingRows(rankingData.groups[group] || [],group);
    if (requestId !== projectionRequestId || group!==activeGroup || !isProjectedView()) return;
    projectedRankingRows = rows;
    renderRanking();
  } catch (error) {
    console.warn('本站試算排名載入失敗，恢復官方排名：', error);
    if (requestId !== projectionRequestId) return;
    rankingView = 'official';
    projectedRankingRows = null;
    updateRankingModeButtons();
    renderRanking();
    const note = document.getElementById('rankingProjectionNotice');
    if (note) {
      note.hidden = false;
      note.textContent = '試算資料目前無法載入，已保留官方排名。請稍後重新讀取。';
    }
  }
}


const container = document.getElementById('rankingContainer');
const searchInput = document.getElementById('rankingSearch');
const statusText = document.getElementById('dataStatus');
const updatedAt = document.getElementById('updatedAt');
const statusDot = document.querySelector('.status-dot');
const modal = document.getElementById('playerModal');
const modalTitle = document.getElementById('playerModalTitle');
const modalUpdated = document.getElementById('playerModalUpdated');
const modalBody = document.getElementById('playerModalBody');
const reloadDataButton = document.getElementById('reloadDataButton');

function esc(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatTime(iso, prefix = '資料更新：') {
  if (!iso) return '尚未有排名更新紀錄';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${prefix}${new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).format(d)}`;
}

function normalizeGroups(data) {
  if (data?.groups) return data.groups;
  return {
    Master: data?.Master || [],
    Senior: data?.Senior || [],
    Junior: data?.Junior || []
  };
}

function identityFor(playerId) {
  if (!playerId) return null;
  return identityData?.players?.[String(playerId).toLowerCase()] || null;
}

function highestPoints(rows) {
  const values = (rows || [])
    .map(row => Number(row.points))
    .filter(value => Number.isFinite(value));
  return values.length ? Math.max(...values) : null;
}

function updateSummary() {
  const rows = rankingData.groups[activeGroup] || [];
  const top = highestPoints(rows);
  const worldSlots = WORLD_SLOTS[activeGroup];

  document.getElementById('summaryGroupLabel').textContent = GROUP_LABELS[activeGroup];
  document.getElementById('summaryPlayerCount').textContent = rows.length;
  document.getElementById('summaryTopPoints').textContent = top == null ? '—' : `${top} pt`;
  document.getElementById('summaryWorldSlots').textContent = worldSlots == null ? '尚未公布' : `${worldSlots} 名`;
}

function filteredRows() {
  const rows = displayedRankingRows() || [];
  if (!searchKeyword) return rows;
  const key = searchKeyword.toLowerCase();
  return rows.filter(row => {
    const realName = identityFor(row.player_id)?.real_name;
    return [row.name, realName, row.player_id, row.region, row.points, row.rank, row.officialPoints, row.officialRank]
      .some(v => String(v ?? '').toLowerCase().includes(key));
  });
}

function detailButton(playerId, label = '查看玩家詳細資料', demoKey = '') {
  if (demoKey) {
    return `<button class="detail-btn" type="button" data-demo-key="${esc(demoKey)}" title="${esc(label)}" aria-label="${esc(label)}">⌕</button>`;
  }
  if (!playerId) {
    return '<button class="detail-btn" type="button" disabled title="目前沒有 PTCG ID">⌕</button>';
  }
  return `<button class="detail-btn" type="button" data-player-id="${esc(playerId)}" title="${esc(label)}" aria-label="${esc(label)}">⌕</button>`;
}

function isMaskedOfficialNickname(name) {
  return typeof name === 'string' && /^[*＊]+$/.test(name.trim());
}

function officialAccountStatusHtml(row) {
  if (!row || row.demo || !isMaskedOfficialNickname(row.name)) return '';
  return '<div class="official-account-status" title="官方暱稱全部顯示星號，實際帳號狀態未經官方確認">疑似官方帳號狀態異常</div>';
}

function currentOfficialAccountStatusHtml(playerId) {
  const id = String(playerId || '').trim().toLowerCase();
  if (!id) return '';
  for (const rows of Object.values(rankingData?.groups || {})) {
    const official = (rows || []).find(row => String(row.player_id || '').trim().toLowerCase() === id);
    if (official) return officialAccountStatusHtml(official);
  }
  return '';
}

function playerNameHtml(row) {
  const identity = identityFor(row.player_id);
  const realName = identity?.real_name;
  const displayName = String(row.name || row.player_id || '—');
  const nameLength = Array.from(displayName).length;
  const sizeClass = nameLength >= 13 ? ' player-name-xlong' : (nameLength >= 8 ? ' player-name-long' : '');
  return `
    <strong class="player-name${sizeClass}">${esc(displayName)}</strong>
    ${realName ? `<div class="player-real-name">${esc(realName)}</div>` : ''}
    ${row.player_id ? `<div class="hint row-id">${esc(row.player_id)}</div>` : ''}
    ${officialAccountStatusHtml(row)}`;
}

function demoTable() {
  const rows = DEMO_ROWS.map(row => `
    <tr>
      <td><span class="rank-badge">${row.rank}</span></td>
      <td>
        <strong>${esc(row.name)}</strong>
        <div class="player-real-name">${esc(row.real_name)}</div>
        <div class="hint row-id">${esc(row.player_id)}</div>
      </td>
      <td>${esc(row.points)} pt</td>
      <td>${esc(GROUP_LABELS[activeGroup])}</td>
      <td>${esc(row.region)}</td>
      <td class="detail-col">${detailButton(row.player_id, '開啟示範玩家詳細資料', row.demo_key)}</td>
    </tr>`).join('');

  return `
    <div class="demo-box">
      <div class="demo-label">v0.2.3：3 筆示範資料</div>
      <p>目前官方新賽季仍是空榜。以下玩家暱稱與 PTCG ID 為真實對照；真實姓名已改為加密保存；排名與積分僅用來示範介面。正式資料出現後會自動被官方排行取代。</p>
      <div class="table-scroll">
        <table class="ranking-table">
          <thead><tr><th>排名</th><th>玩家</th><th>得分</th><th>組別</th><th>地區</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
}

function renderRanking() {
  updateRankingModeButtons();
  const trial = isProjectedView();
  const notice = document.getElementById('rankingProjectionNotice');
  if (notice) {
    notice.hidden = !trial;
    if (trial) notice.textContent = '以 Pokémon Asia 官方目前積分為基準，加入已封存且尚未正式入帳的賽事試算；高級球前 8 名待複賽確認。官方正式賽事成績公布後，該場一律改用官方資料，不重複計分。';
  }
  const allRows = displayedRankingRows();
  if (trial && allRows === null) {
    container.innerHTML = '<div class="empty-state"><strong>正在建立本站試算排名…</strong><span>官方排名資料不受影響。</span></div>';
    return;
  }
  const rows = filteredRows();

  if (!allRows.length) {
    container.innerHTML = `
      <div class="empty-state compact-empty">
        <strong>${GROUP_LABELS[activeGroup]}目前尚無排名資料</strong>
        <span>新賽季空榜屬正常狀況；官方有資料後會由自動更新程式寫入。</span>
      </div>
      ${activeGroup === 'Junior' ? demoTable() : ''}`;
    bindDetailButtons();
    return;
  }

  if (!rows.length) {
    container.innerHTML = `
      <div class="empty-state">
        <strong>找不到符合條件的玩家</strong>
        <span>請換個名稱、真實姓名、PTCG ID 或地區再試一次。</span>
      </div>`;
    return;
  }

  const body = rows.map(row => `
    <tr>
      <td><span class="rank-badge">${esc(row.rank ?? '—')}</span>${trial ? `<small class="projection-rank-change ${esc(row.officialRank == null ? 'new' : row.rank < row.officialRank ? 'up' : row.rank > row.officialRank ? 'down' : 'same')}">${row.officialRank == null ? '新入榜' : row.rank < row.officialRank ? '↑' + (row.officialRank - row.rank) + ' 名' : row.rank > row.officialRank ? '↓' + (row.rank - row.officialRank) + ' 名' : '名次不變'}</small>` : ''}</td>
      <td>${playerNameHtml(row)}</td>
      <td>${trial ? `<strong>${esc(row.points)} pt</strong><small class="projection-official-points">官方 ${esc(row.officialPoints)} pt${row.uncertainCap ? ' · 暫估' : ''}</small>` : `${esc(row.points ?? '—')} pt`}</td>
      <td>${esc(GROUP_LABELS[activeGroup])}</td>
      <td>${esc(row.region || '—')}</td>
      <td class="detail-col">${detailButton(row.player_id)}</td>
    </tr>`).join('');

  container.innerHTML = `
    <div class="table-scroll">
      <table class="ranking-table">
        <thead><tr><th>${trial ? '試算排名' : '排名'}</th><th>玩家</th><th>${trial ? '試算積分' : '得分'}</th><th>組別</th><th>地區</th><th aria-label="詳細資料"></th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>`;
  bindDetailButtons();
}

async function loadData(options = {}) {
  const { showLoading = false } = options;
  try {
    if (showLoading) {
      statusText.textContent = '重新讀取中…';
      if (reloadDataButton) {
        reloadDataButton.disabled = true;
        reloadDataButton.textContent = '讀取中…';
      }
    }

    // Real names are private and loaded exclusively by auth-ui.js after authorization.
    const rankingResponse = await fetch(`data/ranking.json?v=${Date.now()}`, { cache: 'no-store' });

    if (!rankingResponse.ok) throw new Error(`ranking HTTP ${rankingResponse.status}`);
    const raw = await rankingResponse.json();
    rankingData = { ...raw, groups: normalizeGroups(raw) };

    statusText.textContent = '資料讀取正常';
    updatedAt.textContent = formatTime(raw.updated_at);
    statusDot.classList.remove('error');
    statusDot.classList.add('ok');
    updateSummary();
    if (isProjectedView()) {
      void refreshProjectedRanking();
    } else {
      renderRanking();
    }
  } catch (error) {
    console.error(error);
    statusText.textContent = '資料讀取失敗';
    updatedAt.textContent = '請檢查 data/ranking.json';
    statusDot.classList.remove('ok');
    statusDot.classList.add('error');
    container.innerHTML = '<div class="empty-state"><strong>無法載入排名資料</strong><span>請稍後重新整理。</span></div>';
  } finally {
    if (reloadDataButton) {
      reloadDataButton.disabled = false;
      reloadDataButton.textContent = '重新讀取資料';
    }
  }
}

function bindDetailButtons() {
  document.querySelectorAll('[data-player-id]').forEach(button => {
    button.addEventListener('click', () => openPlayerModal(button.dataset.playerId));
  });
  document.querySelectorAll('[data-demo-key]').forEach(button => {
    button.addEventListener('click', () => openDemoPlayerModal(button.dataset.demoKey));
  });
}

let modalPageScrollY = 0;
let modalTouchY = null;

function openModalShell() {
  modalPageScrollY = window.scrollY || window.pageYOffset || 0;
  document.body.style.top = `-${modalPageScrollY}px`;
  document.body.classList.add('modal-open');
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
}

function closePlayerModal() {
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('modal-open');
  document.body.style.top = '';
  window.scrollTo(0, modalPageScrollY);
  modalTouchY = null;
}

modalBody.addEventListener('touchstart', event => {
  if (event.touches.length === 1) modalTouchY = event.touches[0].clientY;
}, { passive: true });

modalBody.addEventListener('touchmove', event => {
  if (event.touches.length !== 1 || modalTouchY === null) return;
  const currentY = event.touches[0].clientY;
  const deltaY = currentY - modalTouchY;
  const atTop = modalBody.scrollTop <= 0;
  const atBottom = modalBody.scrollTop + modalBody.clientHeight >= modalBody.scrollHeight - 1;

  if ((atTop && deltaY > 0) || (atBottom && deltaY < 0)) {
    event.preventDefault();
  }
  modalTouchY = currentY;
}, { passive: false });

modalBody.addEventListener('touchend', () => { modalTouchY = null; }, { passive: true });
modalBody.addEventListener('touchcancel', () => { modalTouchY = null; }, { passive: true });

function playerOfficialUrl(id) {
  return `https://asia.pokemon-card.com/tw/users/${encodeURIComponent(id)}/`;
}

function top8Html(top8) {
  const points = Array.isArray(top8?.points) ? top8.points : [];
  if (!points.length) {
    return '<div class="top8-empty">尚無可計算的積分賽事。</div>';
  }
  const formula = points.map(v => Number(v) || 0).join('+');
  const total = top8?.total ?? points.reduce((sum, v) => sum + (Number(v) || 0), 0);
  return `
    <section class="top8-card">
      <div class="top8-head"><strong>⚡ 前 8 場高積分賽事</strong></div>
      <div class="top8-formula"><span>${points.length} 場合計</span> ${esc(formula)} = <strong>${esc(total)}分</strong></div>
    </section>`;
}

async function loadTournamentData() {
  if (tournamentDataCache) return tournamentDataCache;
  const response = await fetch(`data/tournaments.json?v=${Date.now()}`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`tournaments HTTP ${response.status}`);
  tournamentDataCache = await response.json();
  return tournamentDataCache;
}

function calculatedEventsForPlayer(tournaments, playerId) {
  const key = String(playerId || '').trim().toLowerCase();
  if (!key) return [];
  const currentSeason = String(tournaments?.season || '').trim();
  return (tournaments?.events || []).flatMap(event => {
    // 玩家頁只計入目前賽季；舊賽季資料仍可保留在資料檔中，但不可混入本季積分與賽事紀錄。
    const eventSeason = String(event.season || '').trim();
    if (currentSeason && eventSeason && eventSeason !== currentSeason) return [];
    const result = (event.results || []).find(row => String(row.player_id || '').trim().toLowerCase() === key);
    if (!result) return [];
    const points = Number(result.points);
    // 官方列出 0 分的參賽名次也不佔玩家積分賽事列表；原始資料仍保留供查證。
    if (result.points == null || !Number.isFinite(points) || points <= 0) return [];
    const display = window.ptcgOfficialVenue?.(event);
    return [{
      name: event.title || '官方賽事',
      date: event.date || '—',
      location: display?.name || event.venue || event.region || '—',
      locationAddress: event.league === 'Ultra' ? (display?.address || event.address || '') : '',
      points,
      rank: result.rank ?? null,
      url: event.url || ''
    }];
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

function calculatedTop8(events) {
  const points = (events || [])
    .map(event => Number(event.points))
    .filter(Number.isFinite)
    .sort((a, b) => b - a)
    .slice(0, 8);
  return { points, total: points.reduce((sum, value) => sum + value, 0) };
}

function calculatedPointsHtml(events, officialPoints) {
  const top8 = calculatedTop8(events);
  const total = top8.total;
  const official = Number(officialPoints);
  const officialText = Number.isFinite(official) ? `${official} pt` : '尚未公布';
  return `
    <section class="calculated-points-card">
      <div class="calculated-points-head"><strong>本站積分試算</strong><span>依官方賽事結果</span></div>
      <div class="calculated-points-grid">
        <div><strong>${esc(officialText)}</strong><span>官方目前積分</span></div>
        <div><strong>${esc(total)} pt</strong><span>本站已知賽事試算</span></div>
      </div>
      <p>${events.length ? `目前找到 ${esc(events.length)} 場有積分的官方賽事紀錄。` : '目前尚未找到這位玩家的官方賽事積分紀錄。'} 實際積分與排名仍以 Pokémon Asia 官方公布為準。</p>
    </section>`;
}

function eventNameDivision(name) {
  const raw = String(name || '').trim();
  const zh = raw.match(/[（(]\s*(孩童組|少年組|大師組)\s*[）)]\s*$/);
  if (zh) return zh[1];
  const en = raw.match(/\b(Junior|Senior|Master)\s+Division\b/i);
  return en ? ({junior:'孩童組',senior:'少年組',master:'大師組'})[en[1].toLowerCase()] : '';
}
function compactEventName(name) {
  const raw = String(name || '').trim();
  if (!raw) return '—';
  const seasonMatch = raw.match(/(?:Taiwan\s+)?(Great|Ultra|Premier|Master)\s+Ball\s+League(?:\s+Season\s+(\d+))?/i);
  if (seasonMatch) {
    const labels = { great: '超級球季賽', ultra: '高級球季賽', premier: '紀念球賽', master: '大師球賽' };
    const label = labels[seasonMatch[1].toLowerCase()] || raw;
    const group = eventNameDivision(raw);
    const title = seasonMatch[2] ? `${label} ${seasonMatch[2]}` : label;
    return title + (group ? `(${group})` : '');
  }
  return raw
    .replace(/^2026-27\s+Taiwan\s+/i, '')
    .replace(/Great Ball League/ig, '超級球季賽')
    .replace(/Ultra Ball League/ig, '高級球季賽')
    .replace(/Premier Ball League/ig, '紀念球賽')
    .replace(/Master Ball League/ig, '大師球賽')
    .replace(/Season\s*(\d+)/ig, '$1');
}

function formatEventDate(date) {
  const match = String(date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[1]}/${match[2]}/${match[3]}` : (date || '—');
}

// Desktop retains season and division instead of using the mobile compact name.
function desktopEventName(value) {
  const raw = String(value || '').trim();
  if (!/(?:Great|Ultra|Premier|Master)\s+Ball\s+League/i.test(raw)) return raw;
  const labels = { great: '超級球', ultra: '高級球', premier: '紀念球', master: '大師球' };
  return raw
    .replace(/\bTaiwan\s+(?=(?:Great|Ultra|Premier|Master)\s+Ball\s+League)/ig, '臺灣')
    .replace(/\b(Great|Ultra|Premier|Master)\s+Ball\s+League\b/ig, (_, ball) => labels[ball.toLowerCase()] + '聯盟賽')
    .replace(/\s+TCG\s+Category\b/ig, '')
    .replace(/\bSeason\s+(\d+(?:\s*-\s*\d+)?)/ig, (_, season) => '賽季 ' + season.replace(/\s*-\s*/g, '-'))
    .replace(/\s*[（(]?\s*(Junior|Senior|Master)\s+Division\s*[）)]?\s*$/i, (_, group) => ' (' + ({junior:'孩童組',senior:'少年組',master:'大師組'})[group.toLowerCase()] + ')')
    .replace(/\s+/g, ' ').trim();
}

// 桌機賽事表：賽事與組別接續顯示，僅在欄寬不足時自然換行。
function desktopEventNameHtml(value) {
  const text = desktopEventName(value);
  const group = text.match(/^(.*?)\s*[（(]\s*(孩童組|少年組|大師組)\s*[）)]\s*$/);
  if (!group) return esc(text || '—');
  return `${esc(group[1].trim())}<span class="event-name-group">(${esc(group[2])})</span>`;
}

function eventsHtml(data) {
  const events = Array.isArray(data.events) ? data.events : [];
  if (!events.length) {
    return '<div class="empty-state"><strong>目前沒有賽事紀錄</strong><span>等公開資料抓取完成後會顯示在這裡。</span></div>';
  }
  const rows = events.map(event => {
    const rank = Number(event.rank);
    const rankText = Number.isFinite(rank) && rank > 0 ? `第 ${rank} 名` : '—';
    return `
      <tr>
        <td class="event-name-cell">${desktopEventNameHtml(event.name)}</td>
        <td class="event-date">${esc(event.date || '—')}</td>
        <td title="${esc(event.locationAddress || event.location || '—')}">${esc(event.location || '—')}</td>
        <td><strong>${esc(rankText)}</strong></td>
        <td class="event-points">${esc(event.points ?? '—')}</td>
      </tr>`;
  }).join('');
  const cards = events.map(event => {
    const rank = Number(event.rank);
    const rankText = Number.isFinite(rank) && rank > 0 ? `第 ${rank} 名` : '';
    return `
      <article class="event-mobile-card">
        <div class="event-mobile-head">
          <strong>${esc(compactEventName(event.name))}</strong>
          <span>${esc(event.points ?? '—')} pt</span>
        </div>
        <div class="event-mobile-location" title="${esc(event.locationAddress || event.location || '—')}">${esc(event.location || '—')}</div>
        <div class="event-mobile-meta">
          <span>${esc(formatEventDate(event.date))}</span>
          ${rankText ? `<span class="event-mobile-rank">${esc(rankText)}</span>` : ''}
        </div>
      </article>`;
  }).join('');
  return `
    <div class="event-table-scroll">
      <table class="event-table">
        <thead><tr><th>賽事</th><th>日期</th><th>地點</th><th>名次</th><th>積分</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="event-mobile-list">${cards}</div>`;
}

// The legacy data/players/<id>.json files are snapshots; the official ranking
// is refreshed daily. Always prefer current-season ranking values in player details.
function mergePlayerDetailWithLatestRanking(data) {
  if (!data || data.demo || !data.player_id) return data;
  const id = String(data.player_id).trim().toLowerCase();
  let official = null;
  let group = '';
  for (const [key, rows] of Object.entries(rankingData?.groups || {})) {
    const found = (rows || []).find(row => String(row?.player_id || '').trim().toLowerCase() === id);
    if (found) {
      official = found;
      group = key;
      break;
    }
  }
  // If a player is absent from the current ranking, never display old
  // per-player snapshot points as if they were this season's official points.
  if (!official) return { ...data, official_points: null };

  const points = official.points === '' || official.points == null ? null : Number(official.points);
  return {
    ...data,
    name: official.name || data.name,
    official_points: points != null && Number.isFinite(points) ? points : null,
    group,
    group_label: GROUP_LABELS[group] || data.group_label,
    region: official.region || data.region,
    updated_at: rankingData.updated_at || data.updated_at
  };
}

function renderPlayerDetail(data, calculatedEvents = null) {
  // 正式玩家一律以目前賽季的 tournaments.json 計算結果顯示賽事；
  // 避免早期 data/players 示範檔中的 2025-26 靜態資料混入新賽季。
  if (!data.demo && Array.isArray(calculatedEvents)) {
    data = {
      ...data,
      events: calculatedEvents,
      total_events: calculatedEvents.length,
      events_note: ''
    };
  }
  const identity = identityFor(data.player_id);
  const realName = data.real_name || identity?.real_name;
  modalTitle.textContent = data.name || data.player_id || '玩家詳細資料';
  modalUpdated.textContent = data.updated_at ? formatTime(data.updated_at, '最後更新：') : '最後更新：—';

  const note = data.events_note ? `<div class="demo-note">${esc(data.events_note)}</div>` : '';
  const demoBadge = data.demo ? '<span class="demo-badge">示範資料</span>' : '';
  const realNameNote = realName ? `<div class="identity-note"><strong>${esc(realName)}</strong><span>歷史公開賽事姓名</span></div>` : '';
  const totalEvents = Number.isFinite(Number(data.total_events)) ? Number(data.total_events) : (data.events?.length || 0);

  modalBody.innerHTML = `
    ${demoBadge}
    ${!data.demo ? currentOfficialAccountStatusHtml(data.player_id) : ''}
    ${realNameNote}
    <section class="player-stat-grid">
      <article><strong>${esc(data.official_points ?? '—')}pt</strong><span>本季積分</span></article>
      <article><strong class="player-id-value">${esc(data.player_id || '—')}</strong><span>PTCG ID</span></article>
      <article><strong>${esc(data.group_label || GROUP_LABELS[data.group] || '—')}</strong><span>組別</span></article>
      <article><strong>${esc(data.region || '—')}</strong><span>地區</span></article>
    </section>

    ${Array.isArray(calculatedEvents) ? calculatedPointsHtml(calculatedEvents, data.official_points) : ''}
    ${Array.isArray(calculatedEvents) ? top8Html(calculatedTop8(calculatedEvents)) : top8Html(data.top8)}

    <section class="events-section">
      <div class="events-title-row">
        <h3>▣ 所有賽事紀錄 <span>(${esc(totalEvents)} 場賽事)</span></h3>
        ${data.player_id?.startsWith('tw') ? `<a class="official-link" href="${esc(playerOfficialUrl(data.player_id))}" target="_blank" rel="noopener">官方玩家頁 ↗</a>` : ''}
      </div>
      ${note}
      ${eventsHtml(data)}
    </section>`;
}

function openDemoPlayerModal(demoKey) {
  const row = DEMO_ROWS.find(x => x.demo_key === demoKey);
  if (!row) return;
  const demoTop8 = [
    [50, 25, 25, 25, 25, 20, 20, 15],
    [25, 25, 25, 20, 20, 20, 15, 10],
    [25, 25, 20, 20, 15, 15, 10, 10]
  ];
  const base = demoTop8[row.rank - 1] || demoTop8[2];
  const data = {
    demo: true,
    name: row.name,
    real_name: row.real_name,
    player_id: row.player_id,
    official_points: row.points,
    group: activeGroup,
    region: row.region,
    top8: { points: base, total: base.reduce((a, b) => a + b, 0) },
    total_events: 10,
    events_note: '此視窗為 v0.2.3 介面示範。玩家暱稱與 PTCG ID 為真實對照；真實姓名已加密保存；排名、積分與下列賽事內容為模擬資料。',
    events: [
      { name: '示範高級球聯盟賽', date: '2026-08-30', location: '示範店家 A', points: base[0] },
      { name: '示範 Great Ball League', date: '2026-08-16', location: '示範店家 B', points: base[1] },
      { name: '示範高級球聯盟賽', date: '2026-08-02', location: '示範店家 C', points: base[2] }
    ]
  };
  openModalShell();
  renderPlayerDetail(data);
}

async function openPlayerModal(playerId) {
  if (!playerId) return;
  openModalShell();
  modalTitle.textContent = '玩家詳細資料';
  modalUpdated.textContent = '資料載入中…';
  modalBody.innerHTML = '<div class="modal-loading">資料載入中…</div>';

  try {
    const response = await fetch(`data/players/${encodeURIComponent(playerId)}.json?v=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    let calculatedEvents = [];
    try {
      const tournaments = await loadTournamentData();
      calculatedEvents = calculatedEventsForPlayer(tournaments, playerId);
    } catch (tournamentError) {
      console.warn('無法載入本站賽事積分試算：', tournamentError);
    }
    renderPlayerDetail(mergePlayerDetailWithLatestRanking(data), calculatedEvents);
  } catch (error) {
    console.warn('本站尚無玩家詳細資料：', playerId, error);
    const identity = identityFor(playerId);
    modalTitle.textContent = identity?.real_name ? `${playerId}｜${identity.real_name}` : playerId;
    modalUpdated.textContent = '本站賽事資料試算';
    let calculatedEvents = [];
    try {
      const tournaments = await loadTournamentData();
      calculatedEvents = calculatedEventsForPlayer(tournaments, playerId);
    } catch (tournamentError) {
      console.warn('無法載入本站賽事積分試算：', tournamentError);
    }
    const rankingInfo = Object.entries(rankingData.groups || {}).flatMap(([group, rows]) =>
      (rows || []).map(row => ({ ...row, group }))
    ).find(row => String(row.player_id || '').toLowerCase() === String(playerId).toLowerCase());
    modalBody.innerHTML = `
      ${currentOfficialAccountStatusHtml(playerId)}
      ${identity?.real_name ? `<div class="identity-note"><strong>${esc(identity.real_name)}</strong><span>歷史公開賽事姓名</span></div>` : ''}
      <section class="player-stat-grid">
        <article><strong>${esc(rankingInfo?.points ?? '—')}pt</strong><span>官方目前積分</span></article>
        <article><strong class="player-id-value">${esc(playerId)}</strong><span>PTCG ID</span></article>
        <article><strong>${esc(rankingInfo?.group ? GROUP_LABELS[rankingInfo.group] : '待確認')}</strong><span>組別</span></article>
        <article><strong>${esc(rankingInfo?.region || '—')}</strong><span>地區</span></article>
      </section>
      ${calculatedPointsHtml(calculatedEvents, rankingInfo?.points)}
      ${top8Html(calculatedTop8(calculatedEvents))}
      <section class="events-section">
        <div class="events-title-row"><h3>▣ 本站已知官方賽事 <span>(${esc(calculatedEvents.length)} 場)</span></h3>
        <a class="official-link" href="${esc(playerOfficialUrl(playerId))}" target="_blank" rel="noopener">官方玩家頁 ↗</a></div>
        ${eventsHtml({ events: calculatedEvents })}
      </section>`;
  }
}

document.querySelectorAll('.tab').forEach(button => {
  button.addEventListener('click', event => {
    if(event?.isTrusted)rankingGroupManuallySelected=true;
    document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
    button.classList.add('active');
    activeGroup = button.dataset.group;
    ++projectionRequestId;
    projectedRankingRows=null;
    updateRankingModeButtons();
    updateSummary();
    if(isProjectedView())void refreshProjectedRanking();
    else renderRanking();
  });
});

document.querySelectorAll('[data-ranking-mode]').forEach(button => {
  button.addEventListener('click', () => {
    const next = button.dataset.rankingMode;
    if (!['official', 'trial'].includes(next) || next === rankingView) return;
    rankingView = next;
    updateRankingModeButtons();
    if (next === 'trial') {
      void refreshProjectedRanking();
    } else {
      ++projectionRequestId;
      renderRanking();
    }
  });
});

searchInput.addEventListener('input', event => {
  searchKeyword = event.target.value.trim();
  renderRanking();
});

if (reloadDataButton) {
  reloadDataButton.addEventListener('click', () => loadData({ showLoading: true }));
}

document.getElementById('playerLookupForm').addEventListener('submit', async event => {
  event.preventDefault();
  const raw = document.getElementById('playerIdInput').value.trim();
  if (!raw) return;
  const id = raw.replace(/\s+/g, '');
  await openPlayerModal(id);
});

document.querySelectorAll('[data-close-modal]').forEach(el => el.addEventListener('click', closePlayerModal));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && modal.classList.contains('open')) closePlayerModal();
});

loadData();
