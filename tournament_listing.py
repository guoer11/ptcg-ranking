"""Fail-closed listing pagination and withdrawal evidence for Taiwan tournaments."""
from datetime import datetime, timedelta
import copy
import re
from zoneinfo import ZoneInfo
from urllib.parse import urljoin

TAIPEI = ZoneInfo("Asia/Taipei")
MAINTENANCE_START = datetime(2026, 12, 27, 23, 0, tzinfo=TAIPEI)
EARLIEST_RESUME = datetime(2027, 1, 4, 0, 0, tzinfo=TAIPEI)
STATUS_KEYS = ("official_status", "official_missing_since", "official_missing_checks")


def maintenance_hold(now):
    return MAINTENANCE_START <= now < EARLIEST_RESUME


def read_listing_items(soup, *, base_url, season, league, event_id_from_href,
                       clean, classify_league, classify_group):
    items = {}
    for anchor in soup.find_all("a", href=True):
        href = urljoin(base_url, anchor.get("href"))
        event_id = event_id_from_href(href)
        if not event_id:
            continue
        text = clean(anchor.get_text(" ", strip=True))
        if season not in text:
            continue
        title_league = classify_league(text)
        if title_league and title_league != league:
            continue
        items[event_id] = {"event_id": event_id, "url": href, "search_text": text,
                           "league": league, "group": classify_group(text)}
    return items


def listing_filter_matches(soup, csp_id):
    """Reject explicit filter reset; older response fragments may omit the form."""
    controls = soup.select('input[name="csps[]"][type="checkbox"], input[name="csps[]"][type="radio"]')
    selects = soup.select('select[name="csps[]"]')
    if not controls and not selects:
        return True
    chosen = {str(node.get("value", "")) for node in controls if node.has_attr("checked")}
    for select in selects:
        chosen.update(str(option.get("value", "")) for option in select.select("option[selected]"))
    return chosen == {str(csp_id)}


def collect_pages(fetch_page, read_items, max_pages, pause=lambda: None):
    """Keep positive observations; only a verified terminal page proves absence.

    The official list shows '搜尋結果 N 個' and '第 N 頁 / 共 N 頁'.
    An empty/unrecognizable body, repeated page or exhausted cap is not proof.
    """
    found, signatures = {}, set()
    expected_total = expected_pages = None
    for page in range(1, max_pages + 1):
        try:
            soup = fetch_page(page)
            items = read_items(soup)
            text = soup.get_text(" ", strip=True)
            total_match = re.search(r"搜尋結果\s*([\d,]+)\s*個", text)
            paging = re.search(r"第\s*(\d+)\s*頁\s*/?\s*共\s*(\d+)\s*頁", text)
            total = int(total_match.group(1).replace(",", "")) if total_match else None
            current, pages = map(int, paging.groups()) if paging else (None, None)
        except Exception as exc:
            return found, False, f"第 {page} 頁讀取失敗：{exc}"
        # A mismatched or repeated page is not a trustworthy end of pagination.
        signature = tuple(sorted(items))
        if current is not None and current != page:
            return found, False, f"頁碼不符：要求 {page}，回傳 {current}"
        if signature and signature in signatures:
            return found, False, f"第 {page} 頁重複"
        if items:
            found.update(items)
            signatures.add(signature)
        if total == 0 and page == 1 and current == 1 and not items and pages in (0, 1):
            return found, True, "已確認零筆搜尋結果"
        if not items:
            return found, False, f"第 {page} 頁無可驗證賽事"
        if total is not None:
            if total <= 0 or (expected_total is not None and total != expected_total):
                return found, False, "搜尋結果總數異常或跨頁變動"
            expected_total = total
        if pages is not None:
            if pages < page or (expected_pages is not None and pages != expected_pages):
                return found, False, "搜尋總頁數異常或跨頁變動"
            expected_pages = pages
        # Require the page number, count and total to agree, and a complete
        # set of distinct matching event IDs. Otherwise retain data only.
        if current == page and pages == page and total is not None:
            if len(found) == total:
                return found, True, "已完整讀取"
            return found, False, "賽事數與官方搜尋總數不符"
        pause()
    return found, False, "達到頁數上限，未確認最後一頁"


def record_listing_checks(state, leagues, complete, now):
    """Record independent league timestamps and invalidate interrupted grace periods."""
    last = dict(state.get("last_complete_by_league") or {})
    interrupted = dict(state.get("incomplete_since_by_league") or {})
    restart = set()
    stamp = now.isoformat(timespec="seconds")
    for league in leagues:
        if league not in complete:
            interrupted.setdefault(league, stamp)
            continue
        try:
            previous = datetime.fromisoformat(last[league])
            gap = now - previous
            if previous.tzinfo is None or gap < timedelta(0) or gap > timedelta(hours=36):
                restart.add(league)
        except (KeyError, TypeError, ValueError):
            restart.add(league)
        if league in interrupted:
            restart.add(league)
        last[league] = stamp
        interrupted.pop(league, None)
    state["last_complete_by_league"] = last
    state["incomplete_since_by_league"] = interrupted
    return restart


def apply_listing_status(item, old, *, listed, complete, detail_ok, restart, now, missing_days):
    """Change absence evidence only with a complete authoritative listing."""
    old = old or {}
    for key in STATUS_KEYS:
        item.pop(key, None)
        if key in old:
            item[key] = old[key]
    if listed and detail_ok:
        item["official_status"] = "active"
        item.pop("official_missing_since", None)
        item.pop("official_missing_checks", None)
        return
    if not complete or listed or not old:
        return
    # Historical results are not withdrawals merely because an old page vanishes.
    if str(item.get("date") or "")[:10] < now.date().isoformat() and item.get("date"):
        item["official_status"] = "active"
        item.pop("official_missing_since", None)
        item.pop("official_missing_checks", None)
        return
    if old.get("official_status") == "removed":
        return
    try:
        since = datetime.fromisoformat(old.get("official_missing_since") or "")
        if restart or since.tzinfo is None or since > now:
            raise ValueError("interrupted or invalid evidence")
        checks = int(old.get("official_missing_checks") or 0)
    except (TypeError, ValueError):
        since, checks = now, 0
    item["official_missing_since"] = since.isoformat(timespec="seconds")
    item["official_missing_checks"] = checks + 1
    item["official_status"] = "removed" if now - since >= timedelta(days=missing_days) else "unavailable"


def comparable_payload(data):
    """Ignore check timestamps and legacy unset=active status for no-op updates."""
    clone = copy.deepcopy(data)
    clone.pop("updated_at", None)
    for item in clone.get("events", []):
        item.pop("checked_at", None)
        if item.get("official_status") in (None, "", "active"):
            item.pop("official_status", None)
    return clone


def has_public_change(old, new, old_registration, new_registration):
    return comparable_payload(old) != comparable_payload(new) or old_registration != new_registration


def reconcile_events(discovered, complete, old_events, state, now, *, leagues,
                     needs_detail, parse_detail, priority, pause, seed_for,
                     missing_days, extra_seeds=None):
    """Run production detail reconciliation without coupling it to HTTP or files."""
    restart = record_listing_checks(state, leagues, complete, now)
    success = state.setdefault("success", {})
    # Capture actual observed IDs before adding fallbacks for historical details.
    observed = set(discovered)
    seeds = dict(discovered)
    for event_id, seed in (extra_seeds or {}).items():
        seeds.setdefault(event_id, seed)
    for event_id, old in old_events.items():
        seeds.setdefault(event_id, seed_for(event_id, old))
    events = []
    queried = skipped = 0
    for event_id, seed in sorted(seeds.items(), key=lambda pair: int(pair[0])):
        old = old_events.get(event_id)
        league = (old or seed).get("league")
        listed = event_id in observed
        complete_league = league in complete and seed.get("league") == league
        if not needs_detail(old, now, success.get(event_id), event_id in priority, listed):
            events.append(dict(old))
            skipped += 1
            continue
        queried += 1
        detail_ok = False
        try:
            item = parse_detail(seed, old)
            success[event_id] = item["checked_at"]
            detail_ok = True
        except Exception as exc:
            print(f"警告：活動 {event_id} 詳情抓取失敗：{exc}")
            if not old:
                continue
            item = dict(old)
        apply_listing_status(item, old, listed=listed, complete=complete_league,
                             detail_ok=detail_ok, restart=league in restart,
                             now=now, missing_days=missing_days)
        events.append(item)
        pause()
    return events, queried, skipped
