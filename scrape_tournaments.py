#!/usr/bin/env python3
# -*- coding: utf-8 -*-

"""抓取 Pokémon Asia 台灣聯盟賽事與已公開活動結果。

用途：
- 自動發現 2026-27 Great / Ultra / Premier / Master Ball League 活動。
- 比賽結束後持續檢查官方活動頁，若出現公開成績則一併保存。
- 輸出 data/tournaments.json，供賽事資訊頁與後續積分核算使用。

注意：本站計算僅供整理；官方排行榜仍是最終依據。
"""

from __future__ import annotations

import json
import re
import time
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urljoin, urlparse
from zoneinfo import ZoneInfo

import requests
from bs4 import BeautifulSoup

BASE_URL = "https://asia.pokemon-card.com"
SEARCH_URL = f"{BASE_URL}/tw/event-search/search/"
DATA_FILE = Path("data/tournaments.json")
RECHECK_FILE = Path("data/tournament_recheck_state.json")
TAIPEI = ZoneInfo("Asia/Taipei")
SEASON = "2026-27"
SEASON_START = "2026-09-01"
SEASON_END = "2027-07-31"

# Pokémon Asia 台灣活動搜尋頁目前的「聯盟集點活動」篩選：
# 5 = Great、6 = Ultra、7 = Premier、8 = Master。
# discovery 直接信任官方篩選類型，不再只靠活動標題的英文名稱判斷，
# 因為 Ultra Ball 的官方標題目前使用中文「臺灣高級球聯盟賽」。
CSP_LEAGUES = {
    5: "Great",
    6: "Ultra",
    7: "Premier",
    8: "Master",
}
MAX_PAGES_PER_CSP = 80
REQUEST_DELAY = 0.12
OFFICIAL_MISSING_DAYS = 3

LEAGUE_ALIASES = {
    "Great": ("Great Ball League", "臺灣超級球聯盟賽", "台湾超级球联盟赛"),
    "Ultra": ("Ultra Ball League", "臺灣高級球聯盟賽", "台湾高级球联盟赛", "高級球聯盟賽"),
    "Premier": ("Premier Ball League", "臺灣紀念球聯盟賽", "台湾纪念球联盟赛", "紀念球聯盟賽"),
    "Master": ("Master Ball League", "臺灣大師球聯盟賽", "台湾大师球联盟赛", "大師球聯盟賽"),
}

GROUP_KEYWORDS = {
    "Junior": ("Junior", "孩童組"),
    "Senior": ("Senior", "少年組"),
    "Master": ("Masters", "Master Division", "大師組"),
    "Open": ("Open", "全年齡組"),
}


def make_session() -> requests.Session:
    session = requests.Session()
    session.headers.update(
        {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/151.0.0.0 Safari/537.36"
            ),
            "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
        }
    )
    return session


def clean(text: str | None) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def classify_league(text: str) -> str | None:
    lowered = clean(text).lower()
    for league, aliases in LEAGUE_ALIASES.items():
        if any(alias.lower() in lowered for alias in aliases):
            return league
    return None


def classify_group(text: str) -> str:
    lowered = clean(text).lower()
    for group, keywords in GROUP_KEYWORDS.items():
        if any(keyword.lower() in lowered for keyword in keywords):
            return group
    return "Open"


def event_id_from_href(href: str) -> str | None:
    match = re.search(r"/tw/event-search/(\d+)/?$", urlparse(href).path)
    return match.group(1) if match else None


def search_page(session: requests.Session, csp_id: int, page_no: int) -> BeautifulSoup:
    params = {"csps[]": str(csp_id), "keyword": "", "pageNo": str(page_no),
              "startDate": datetime.strptime(SEASON_START, "%Y-%m-%d").strftime("%m-%d-%Y")}
    response = session.get(SEARCH_URL, params=params, timeout=30)
    response.raise_for_status()
    return BeautifulSoup(response.text, "html.parser")


def discover_for_csp(session: requests.Session, csp_id: int, league: str) -> dict[str, dict]:
    found: dict[str, dict] = {}
    seen_page_ids: set[tuple[str, ...]] = set()

    for page_no in range(1, MAX_PAGES_PER_CSP + 1):
        soup = search_page(session, csp_id, page_no)
        page_items: dict[str, dict] = {}

        for anchor in soup.find_all("a", href=True):
            href = urljoin(BASE_URL, anchor.get("href"))
            event_id = event_id_from_href(href)
            if not event_id:
                continue

            text = clean(anchor.get_text(" ", strip=True))
            if SEASON not in text:
                continue

            # 官方 csp[] 已限定聯盟種類，所以用篩選本身作為主要依據。
            # 若標題中可辨識出聯盟且與篩選不同，則略過，避免混入異常項目。
            title_league = classify_league(text)
            if title_league and title_league != league:
                continue

            page_items[event_id] = {
                "event_id": event_id,
                "url": href,
                "search_text": text,
                "league": league,
                "group": classify_group(text),
            }

        signature = tuple(sorted(page_items))
        if not signature or signature in seen_page_ids:
            break
        seen_page_ids.add(signature)
        found.update(page_items)
        time.sleep(REQUEST_DELAY)

    return found


def discover_events(session: requests.Session) -> dict[str, dict]:
    found: dict[str, dict] = {}
    counts: dict[str, int] = {}

    for csp_id, league in CSP_LEAGUES.items():
        try:
            items = discover_for_csp(session, csp_id, league)
            found.update(items)
            counts[league] = len(items)
        except Exception as exc:
            counts[league] = 0
            print(f"警告：{league}（csps[]={csp_id}）搜尋失敗：{exc}")

    print(
        f"發現 {len(found)} 個 {SEASON} 聯盟賽事候選："
        + "、".join(f"{league} {counts.get(league, 0)}" for league in ("Great", "Ultra", "Premier", "Master"))
    )
    return found


def value_after_label(soup: BeautifulSoup, label: str) -> str | None:
    # 優先讀真正的資料表列，避免先命中頁首導覽的「會場 / 報名」。
    for row in soup.find_all("tr"):
        cells = row.find_all(["th", "td"], recursive=False)
        if len(cells) < 2:
            continue
        if clean(cells[0].get_text(" ", strip=True)) != label:
            continue
        value = clean(cells[1].get_text(" ", strip=True))
        if value and value != label:
            return value

    # dt/dd 結構。
    for term in soup.find_all("dt"):
        if clean(term.get_text(" ", strip=True)) != label:
            continue
        sibling = term.find_next_sibling("dd")
        if sibling:
            value = clean(sibling.get_text(" ", strip=True))
            if value:
                return value

    # 最後備援：逐一檢查所有同名文字節點，而不是只取第一個導覽連結。
    rejected = {"活動概要", "會場", "報名", "事前報名", "主辦方情報", "基本情報"}
    for node in soup.find_all(string=lambda value: value and clean(value) == label):
        parent = node.parent
        if not parent:
            continue
        if parent.name in {"th", "td", "dt"}:
            sibling = parent.find_next_sibling()
            if sibling:
                value = clean(sibling.get_text(" ", strip=True))
                if value and value not in rejected and value != label:
                    return value
        for candidate in parent.find_all_next(limit=10):
            value = clean(candidate.get_text(" ", strip=True))
            if not value or value == label or value in rejected:
                continue
            if len(value) <= 160:
                return value
    return None


def parse_event_datetime(text: str) -> tuple[str | None, str | None]:
    match = re.search(
        r"(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})",
        text,
    )
    if not match:
        return None, None
    year, month, day, start, end = match.groups()
    return f"{year}-{int(month):02d}-{int(day):02d}", f"{start}-{end}"


def number(text: str | None) -> int | None:
    match = re.search(r"-?\d[\d,]*", text or "")
    return int(match.group(0).replace(",", "")) if match else None


def parse_result_table(soup: BeautifulSoup) -> list[dict]:
    results: list[dict] = []

    for table in soup.find_all("table"):
        headers = [clean(cell.get_text(" ", strip=True)) for cell in table.find_all(["th", "td"], limit=12)]
        header_text = " ".join(headers)
        if "排名" not in header_text or not any(token in header_text for token in ("用戶名", "玩家", "PTCG")):
            continue

        head_cells = table.find("tr")
        header_names = (
            [clean(cell.get_text(" ", strip=True)) for cell in head_cells.find_all(["th", "td"])]
            if head_cells
            else []
        )

        def column_index(*needles: str) -> int | None:
            for index, header in enumerate(header_names):
                if any(needle in header for needle in needles):
                    return index
            return None

        rank_i = column_index("排名")
        point_i = column_index("得分", "點數", "積分")
        name_i = column_index("用戶名", "玩家")
        id_i = column_index("PTCG")
        region_i = column_index("區域", "地區")

        for row in table.find_all("tr")[1:]:
            cells = [clean(cell.get_text(" ", strip=True)) for cell in row.find_all(["td", "th"])]
            if not cells:
                continue
            joined = " ".join(cells)
            player_id_match = re.search(r"\btw\d+\b", joined, flags=re.I)
            if not player_id_match:
                continue

            player_id = player_id_match.group(0).lower()
            rank = number(cells[rank_i]) if rank_i is not None and rank_i < len(cells) else number(cells[0])
            points = number(cells[point_i]) if point_i is not None and point_i < len(cells) else None
            if points is None:
                point_match = re.search(r"(\d[\d,]*)\s*pt", joined, flags=re.I)
                points = int(point_match.group(1).replace(",", "")) if point_match else None

            name = cells[name_i] if name_i is not None and name_i < len(cells) else ""
            region = cells[region_i] if region_i is not None and region_i < len(cells) else ""
            if not name and id_i is not None and id_i > 0 and id_i - 1 < len(cells):
                name = cells[id_i - 1]

            results.append(
                {
                    "rank": rank,
                    "points": points,
                    "name": name,
                    "player_id": player_id,
                    "region": region,
                }
            )

        if results:
            break

    if not results:
        for row in soup.select(".tableRow"):
            text = clean(row.get_text(" ", strip=True))
            id_match = re.search(r"\btw\d+\b", text, flags=re.I)
            point_match = re.search(r"(\d[\d,]*)\s*pt", text, flags=re.I)
            if not id_match or not point_match:
                continue
            cells = [clean(child.get_text(" ", strip=True)) for child in row.find_all(recursive=False)]
            results.append(
                {
                    "rank": number(cells[0] if cells else text),
                    "points": int(point_match.group(1).replace(",", "")),
                    "name": cells[1] if len(cells) > 1 else "",
                    "player_id": id_match.group(0).lower(),
                    "region": cells[3] if len(cells) > 3 else "",
                }
            )

    unique: list[dict] = []
    seen: set[str] = set()
    for item in results:
        key = item.get("player_id") or f"{item.get('rank')}:{item.get('name')}"
        if key in seen:
            continue
        seen.add(key)
        unique.append(item)
    unique.sort(key=lambda item: (item.get("rank") is None, item.get("rank") or 999999))
    return unique


def parse_event_detail(session: requests.Session, seed: dict, old: dict | None = None) -> dict:
    response = session.get(seed["url"], timeout=30)
    response.raise_for_status()
    soup = BeautifulSoup(response.text, "html.parser")
    page_text = clean(soup.get_text(" ", strip=True))

    title_node = soup.find("h1")
    title = clean(title_node.get_text(" ", strip=True)) if title_node else seed.get("search_text", "")
    league = classify_league(title) or seed.get("league")
    group = classify_group(f"{title} {seed.get('search_text', '')}")
    date, event_time = parse_event_datetime(page_text)

    venue = value_after_label(soup, "會場")
    address = value_after_label(soup, "地址")
    capacity = number(value_after_label(soup, "人數限制"))
    region = ""
    for token in (
        "臺北市", "新北市", "桃園市", "臺中市", "臺南市", "高雄市", "新竹縣", "苗栗縣", "彰化縣",
        "南投縣", "雲林縣", "嘉義縣", "屏東縣", "宜蘭縣", "花蓮縣", "臺東縣", "澎湖縣", "金門縣",
        "連江縣", "基隆市", "新竹市", "嘉義市",
    ):
        if token in page_text:
            region = token
            break

    if not title_node or not classify_league(title) or not date or not venue:
        raise ValueError("活動詳情結構不完整，保留原資料")
    results = parse_result_table(soup)
    checked_at = datetime.now(TAIPEI).isoformat(timespec="seconds")
    old = old or {}

    item = {
        "event_id": seed["event_id"],
        "season": SEASON,
        "league": league,
        "group": group,
        "title": title,
        "date": date or old.get("date"),
        "time": event_time or old.get("time"),
        "venue": venue or old.get("venue") or "",
        "region": region or old.get("region") or "",
        "address": address or old.get("address") or "",
        "capacity": capacity if capacity is not None else old.get("capacity"),
        "url": seed["url"],
        "results": results if results else old.get("results", []),
        "result_count": len(results if results else old.get("results", [])),
        "discovered_at": old.get("discovered_at") or checked_at,
        "checked_at": checked_at,
    }
    from audit_tournament_points import track_result_state
    has_section = any(clean(n.get_text(" ", strip=True)) == "活動結果"
                      for n in soup.find_all(["a", "h2", "h3", "h4"]))
    track_result_state(item, old, results, has_section, checked_at)
    return item


def load_existing() -> dict:
    if not DATA_FILE.exists():
        return {"season": SEASON, "updated_at": None, "events": []}
    try:
        return json.loads(DATA_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {"season": SEASON, "updated_at": None, "events": []}


def priority_event_ids(payload: dict) -> set[str]:
    """Recheck all known events of players with unequal official and computed LP."""
    from audit_tournament_points import official_scores, scores, RANKING
    try:
        ranking = json.loads(RANKING.read_text(encoding="utf-8"))
        if ranking.get("season") != SEASON or payload.get("season") != SEASON:
            return set()
        events = payload.get("events", [])
        calculated = scores(events)
        mismatched = {pid for pid, (_, pts) in official_scores(ranking).items()
                      if calculated.get(pid, 0) != pts}
        return {str(e["event_id"]) for e in events if e.get("event_id")
                and any(str(r.get("player_id") or "").lower() in mismatched
                        for r in e.get("results", []) + e.get("archived_results", []))}
    except (OSError, ValueError, KeyError, TypeError) as exc:
        print(f"警告：積分差異清單無法取得：{exc}；本次完整回查")
        return {str(e["event_id"]) for e in payload.get("events", []) if e.get("event_id")}


def load_recheck_state() -> dict:
    try:
        data = json.loads(RECHECK_FILE.read_text(encoding="utf-8"))
        if data.get("season") == SEASON and isinstance(data.get("success"), dict):
            return data["success"]
    except (OSError, ValueError, TypeError):
        pass
    return {}


def needs_detail(old: dict | None, now: datetime, last_success: str | None,
                 priority: bool = False, listed_now: bool = True) -> bool:
    if (not old or priority or not old.get("results")
            or old.get("results_status") not in (None, "", "published")
            or old.get("official_status") not in (None, "", "active")
            or old.get("official_missing_since") or old.get("results_missing_since")):
        return True
    try:
        age = (now.date() - datetime.fromisoformat(old["date"]).date()).days
        last = datetime.fromisoformat(last_success or "")
        if last.tzinfo is None or last > now:
            return True
        last_date = last.astimezone(TAIPEI).date()
    except (KeyError, TypeError, ValueError):
        return True
    if age <= 7:
        return True
    # A disappearing old listing is normal; never discard history based on it.
    # A verified success is required every calendar day or rolling seven days.
    return (now.date() - last_date).days >= (1 if age <= 60 else 7)


def main() -> int:
    session = make_session()
    old_payload = load_existing()
    old_events = {
        str(item.get("event_id")): item
        for item in old_payload.get("events", [])
        if item.get("event_id")
    }

    discovered = discover_events(session)
    if SEASON == "2026-27":
        discovered.setdefault("69713", {"event_id": "69713", "url": f"{BASE_URL}/tw/event-search/69713/",
                                        "search_text": "2026-27 Taiwan Great Ball League Season 1",
                                        "league": "Great", "group": "Open"})
    discovered_ids = set(discovered)
    now_dt = datetime.now(TAIPEI)
    success = load_recheck_state()
    priority = priority_event_ids(old_payload)
    queried = skipped = 0

    # 舊資料保留，避免官方搜尋頁短暫異常時整批消失；但記錄是否已從官方清單消失。
    for event_id, old in old_events.items():
        if event_id not in discovered:
            discovered[event_id] = {
                "event_id": event_id,
                "url": old.get("url") or f"{BASE_URL}/tw/event-search/{event_id}/",
                "search_text": old.get("title", ""),
                "league": old.get("league"),
                "group": old.get("group", "Open"),
            }

    events: list[dict] = []
    for index, (event_id, seed) in enumerate(sorted(discovered.items(), key=lambda pair: int(pair[0]))):
        old = old_events.get(event_id)
        listed_now = event_id in discovered_ids
        if not needs_detail(old, now_dt, success.get(event_id), event_id in priority, listed_now):
            events.append(dict(old))
            skipped += 1
            continue
        queried += 1
        try:
            item = parse_event_detail(session, seed, old)
            # Only successful, structurally valid responses satisfy the recheck interval.
            success[event_id] = item["checked_at"]
            # 官方清單與詳情頁都恢復正常時，立即清除下架狀態。
            if listed_now:
                item["official_status"] = "active"
                item.pop("official_missing_since", None)
                item.pop("official_missing_checks", None)
        except requests.HTTPError as exc:
            status_code = exc.response.status_code if exc.response is not None else None
            print(f"警告：活動 {event_id} 詳情抓取失敗：{exc}")
            if old:
                item = dict(old)
                if status_code in (404, 410) or not listed_now:
                    missing_since = old.get("official_missing_since") or now_dt.isoformat(timespec="seconds")
                    try:
                        missing_dt = datetime.fromisoformat(missing_since)
                    except ValueError:
                        missing_dt = now_dt
                        missing_since = now_dt.isoformat(timespec="seconds")
                    item["official_missing_since"] = missing_since
                    item["official_missing_checks"] = int(old.get("official_missing_checks") or 0) + 1
                    item["official_status"] = (
                        "removed"
                        if now_dt - missing_dt >= timedelta(days=OFFICIAL_MISSING_DAYS)
                        else "unavailable"
                    )
                    item["checked_at"] = now_dt.isoformat(timespec="seconds")
            else:
                continue
        except Exception as exc:
            print(f"警告：活動 {event_id} 詳情抓取失敗：{exc}")
            if old:
                item = dict(old)
            else:
                continue

        # 若活動已從官方搜尋清單消失，即使舊網址仍回 200，也視為待確認；
        # 連續滿 3 天後標記官方已下架，但永遠保留歷史資料。
        if old and not listed_now and item.get("official_status") not in ("unavailable", "removed"):
            missing_since = old.get("official_missing_since") or now_dt.isoformat(timespec="seconds")
            try:
                missing_dt = datetime.fromisoformat(missing_since)
            except ValueError:
                missing_dt = now_dt
                missing_since = now_dt.isoformat(timespec="seconds")
            item["official_missing_since"] = missing_since
            item["official_missing_checks"] = int(old.get("official_missing_checks") or 0) + 1
            item["official_status"] = (
                "removed"
                if now_dt - missing_dt >= timedelta(days=OFFICIAL_MISSING_DAYS)
                else "unavailable"
            )

        # 已經舉行的活動不套用「官方頁面無法確認 / 已下架」狀態。
        # 官方可能會移除舊活動頁，但仍需保留「等待官方成績 / 已有官方成績」流程。
        event_date = str(item.get("date") or "")[:10]
        today = now_dt.date().isoformat()
        if event_date and event_date < today:
            item["official_status"] = "active"
            item.pop("official_missing_since", None)
            item.pop("official_missing_checks", None)

        if item.get("season") != SEASON or item.get("league") not in CSP_LEAGUES.values():
            continue
        if item.get("date") and not (SEASON_START <= item["date"] <= SEASON_END):
            continue
        events.append(item)
        if index < len(discovered) - 1:
            time.sleep(REQUEST_DELAY)

    events.sort(
        key=lambda item: (
            item.get("date") or "9999-99-99",
            item.get("league") or "",
            item.get("group") or "",
            int(item.get("event_id") or 0),
        )
    )
    now = datetime.now(TAIPEI).isoformat(timespec="seconds")
    payload = {
        "season": SEASON,
        "updated_at": now,
        "source": "https://asia.pokemon-card.com/tw/event-search/list/",
        "authority_note": "本資料供賽事整理與積分核算輔助；正式積分與排名以 Pokémon Asia 官方排行榜為準。",
        "schedule": ["00:01", "12:01", "17:01"],
        "events": events,
    }

    # Keep successful check times separate from public tournament content.
    retained = {str(e["event_id"]) for e in events}
    RECHECK_FILE.parent.mkdir(parents=True, exist_ok=True)
    RECHECK_FILE.write_text(json.dumps({"season": SEASON, "success": {
        k: v for k, v in sorted(success.items()) if k in retained
    }}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"分級回查：詳情 {queried} 場，沿用 {skipped} 場，積分異常優先 {len(priority)} 場。")

    # updated_at/checked_at 不應造成每次都 commit。先比較實質內容。
    def comparable(data: dict) -> dict:
        clone = json.loads(json.dumps(data, ensure_ascii=False))
        clone.pop("updated_at", None)
        for item in clone.get("events", []):
            item.pop("checked_at", None)
        return clone

    if comparable(old_payload) == comparable(payload):
        print("賽事資料無實質變更，不改寫檔案。")
        return 0

    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    DATA_FILE.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"賽事資料已更新：{len(events)} 場；"
        f"{sum(len(item.get('results', [])) for item in events)} 筆成績。"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
