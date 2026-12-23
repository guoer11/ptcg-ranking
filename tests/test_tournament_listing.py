import copy
import re
import unittest
from datetime import datetime, timedelta
from urllib.parse import urlparse

import requests
from bs4 import BeautifulSoup

from tournament_listing import (
    TAIPEI, maintenance_hold, collect_pages, read_listing_items,
    reconcile_events, comparable_payload, has_public_change,
)

BASE = "https://asia.pokemon-card.com"
LEAGUES = ("Great", "Ultra", "Premier", "Master")
START = datetime(2026, 12, 23, 12, 1, tzinfo=TAIPEI)
FUTURE = "2027-02-01"


def html(page, pages, total, ids, league="Great"):
    links = "".join(f'<a href="/tw/event-search/{i}/">2026-27 Taiwan {league} Ball League</a>' for i in ids)
    return f'<div>搜尋結果 <b>{total}</b> 個</div><div>第{page}頁 /共{pages}頁</div>{links}'


def read(soup, league):
    def eid(href):
        match = re.fullmatch(r"/tw/event-search/(\d+)/?", urlparse(href).path)
        return match.group(1) if match else None
    return read_listing_items(soup, base_url=BASE, season="2026-27", league=league,
                              event_id_from_href=eid, clean=lambda s: " ".join(s.split()),
                              classify_league=lambda s: next((l for l in LEAGUES if f" {l} Ball" in s), None),
                              classify_group=lambda s: "Open")


def listing(pages, league="Great", cap=80):
    def fetch(n):
        response = requests.Response()
        val = pages[n - 1]
        response.status_code = val if isinstance(val, int) else 200
        response.url = BASE + "/tw/event-search/search/"
        response._content = (val if isinstance(val, str) else "unavailable").encode()
        response.encoding = "utf-8"
        response.raise_for_status()
        return BeautifulSoup(response.text, "html.parser")
    return collect_pages(fetch, lambda soup: read(soup, league), cap)


def old_event(i, league="Great", **extra):
    return {"event_id": str(i), "league": league, "season": "2026-27", "date": FUTURE,
            "url": BASE + f"/tw/event-search/{i}/", "title": f"2026-27 {league}",
            "official_status": "active", "results": [{"player_id": "tw1", "points": 20}], **extra}


def run(old, state, now, *listings, detail_failure=()):
    observed, complete = {}, set()
    for league, pages in listings:
        items, ok, _ = listing(pages, league)
        observed.update(items)
        if ok:
            complete.add(league)
    def detail(seed, previous):
        if seed["event_id"] in detail_failure:
            raise requests.HTTPError("503")
        item = copy.deepcopy(previous or old_event(seed["event_id"], seed["league"]))
        # Match parse_event_detail: listing status is not returned by the detail parser.
        for key in ("official_status", "official_missing_since", "official_missing_checks"):
            item.pop(key, None)
        item["checked_at"] = now.isoformat()
        return item
    events, _, _ = reconcile_events(
        observed, complete, old, state, now, leagues=LEAGUES,
        needs_detail=lambda *args: True, parse_detail=detail, priority=set(), pause=lambda: None,
        seed_for=lambda eid, e: {"event_id": eid, "league": e["league"], "url": e["url"]}, missing_days=3)
    return {e["event_id"]: e for e in events}


class ListingSafetyTests(unittest.TestCase):
    def test_partial_page_survives_three_days_and_other_league_updates(self):
        old = {"1": old_event(1), "2": old_event(2)}
        state = {"last_complete_by_league": {"Great": (START - timedelta(days=1)).isoformat()}}
        before = state["last_complete_by_league"]["Great"]
        for day in range(4):
            now = START + timedelta(days=day)
            old = run(old, state, now, ("Great", [html(1, 2, 2, [1]), 503]),
                      ("Ultra", [html(1, 1, 1, [3], "Ultra")]))
            self.assertEqual(set(old), {"1", "2", "3"})
            for eid in ("1", "2"):
                self.assertEqual(old[eid]["official_status"], "active")
                self.assertNotIn("official_missing_since", old[eid])
                self.assertEqual(old[eid]["results"], [{"player_id": "tw1", "points": 20}])
            self.assertEqual(state["last_complete_by_league"]["Great"], before)
            self.assertEqual(state["last_complete_by_league"]["Ultra"], now.isoformat())
            self.assertEqual(state["success"]["2"], now.isoformat())
        found, complete, _ = listing([html(1, 2, 2, [1]), 503])
        self.assertEqual(set(found), {"1"})
        self.assertFalse(complete)

    def test_no_change_only_check_state(self):
        old = {"1": old_event(1), "2": old_event(2)}
        state = {}
        pages = [("Great", [html(1, 2, 2, [1]), html(2, 2, 2, [2])])]
        first = run(old, state, START, *pages)
        snapshot = copy.deepcopy(state)
        second = run(first, state, START + timedelta(hours=5), *pages)
        self.assertEqual(comparable_payload({"events": list(first.values())}),
                         comparable_payload({"events": list(second.values())}))
        self.assertFalse(has_public_change({"events": list(first.values())},
                                           {"events": list(second.values())}, {}, {}))
        self.assertNotEqual(snapshot["success"], state["success"])
        self.assertNotEqual(snapshot["last_complete_by_league"], state["last_complete_by_league"])

    def test_complete_absence_still_withdraws_after_three_days(self):
        old = {"1": old_event(1), "2": old_event(2)}
        state = {}
        for day in range(4):
            old = run(old, state, START + timedelta(days=day), ("Great", [html(1, 1, 1, [1])]))
            self.assertEqual(old["2"]["official_status"], "removed" if day == 3 else "unavailable")
            self.assertEqual(old["2"]["results"], [{"player_id": "tw1", "points": 20}])
        old = run(old, state, START + timedelta(days=4), ("Great", [html(1, 1, 2, [1, 2])]))
        self.assertEqual(old["2"]["official_status"], "active")
        self.assertNotIn("official_missing_since", old["2"])

    def test_successful_page_is_imported_even_if_later_page_fails(self):
        old = {"2": old_event(2)}
        state = {}
        old = run(old, state, START, ("Great", [html(1, 2, 2, [1]), 503]))
        self.assertEqual(set(old), {"1", "2"})
        self.assertEqual(old["1"]["official_status"], "active")
        self.assertEqual(old["2"]["official_status"], "active")
        self.assertNotIn("Great", state["last_complete_by_league"])

    def test_interruption_freezes_existing_evidence_and_restarts_grace(self):
        old = {"1": old_event(1), "2": old_event(2)}
        state = {}
        old = run(old, state, START, ("Great", [html(1, 1, 1, [1])]))
        before = copy.deepcopy(old["2"])
        for day in range(1, 5):
            old = run(old, state, START + timedelta(days=day), ("Great", [html(1, 2, 2, [1]), 503]), detail_failure=("2",))
            self.assertEqual(old["2"], before)
        now = START + timedelta(days=5)
        old = run(old, state, now, ("Great", [html(1, 1, 1, [1])]))
        self.assertEqual(old["2"]["official_status"], "unavailable")
        self.assertEqual(old["2"]["official_missing_since"], now.isoformat())

    def test_200_maintenance_wrong_page_duplicate_cap_and_count_mismatch(self):
        cases = [
            [html(1, 2, 2, [1]), '<h1>系統維護中</h1>'],
            [html(1, 2, 2, [1]), html(1, 2, 2, [1])],
            [html(1, 2, 2, [1]), html(2, 2, 2, [1])],
            [html(1, 2, 2, [1]), html(2, 2, 3, [2])],
            [html(1, 1, 2, [1])],
        ]
        for pages in cases:
            found, ok, _ = listing(pages)
            self.assertFalse(ok)
            self.assertIn("1", found)
        self.assertFalse(listing([html(1, 2, 2, [1])], cap=1)[1])
        self.assertFalse(listing([''])[1])
        self.assertTrue(listing([html(1, 0, 0, [])])[1])

    def test_maintenance_window_and_restart_after_gap(self):
        self.assertFalse(maintenance_hold(datetime(2026, 12, 27, 22, 59, tzinfo=TAIPEI)))
        self.assertTrue(maintenance_hold(datetime(2026, 12, 27, 23, 0, tzinfo=TAIPEI)))
        self.assertTrue(maintenance_hold(datetime(2027, 1, 3, 23, 59, tzinfo=TAIPEI)))
        self.assertFalse(maintenance_hold(datetime(2027, 1, 4, 0, 0, tzinfo=TAIPEI)))
        old = {"1": old_event(1), "2": old_event(2)}
        state = {}
        old = run(old, state, START, ("Great", [html(1, 1, 1, [1])]))
        now = datetime(2027, 1, 4, 12, 1, tzinfo=TAIPEI)
        old = run(old, state, now, ("Great", [html(1, 1, 1, [1])]))
        self.assertEqual(old["2"]["official_missing_since"], now.isoformat())
        self.assertEqual(old["2"]["official_status"], "unavailable")

    def test_historical_results_not_withdrawn(self):
        old = {"1": old_event(1), "2": old_event(2, date="2026-12-01")}
        state = {}
        for day in range(4):
            old = run(old, state, START + timedelta(days=day), ("Great", [html(1, 1, 1, [1])]))
        self.assertEqual(old["2"]["official_status"], "active")
        self.assertTrue(old["2"]["results"])


if __name__ == "__main__":
    unittest.main()
