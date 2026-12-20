#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Fetch public TCG Meister standings without changing official Pokémon Asia results."""
import argparse
import json
import os
import re
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urlencode, urlparse, parse_qs

import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent
SOURCES = ROOT / "data" / "preliminary_sources.json"
OUTPUT = ROOT / "data" / "preliminary_results.json"
TOURNAMENTS = ROOT / "data" / "tournaments.json"
BASE = "https://tcg.sfc-jpn.jp/tourround.asp"
ID_RE = re.compile(r"\btw\d{6,12}\b", re.I)
PAGE_RE = re.compile(r"\bPage=(\d+)", re.I)
RANK_RE = re.compile(r"^\d+$")
USER_AGENT = "Mozilla/5.0 (compatible; PTCG-Ranking-Standings/2.4; +https://guoer11.github.io/ptcg-ranking/)"


def read_json(path, fallback=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else fallback


def save_json(path, payload):
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def ranking_url(tid, page=1, round_no=9999999):
    if not isinstance(round_no, int) or (round_no != 9999999 and not 1 <= round_no <= 40):
        raise ValueError("Invalid standings round")
    query = urlencode({"tid": tid, "kno": round_no, "Page": page, "Sort": "Number", "Order": "", "znt": 1})
    return f"{BASE}?{query}"


def get_page(session, tid, page, round_no=9999999):
    url = ranking_url(tid, page, round_no)
    response = session.get(url, timeout=(10, 25), allow_redirects=True)
    response.raise_for_status()
    if response.url.split("?")[0].lower() != BASE:
        raise ValueError(f"Unexpected official redirect: {response.url}")
    if len(response.content) > 2_000_000:
        raise ValueError("Official ranking page is too large")
    if re.search(r"shift[_-]?jis|windows-31j|cp932", response.headers.get("content-type", ""), re.I):
        response.encoding = "shift_jis"
    elif re.search(rb"charset\s*=\s*['\"]?(?:shift[_-]?jis|windows-31j|cp932)", response.content[:3000], re.I):
        response.encoding = "shift_jis"
    else:
        response.encoding = "utf-8"
    return response.text


def parse_standings(raw):
    soup = BeautifulSoup(raw, "html.parser")
    rows = []
    has_rank_header = False
    for tr in soup.select("tr"):
        cells = [cell.get_text(" ", strip=True).replace("\xa0", " ").strip() for cell in tr.find_all(["td", "th"], recursive=False)]
        if any(re.sub(r"\s+", "", c).lower() == "rank" for c in cells):
            has_rank_header = True
        if not cells or not RANK_RE.fullmatch(cells[0]):
            continue
        match = None
        for cell in cells[1:]:
            match = ID_RE.search(cell)
            if match:
                break
        if match:
            rows.append({"player_id": match.group(0).lower(), "rank": int(cells[0])})
    return rows, has_rank_header


def fetch_standings(session, tid, round_no=9999999):
    first = get_page(session, tid, 1, round_no)
    if round_no != 9999999:
        # Only trust a known, explicitly confirmed last Swiss round. A random
        # interim table must never be treated as completed event standings.
        heading = BeautifulSoup(first, "html.parser").get_text(" ", strip=True)
        if not re.search(rf"End\s+of\s+Round\s+{round_no}\s+interim\s+result", heading, re.I):
            raise ValueError("Configured last-round ranking heading was not found")
    raw_pages = [first]
    page_links = [int(m) for m in PAGE_RE.findall(first)]
    total_pages = max([1] + page_links)
    if total_pages > 100:
        raise ValueError("Official ranking has more than 100 pages")
    for page in range(2, total_pages + 1):
        raw_pages.append(get_page(session, tid, page, round_no))
    rows = []
    for raw in raw_pages:
        entries, header = parse_standings(raw)
        if not header:
            raise ValueError("Official ranking header not found; not a published ranking")
        if not entries:
            raise ValueError("Official ranking page has no players")
        if max([1] + [int(n) for n in PAGE_RE.findall(raw)]) > total_pages:
            raise ValueError("Official page count changed while fetching")
        rows.extend(entries)
    ids = [row["player_id"] for row in rows]
    ranks = [row["rank"] for row in rows]
    if len(rows) < 9 or len(set(ids)) != len(ids) or len(set(ranks)) != len(ranks):
        raise ValueError("Incomplete or duplicate official ranking")
    # This site publishes unique sequential ranks. Fail closed rather than using a partial field size.
    if sorted(ranks) != list(range(1, len(rows) + 1)):
        raise ValueError("Ranking is not contiguous; participant count is unverified")
    return sorted(rows, key=lambda r: r["rank"])


def fetch_configured_standings(session, tid, source):
    """Prefer official final URL, fallback only if this TID's last Round was confirmed."""
    try:
        return fetch_standings(session, tid), ranking_url(tid)
    except (requests.RequestException, ValueError):
        last_round = source.get("confirmed_last_round")
        if type(last_round) is not int or not 1 <= last_round <= 40:
            raise
        standings = fetch_standings(session, tid, last_round)
        return standings, ranking_url(tid, round_no=last_round)


def verify_archived_standings(entry, event, tid):
    """Only completed archived match results can feed a provisional ranking.

    Always validate event identity, round source, sequential ranks and PTCG IDs.
    An unconfirmed intermediate leaderboard must never earn LP.
    """
    raw = entry.get("standings")
    if raw is None:
        return None
    group = event.get("group")
    if event.get("league") != "Ultra" or group not in ("Junior", "Senior"):
        raise ValueError("Archived auto-import is limited to Junior/Senior Ultra")
    if entry.get("group", "Junior") != group:
        raise ValueError("Archived group does not match official event")
    if not isinstance(raw, list) or not 9 <= len(raw) <= 1024:
        raise ValueError("Archived standings participant count is invalid")
    status = entry.get("source_status")
    if status not in ("official_final", "completed_last_round"):
        raise ValueError("Archived standings are not confirmed final")
    source_url = str(entry.get("source_url", ""))
    url = urlparse(source_url)
    query = parse_qs(url.query)
    if (url.scheme != "https" or url.netloc != "tcg.sfc-jpn.jp"
            or url.path != "/tourround.asp"
            or query.get("tid") != [tid] or query.get("znt") != ["1"]):
        raise ValueError("Archived rankings do not match this TID")
    kno = query.get("kno", [""])[0]
    if status == "official_final" and kno != "9999999":
        raise ValueError("Official final ranking path mismatch")
    if status == "completed_last_round":
        round_no = entry.get("expected_rounds")
        if type(round_no) is not int or not 1 <= round_no <= 40 or kno != str(round_no):
            raise ValueError("Last-round finish not verified")
    players = []
    seen = set()
    for pair in raw:
        if not isinstance(pair, list) or len(pair) != 2:
            raise ValueError("Malformed archived player row")
        player_id, rank = pair
        if (not isinstance(player_id, str) or not ID_RE.fullmatch(player_id)
                or player_id.lower() in seen or type(rank) is not int):
            raise ValueError("Invalid or duplicate archived player ID")
        seen.add(player_id.lower())
        players.append({"player_id": player_id.lower(), "rank": rank})
    if sorted(row["rank"] for row in players) != list(range(1, len(players) + 1)):
        raise ValueError("Archived rankings are missing or duplicated")
    return sorted(players, key=lambda row: row["rank"])


def lp_score(league, participants, rank):
    if league == "Ultra":
        if not (1 <= participants <= 1024 and 1 <= rank <= participants):
            return None
        bands = [(1, 1, 100), (2, 2, 75), (3, 4, 50), (5, 8, 25), (9, 16, 20)]
        if participants >= 65:
            bands.append((17, 32, 15))
        if participants >= 129:
            bands.append((33, 64, 10))
        if participants >= 257:
            bands.append((65, 128, 8))
        if participants >= 513:
            bands.append((129, 256, 6))
    elif league == "Premier":
        if not (1 <= participants and 1 <= rank <= participants):
            return None
        bands = [(1, 1, 150), (2, 2, 100), (3, 4, 75), (5, 8, 50),
                 (9, 16, 25), (17, 32, 15), (33, 64, 10), (65, 128, 5)]
    else:
        return None
    return next((value for start, end, value in bands if start <= rank <= end), 0)


def sync():
    parser = argparse.ArgumentParser()
    parser.add_argument("--event-id", help="Optional official event ID to register after a live pairing event")
    parser.add_argument("--tid", help="TCG Meister tournament ID for the official event")
    parser.add_argument("--auto-sources-json", default="", help="Verified matches from trusted Supabase cron")
    args = parser.parse_args()
    if bool(args.event_id) != bool(args.tid):
        parser.error("--event-id and --tid must be provided together")
    config = read_json(SOURCES, {"version": 1, "sources": []})
    events = {str(event["event_id"]): event for event in read_json(TOURNAMENTS)["events"]}
    added_sources = False
    archived_by_event = {}
    if args.auto_sources_json:
        if args.event_id or args.tid:
            parser.error("automatic sources cannot be combined with manual source input")
        incoming = json.loads(args.auto_sources_json)
        if not isinstance(incoming, list) or len(incoming) > 25:
            parser.error("automatic sources must be an array with at most 25 entries")
        for entry in incoming:
            if not isinstance(entry, dict):
                parser.error("automatic source must be a record")
            event_id, tid = str(entry.get("event_id", "")), str(entry.get("tid", ""))
            if not re.fullmatch(r"\d{1,12}", event_id) or not re.fullmatch(r"\d{1,12}", tid):
                parser.error("invalid automatic event ID or TID")
            event = events.get(event_id)
            if (not event or not ((event.get("group") == "Junior" and event.get("league") in ("Ultra", "Premier"))
                    or (event.get("group") == "Senior" and event.get("league") == "Ultra" and entry.get("standings") is not None))
                    or "waiting list" in str(event.get("title", "")).lower()
                    or "候補" in str(event.get("title", ""))
                    or event.get("results")):
                print(f"Skipping unverified event {event_id}")
                continue
            collision = next((x for x in config["sources"] if str(x.get("tid")) == tid
                              and str(x.get("event_id")) != event_id), None)
            match = next((x for x in config["sources"] if str(x.get("event_id")) == event_id), None)
            if collision or (match and str(match.get("tid")) != tid):
                print(f"Skipping conflicting mapping for event {event_id}")
                continue
            if entry.get("standings") is not None:
                try:
                    standings = verify_archived_standings(entry, event, tid)
                except ValueError as error:
                    print(f"Skipping unsafe archive for {event_id}: {error}")
                    continue
                archived_by_event[event_id] = {
                    "standings": standings,
                    "source_url": str(entry["source_url"]),
                    "tid": tid
                }
            if not match:
                config["sources"].append({"event_id": event_id, "tid": tid,
                                         "league": event["league"], "group": event["group"],
                                         "ranking_type": "preliminary" if event["league"] == "Ultra" else "final"})
                added_sources = True
                print(f"Auto-registered event {event_id} -> TID {tid}")

    if args.event_id:
        if not (args.event_id.isdigit() and re.fullmatch(r"\d{1,12}", args.tid)):
            parser.error("Invalid official event ID or TID")
        event = events.get(args.event_id)
        if not event or not ((event.get("group") == "Junior" and event.get("league") in ("Ultra", "Premier")) or (event.get("group") == "Senior" and event.get("league") == "Ultra")):
            parser.error("Event must be Junior Ultra/Premier or Senior Ultra")
        match = next((row for row in config["sources"] if row["event_id"] == args.event_id), None)
        if match:
            match["tid"] = args.tid
        else:
            config["sources"].append({"event_id": args.event_id, "tid": args.tid,
                                     "league": event["league"], "group": event["group"],
                                     "ranking_type": "preliminary" if event["league"] == "Ultra" else "final"})
    old = read_json(OUTPUT, {"version": 1, "updated_at": None, "events": {}})
    new_events = dict(old.get("events", {}))
    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT, "Accept": "text/html",
                            "Cache-Control": "no-cache"})
    changed = False
    attempted = 0
    for source in config["sources"]:
        event_id = str(source["event_id"])
        event = events.get(event_id)
        tid = str(source.get("tid") or "").strip()
        if not tid:
            continue
        if not event or event.get("league") != source["league"] or event.get("group") != source["group"]:
            raise ValueError(f"Event {event_id} does not match the mapped league/group")
        if event.get("results"):
            print(f"Event {event_id}: Pokémon Asia official result already exists; retained as priority")
            continue
        attempted += 1
        archived = archived_by_event.get(event_id)
        try:
            if archived and archived["tid"] == tid:
                standings, standings_url = archived["standings"], archived["source_url"]
                print(f"Event {event_id}: using completed Supabase match archive; no official re-fetch")
            else:
                standings, standings_url = fetch_configured_standings(session, tid, source)
        except (requests.RequestException, ValueError) as error:
            # An unavailable or incomplete official result must never wipe saved scores.
            print(f"Event {event_id}: official standings unavailable; retain previous data ({error})")
            continue
        participants = len(standings)
        ranking_type = source["ranking_type"]
        if ranking_type not in ("preliminary", "final"):
            raise ValueError("Invalid ranking_type")
        if event["league"] == "Ultra" and ranking_type != "preliminary":
            raise ValueError("Ultra top 8 requires separate final validation")
        if event["league"] == "Premier" and ranking_type != "final":
            raise ValueError("Premier requires confirmed final standings")
        for row in standings:
            if ranking_type == "preliminary" and row["rank"] <= 8:
                row["points"] = None
                row["status"] = "pending-final"
            else:
                row["points"] = lp_score(event["league"], participants, row["rank"])
                row["status"] = "estimated" if row["points"] is not None else "unverified"
        current = {"event_id": event_id, "tid": tid, "league": event["league"],
                   "group": event["group"], "date": event["date"],
                   "ranking_type": ranking_type, "participants": participants,
                   "source_url": standings_url, "standings": standings}
        if new_events.get(event_id) != current:
            new_events[event_id] = current
            changed = True
        print(f"Event {event_id}: {participants} official ranking rows, top8 pending={ranking_type == 'preliminary'}")
    if not attempted and not args.event_id:
        print("No pending official preliminary sources; nothing to fetch")
    if changed:
        save_json(OUTPUT, {"version": 1,
                           "updated_at": datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds"),
                           "events": new_events})
    if args.event_id or added_sources:
        save_json(SOURCES, config)
    print(f"Changes: {changed}; sources registered: {len(config['sources'])}")


if __name__ == "__main__":
    sync()
