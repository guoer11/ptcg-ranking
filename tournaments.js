const TOURNAMENT_LEAGUE_LABELS = {
  Great: '超級球',
  Ultra: '高級球',
  Premier: '紀念球',
  Master: '大師球'
};

const TOURNAMENT_GROUP_LABELS = {
  Junior: '孩童組',
  Senior: '少年組',
  Master: '大師組',
  Open: '全年齡組'
};

const PAIRING_ACCESS_SUPABASE_URL = 'https://ceobnyikrudlxasyjukg.supabase.co';
const PAIRING_ACCESS_SUPABASE_KEY = 'sb_publishable_6uVBALI1T3lMZoFEUiLK4g__R7gv0fz';
let tournamentPairingClient = null;
let tournamentDeckRole='none',tournamentDeckUser='';
function tournamentDeckAccess(){return {client:tournamentPairingClient,role:tournamentDeckRole,user:tournamentDeckUser};}
let tournamentIdentityMap = {};
let tournamentIdentityGeneration = 0;
function clearTournamentPrivateIdentities(){
  tournamentIdentityMap={};
  if(tournamentModal?.classList.contains('open')&&tournamentModal.dataset.eventId)openTournamentModal(tournamentModal.dataset.eventId);
}

let tournamentData = { season: '2026-27', updated_at: null, events: [] };
let tournamentLeague = 'all';
let tournamentKeyword = '';
let tournamentStatus = 'all';
let tournamentSeason = '2026-27';
let tournamentRegion = 'all';

const tournamentList = document.getElementById('tournamentList');
const tournamentSearch = document.getElementById('tournamentSearch');
const tournamentStatusFilter = document.getElementById('tournamentStatusFilter');
const tournamentSeasonFilter = document.getElementById('tournamentSeasonFilter');
const tournamentRegionFilter = document.getElementById('tournamentRegionFilter');
const tournamentModal = document.getElementById('tournamentModal');
const tournamentModalTitle = document.getElementById('tournamentModalTitle');
const tournamentModalSubtitle = document.getElementById('tournamentModalSubtitle');
const tournamentModalBody = document.getElementById('tournamentModalBody');

function tournamentEsc(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function tournamentGoogleMapsUrl(address = '') {
  const fullAddress = String(address || '').trim();
  const streetNumber = fullAddress.match(/^(.+?號)/)?.[1]?.trim() || fullAddress;
  return streetNumber ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(streetNumber)}` : '';
}

function ensureTournamentSupabase() {
  if (window.supabase?.createClient) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.getElementById('tournamentSupabaseSdk');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Supabase SDK 載入失敗')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.id = 'tournamentSupabaseSdk';
    script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
    script.async = true;
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener('error', () => reject(new Error('Supabase SDK 載入失敗')), { once: true });
    document.head.appendChild(script);
  });
}

function removeTournamentPairingNav() {
  // v2.12.0: The page now owns a static private navigation link. Reuse that
  // link instead of adding a second, identical "即時配對" entry.
  document.querySelectorAll('.site-nav a[data-pairing-nav]').forEach(link => link.remove());
  document.querySelector('.site-nav a[href="pairing.html"]')?.setAttribute('hidden', '');
}

function insertTournamentPairingNav() {
  const existing = document.querySelector('.site-nav a[href="pairing.html"]:not([data-pairing-nav])');
  if (existing) {
    existing.hidden = false;
    return;
  }
  if (document.querySelector('.site-nav a[data-pairing-nav]')) return;
  const nav = document.querySelector('.site-nav');
  const tournamentLink = nav?.querySelector('a[href^="tournaments.html"]');
  if (!nav || !tournamentLink) return;

  const link = document.createElement('a');
  link.href = 'pairing.html';
  link.dataset.pairingNav = 'true';
  link.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v3h3v4h-3v3h-4v3h-2v-3H7v-3H4V7h3V4Zm2 2v6h6V6H9Zm-3 3v0h1V9H6Zm11 0v0h1V9h-1Z"/></svg>
    即時配對`;
  tournamentLink.insertAdjacentElement('afterend', link);
}

async function refreshTournamentPairingNav() {
  const request=++tournamentIdentityGeneration;
  tournamentDeckRole='none';tournamentDeckUser='';
  window.PTCGOfficialDecks?.clear();
  clearTournamentPrivateIdentities();
  removeTournamentPairingNav();
  try {
    await ensureTournamentSupabase();
    if (!window.supabase?.createClient) return;
    if (!tournamentPairingClient) {
      tournamentPairingClient = window.supabase.createClient(PAIRING_ACCESS_SUPABASE_URL, PAIRING_ACCESS_SUPABASE_KEY);
      tournamentPairingClient.auth.onAuthStateChange(() => {
        setTimeout(refreshTournamentPairingNav, 0);
      });
    }
    const { data: sessionData } = await tournamentPairingClient.auth.getSession();
    if (request!==tournamentIdentityGeneration || !sessionData?.session) return;
    const { data: allowed, error } = await tournamentPairingClient.rpc('pairing_access_role');
    if (request!==tournamentIdentityGeneration) return;
    if (error) throw error;
    if (['admin','guest'].includes(allowed)) {
      tournamentDeckRole=allowed;tournamentDeckUser=String(sessionData.session.user?.id||'');
      if(tournamentModal?.classList.contains('open')&&tournamentModal.dataset.eventId)openTournamentModal(tournamentModal.dataset.eventId);
      insertTournamentPairingNav();
      await loadTournamentPrivateIdentities(request);
    } else {
      tournamentIdentityMap = {};
    }
  } catch (error) {
    if(request!==tournamentIdentityGeneration)return;
    console.warn('即時配對導覽權限確認失敗', error);
    clearTournamentPrivateIdentities();
    removeTournamentPairingNav();
  }
}

async function loadTournamentPrivateIdentities(request=tournamentIdentityGeneration) {
  if (!tournamentPairingClient) return;
  const players = {};
  const pageSize = 1000;
  let from = 0;
  try {
    while (true) {
      const { data, error } = await tournamentPairingClient
        .from('player_identities')
        .select('player_id, real_name')
        .order('player_id', { ascending: true })
        .range(from, from + pageSize - 1);
      if(request!==tournamentIdentityGeneration)return;
      if (error) throw error;
      for (const row of data || []) {
        if (!row?.player_id || !row?.real_name) continue;
        players[String(row.player_id).toLowerCase()] = String(row.real_name);
      }
      if (!data || data.length < pageSize) break;
      from += pageSize;
    }
    if(request!==tournamentIdentityGeneration)return;
    tournamentIdentityMap = players;
    const openModal = tournamentModal?.classList.contains('open');
    const eventId = tournamentModal?.dataset.eventId;
    if (openModal && eventId) openTournamentModal(eventId);
  } catch (error) {
    if(request!==tournamentIdentityGeneration)return;
    console.warn('賽事頁真實姓名讀取失敗', error);
    clearTournamentPrivateIdentities();
  }
}

function tournamentRealName(playerId = '') {
  return tournamentIdentityMap[String(playerId || '').toLowerCase()] || '';
}

function tournamentFormatUpdate(iso) {
  if (!iso) return '更新時間：尚未有更新紀錄';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return `更新時間：${iso}`;
  const parts = new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei',
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(date).reduce((acc, part) => {
    if (part.type !== 'literal') acc[part.type] = part.value;
    return acc;
  }, {});
  return `更新時間：${parts.year}/${Number(parts.month)}/${Number(parts.day)} ${parts.hour}:${parts.minute}`;
}

function todayTaipei() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date()).reduce((acc, part) => {
    if (part.type !== 'literal') acc[part.type] = part.value;
    return acc;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Only explicit auxiliary activity labels; a normal Day 2 tournament is not excluded.
function auxiliaryEventKind(event) {
  if (!['Premier','Master'].includes(event?.league)) return '';
  const title=String(event.title||'').trim();
  if (/^Day\s*2\s+Check[-\s]?in\s*[:：]/i.test(title)) return 'checkin';
  if (/^Waiting\s+List\s+Entry\s*[:：]/i.test(title)) return 'waitlist';
  return '';
}
function auxiliaryEndedStatus(event) {
  const kind=auxiliaryEventKind(event),date=String(event?.date||'').slice(0,10);
  if (!kind||eventHasResults(event)||event.results_status==='withdrawn'||event.replaced_by_event_id||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>=todayTaipei()) return '';
  return kind+'-ended';
}
function eventStatus(event) {
  if (event.results_status === 'withdrawn') return 'withdrawn';
  if (event.replaced_by_event_id) return 'superseded';
  if (Array.isArray(event.results) && event.results.length) return 'results';
  const date = String(event.date || '').slice(0, 10);
  if (date && date < todayTaipei()) return auxiliaryEndedStatus(event) || 'waiting';
  if (event?.official_status === 'removed') return 'removed';
  if (event?.official_status === 'unavailable') return 'unavailable';
  return 'upcoming';
}

function eventStatusLabel(status) {
  if (status === 'withdrawn') return '官方成績已撤回';
  if (status === 'superseded') return '另有正式成績頁';
  if (status === 'removed') return '官方已下架';
  if (status === 'unavailable') return '官方頁面暫時無法確認';
  if (status === 'results') return '已有官方成績';
  if (status === 'checkin-ended') return '報到已結束';
  if (status === 'waitlist-ended') return '候補已結束';
  if (status === 'waiting') return '等待官方成績';
  return '未舉行';
}

function eventGroupLabel(group) {
  return TOURNAMENT_GROUP_LABELS[group] || group || '全年齡組';
}

function eventVenueLabel(event) {
  const venue = String(event?.venue || '').trim();
  if (event?.league === 'Ultra') {
    return window.ptcgOfficialVenue?.(event)?.name || String(event?.address || '').trim() || venue;
  }
  return venue;
}

function eventHasResults(event) {
  return Array.isArray(event?.results) && event.results.length > 0;
}

function formatEventDate(dateValue, timeValue = '') {
  const raw = String(dateValue || '');
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return { main: raw || '日期未定', sub: timeValue || '' };
  const calendarDate = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
  const weekday = Number.isNaN(calendarDate.getTime()) ? '' : `(${'日一二三四五六'[calendarDate.getUTCDay()]})`;
  return {
    main: `${Number(match[2])}/${Number(match[3])}${weekday}`,
    sub: `${match[1]}${timeValue ? ` · ${timeValue}` : ''}`
  };
}

function eventSearchTerms(event) {
  const terms = [
    event.title,
    event.venue,
    eventVenueLabel(event),
    event.region,
    event.address,
    event.group,
    event.event_id,
    event.season,
    TOURNAMENT_LEAGUE_LABELS[event.league],
    eventGroupLabel(event.group)
  ];

  const match = String(event.date || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const [, year, monthRaw, dayRaw] = match;
    const month = Number(monthRaw);
    const day = Number(dayRaw);
    terms.push(
      `${month}/${day}`,
      `${month}-${day}`,
      `${month}月${day}日`,
      `${year}/${month}/${day}`,
      `${year}-${month}-${day}`
    );
  }

  return terms.map(value => String(value || '').toLowerCase());
}

function eventDateKey(event) {
  const match = String(event?.date || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
}

function eventStartMinutes(event) {
  const match = String(event?.time || '').match(/^\s*(\d{1,2}):(\d{2})/);
  if (!match) return 24 * 60 + 1;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return Number.isFinite(hour) && Number.isFinite(minute) ? hour * 60 + minute : 24 * 60 + 1;
}

function compareTournamentDisplayOrder(a, b, today) {
  const aDate = eventDateKey(a);
  const bDate = eventDateKey(b);
  const aBucket = !aDate ? 2 : (aDate < today ? 1 : 0);
  const bBucket = !bDate ? 2 : (bDate < today ? 1 : 0);

  if (aBucket !== bBucket) return aBucket - bBucket;

  if (aDate !== bDate) {
    if (aBucket === 1) return bDate.localeCompare(aDate);
    return aDate.localeCompare(bDate);
  }

  const timeDiff = eventStartMinutes(a) - eventStartMinutes(b);
  if (timeDiff) return timeDiff;

  return String(a.title || '').localeCompare(String(b.title || ''), 'zh-Hant')
    || String(a.event_id || '').localeCompare(String(b.event_id || ''));
}

function filteredTournaments() {
  const key = tournamentKeyword.toLowerCase();
  const today = todayTaipei();
  return (tournamentData.events || [])
    .filter(event => tournamentLeague === 'all' || event.league === tournamentLeague)
    .filter(event => tournamentStatus === 'all' || eventStatus(event) === tournamentStatus || (tournamentStatus === 'auxiliary-ended' && Boolean(auxiliaryEndedStatus(event))))
    .filter(event => tournamentSeason === 'all' || String(event.season || tournamentData.season || '') === tournamentSeason)
    .filter(event => tournamentRegion === 'all' || event.region === tournamentRegion)
    .filter(event => !key || eventSearchTerms(event).some(value => value.includes(key)))
    .sort((a, b) => compareTournamentDisplayOrder(a, b, today));
}

function updateTournamentSummary() {
  const events = tournamentData.events || [];
  const today = todayTaipei();
  const upcoming = events.filter(event => String(event.date || '') >= today).length;
  const resultEvents = events.filter(event => Array.isArray(event.results) && event.results.length).length;
  const resultRows = events.reduce((sum, event) => sum + (Array.isArray(event.results) ? event.results.length : 0), 0);
  document.getElementById('tournamentTotalCount').textContent = events.length;
  document.getElementById('tournamentUpcomingCount').textContent = upcoming;
  document.getElementById('tournamentResultCount').textContent = resultEvents;
  document.getElementById('tournamentPlayerResultCount').textContent = resultRows;
}

function setupTournamentFilters() {
  const events = tournamentData.events || [];
  const seasons = [...new Set(events.map(event => event.season || tournamentData.season).filter(Boolean))].sort().reverse();
  if (!seasons.length && tournamentData.season) seasons.push(tournamentData.season);
  tournamentSeasonFilter.innerHTML = seasons.map(season => `<option value="${tournamentEsc(season)}">${tournamentEsc(season)} 賽季</option>`).join('');
  tournamentSeason = seasons.includes(tournamentData.season) ? tournamentData.season : (seasons[0] || 'all');
  tournamentSeasonFilter.value = tournamentSeason;

  const preferredRegions = ['臺南市', '台南市', '高雄市', '嘉義市', '嘉義縣'];
  const regions = [...new Set(events.map(event => event.region).filter(Boolean))].sort((a, b) => {
    const aIndex = preferredRegions.indexOf(a);
    const bIndex = preferredRegions.indexOf(b);
    const aPriority = aIndex === -1 ? preferredRegions.length : aIndex;
    const bPriority = bIndex === -1 ? preferredRegions.length : bIndex;
    return aPriority - bPriority || a.localeCompare(b, 'zh-Hant');
  });
  tournamentRegionFilter.innerHTML = '<option value="all">⌖ 全國</option>' + regions.map(region => `<option value="${tournamentEsc(region)}">⌖ ${tournamentEsc(region)}</option>`).join('');
  tournamentRegionFilter.value = 'all';
}

function renderTournamentList() {
  const events = filteredTournaments();
  if (!events.length) {
    tournamentList.innerHTML = '<div class="empty-state tournament-grid-empty"><strong>目前沒有符合條件的賽事</strong><span>可調整賽季、地區、賽事類型或搜尋條件。</span></div>';
    return;
  }

  const today = todayTaipei();
  const hasCurrentOrFuture = events.some(event => {
    const dateKey = eventDateKey(event);
    return dateKey && dateKey >= today;
  });
  const hasPast = events.some(event => {
    const dateKey = eventDateKey(event);
    return dateKey && dateKey < today;
  });
  let pastDividerAdded = false;

  tournamentList.innerHTML = events.map(event => {
    const dateKey = eventDateKey(event);
    const isPast = dateKey && dateKey < today;
    let divider = '';
    if (hasCurrentOrFuture && hasPast && isPast && !pastDividerAdded) {
      pastDividerAdded = true;
      divider = '<div class="tournament-past-divider" role="separator"><span>已結束賽事</span></div>';
    }

    const date = formatEventDate(event.date, event.time || '');
    const status = eventStatus(event);
    const auxiliaryEnded = status === 'checkin-ended' || status === 'waitlist-ended';
    const auxiliaryUrl = auxiliaryEnded && /^https:\/\/asia\.pokemon-card\.com\/tw\/event-search\/\d+\/?$/.test(String(event.url||'')) ? event.url : '';
    const display = window.ptcgOfficialVenue?.(event);
    const venue = String(display?.name || event.venue || '').trim();
    const address = String(display?.address || event.address || '').trim();
    const mapUrl = tournamentGoogleMapsUrl(address);
    const hasResults = eventHasResults(event);
    const officialStateClass = event.official_status === 'removed' ? ' tournament-card-official-removed' : (event.official_status === 'unavailable' ? ' tournament-card-official-unavailable' : '');
    return `${divider}
      <article class="tournament-card${officialStateClass}${auxiliaryEnded?' tournament-card-auxiliary-ended':''}">
        <div class="tournament-card-top">
          <div class="tournament-card-badges">
            <span class="league-badge ${tournamentEsc(event.league || '')}">${tournamentEsc(TOURNAMENT_LEAGUE_LABELS[event.league] || event.league || '聯盟賽')}</span>
            ${event.region ? `<span class="location-badge">⌖ ${tournamentEsc(event.region)}</span>` : ''}
          </div>
          ${hasResults
            ? `<button class="result-badge results results-button" type="button" data-event-id="${tournamentEsc(event.event_id)}" aria-label="查看${tournamentEsc(event.title || '賽事')}成績">查看成績</button>`
            : `<span class="result-badge ${status}">${eventStatusLabel(status)}</span>`}
        </div>

        <div class="tournament-date">
          <strong>${tournamentEsc(date.main)}</strong>
          <span>${tournamentEsc(date.sub)}</span>
        </div>

        <h3>${tournamentEsc(event.title || `官方活動 ${event.event_id || ''}`)}</h3>

        <div class="tournament-card-info">
          ${venue ? `<span title="${tournamentEsc(venue)}"><i class="tournament-info-icon" aria-hidden="true">⌂</i><span>${tournamentEsc(venue)}</span></span>` : ''}
          ${address && address !== venue ? `<a class="tournament-address-link" href="${tournamentEsc(mapUrl)}" target="_blank" rel="noopener noreferrer" title="在 Google 地圖開啟：${tournamentEsc(address)}" aria-label="在 Google 地圖開啟 ${tournamentEsc(address)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.1 7-12A7 7 0 1 0 5 9c0 5.9 7 12 7 12Zm0-9.5A2.5 2.5 0 1 1 12 6a2.5 2.5 0 0 1 0 5.5Z"/></svg><span>${tournamentEsc(address)}</span></a>` : ''}
          ${event.capacity ? `<span><i class="tournament-info-icon" aria-hidden="true">♟</i><span>${tournamentEsc(event.capacity)} 人</span></span>` : ''}
          ${auxiliaryUrl ? `<a class="tournament-auxiliary-link" href="${tournamentEsc(auxiliaryUrl)}" target="_blank" rel="noopener noreferrer">官方活動頁 ↗</a>` : ''}
          ${event.group && event.group !== 'Open' ? `<span class="tournament-group-label">${tournamentEsc(eventGroupLabel(event.group))}</span>` : ''}
        </div>
      </article>`;
  }).join('');

  tournamentList.querySelectorAll('[data-event-id]').forEach(button => {
    button.addEventListener('click', () => openTournamentModal(button.dataset.eventId));
  });
}

function renderTournamentResults(event) {
  const results = Array.isArray(event.results) ? event.results : [];
  if (!results.length) {
    const auxiliary=auxiliaryEndedStatus(event);
    if(auxiliary)return '<div class="empty-state compact-empty"><strong>'+eventStatusLabel(auxiliary)+'</strong><span>此為附屬活動，正式成績請查看同組別正式賽事。</span></div>';
    return '<div class="empty-state compact-empty"><strong>等待官方成績</strong><span>官方公布活動結果後，自動更新排程會嘗試收錄成績。</span></div>';
  }
  const showDeck=Boolean(tournamentDeckUser)&&['admin','guest'].includes(tournamentDeckRole);
  const rows = results.map(row => `
    <tr>
      <td>${tournamentEsc(row.rank ?? '—')}</td>
      <td>${tournamentEsc(row.name || '—')}${tournamentRealName(row.player_id) ? `<div class="player-real-name">${tournamentEsc(tournamentRealName(row.player_id))}</div>` : ''}</td>
      <td>${tournamentEsc(row.player_id || '—')}</td>
      <td>${tournamentEsc(row.region || '—')}</td>
      <td><strong>${tournamentEsc(row.points ?? '—')} pt</strong></td>
      ${showDeck?`<td class="official-deck-cell" data-official-player="${tournamentEsc(String(row.player_id||'').toLowerCase())}">—</td>`:''}
    </tr>`).join('');
  return `
    <div class="tournament-result-table-wrap">
      <table class="tournament-result-table${showDeck?' tournament-official-decks':''}">
        <thead><tr><th>排名</th><th>玩家</th><th>PTCG ID</th><th>地區</th><th>獲得積分</th>${showDeck?'<th>官方牌組</th>':''}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function openTournamentModal(eventId) {
  const event = (tournamentData.events || []).find(item => String(item.event_id) === String(eventId));
  if (!event) return;
  const venue = eventVenueLabel(event);
  const detailAddress = String((event.league === 'Ultra' ? window.ptcgOfficialVenue?.(event)?.address : event.address) || event.address || '').trim();
  const venueParts = event.league === 'Ultra'
    ? { main: venue, note: detailAddress !== venue ? detailAddress : '' }
    : { main: venue, note: '' };
  const showAddress = event.league !== 'Ultra' && detailAddress && detailAddress !== venue;

  tournamentModal.dataset.eventId = String(eventId);
  tournamentModal.classList.add('open');
  tournamentModal.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');
  tournamentModalTitle.textContent = `${event.title || '賽事詳情'} · 官方成績`;
  const subtitle = [
    TOURNAMENT_LEAGUE_LABELS[event.league] || '',
    event.group && event.group !== 'Open' ? eventGroupLabel(event.group) : '',
    event.region || ''
  ].filter(Boolean).join(' · ');
  tournamentModalSubtitle.textContent = subtitle || '賽事資訊';
  tournamentModalBody.innerHTML = `
    <section class="tournament-detail-grid">
      <article><strong>${tournamentEsc(event.date || '—')}</strong><span>比賽日期</span></article>
      <article><strong>${tournamentEsc(event.time || '—')}</strong><span>比賽時間</span></article>
      <article><strong>${tournamentEsc(venueParts.main || '—')}${venueParts.note ? `<br><small>${tournamentEsc(venueParts.note)}</small>` : ''}</strong><span>會場 / 地址</span></article>
      <article><strong>${tournamentEsc(event.capacity || '—')}</strong><span>人數上限</span></article>
    </section>
    ${showAddress ? `<p class="hint">${tournamentEsc(detailAddress)}</p>` : ''}
    <h3>官方活動結果</h3>
    ${renderTournamentResults(event)}
    ${event.url ? `<a class="primary-btn tournament-result-link" href="${tournamentEsc(event.url)}" target="_blank" rel="noopener">開啟官方活動頁 ↗</a>` : ''}`;
  if(tournamentDeckUser)void window.PTCGOfficialDecks?.renderEvent(tournamentModalBody,String(eventId));
}

function closeTournamentModal() {
  window.PTCGOfficialDecks?.close();
  delete tournamentModal.dataset.eventId;
  tournamentModal.classList.remove('open');
  tournamentModal.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('modal-open');
}

async function loadTournamentData() {
  const statusText = document.getElementById('tournamentDataStatus');
  const updatedText = document.getElementById('tournamentUpdatedAt');
  const dot = document.getElementById('tournamentStatusDot');
  try {
    const response = await fetch(`data/tournaments.json?v=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    tournamentData = await response.json();
    statusText.textContent = '賽事資料讀取正常';
    updatedText.textContent = tournamentFormatUpdate(tournamentData.updated_at);
    dot.classList.add('ok');
    dot.classList.remove('error');
    setupTournamentFilters();
    updateTournamentSummary();
    renderTournamentList();
  } catch (error) {
    console.error(error);
    statusText.textContent = '賽事資料讀取失敗';
    updatedText.textContent = '請稍後重新整理';
    dot.classList.add('error');
    dot.classList.remove('ok');
    tournamentList.innerHTML = '<div class="empty-state"><strong>無法載入賽事資料</strong><span>請稍後重新整理。</span></div>';
  }
}

document.querySelectorAll('.league-tab').forEach(button => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.league-tab').forEach(item => item.classList.remove('active'));
    button.classList.add('active');
    tournamentLeague = button.dataset.league;
    renderTournamentList();
  });
});

tournamentSearch.addEventListener('input', event => {
  tournamentKeyword = event.target.value.trim();
  renderTournamentList();
});

tournamentStatusFilter.addEventListener('change', event => {
  tournamentStatus = event.target.value;
  renderTournamentList();
});

tournamentSeasonFilter.addEventListener('change', event => {
  tournamentSeason = event.target.value;
  renderTournamentList();
});

tournamentRegionFilter.addEventListener('change', event => {
  tournamentRegion = event.target.value;
  renderTournamentList();
});

document.querySelectorAll('[data-close-tournament-modal]').forEach(item => item.addEventListener('click', closeTournamentModal));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && tournamentModal.classList.contains('open')) closeTournamentModal();
});

loadTournamentData();
refreshTournamentPairingNav();
