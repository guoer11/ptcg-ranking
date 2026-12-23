"""Offline integration: real discovery/main/log with mocked HTTP and detail parser."""
import copy
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import textwrap
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

import requests
import scrape_tournaments as scraper
import update_log
from test_tournament_listing import html, old_event, START, TAIPEI

WORKFLOW = Path(__file__).resolve().parents[1] / ".github/workflows/update-tournaments.yml"


class Clock(datetime):
    current = START

    @classmethod
    def now(cls, tz=None):
        return cls.current.astimezone(tz) if tz else cls.current.replace(tzinfo=None)


class MockHTTP:
    def __init__(self, pages):
        self.pages = pages
        self.calls = []

    def get(self, url, params, timeout):
        assert url == scraper.SEARCH_URL
        key = (int(params["csps[]"]), int(params["pageNo"]))
        self.calls.append(key)
        val = self.pages[key]
        result = requests.Response()
        result.url = url
        result.status_code = val if isinstance(val, int) else 200
        result._content = (val if isinstance(val, str) else "unavailable").encode()
        result.encoding = "utf-8"
        return result


class IntegrationTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        original = Path.cwd()
        self.addCleanup(os.chdir, original)
        os.chdir(self.tmp.name)
        Path("data").mkdir()
        self.git("init", "-q")
        self.git("config", "user.name", "Offline fixture")
        self.git("config", "user.email", "offline@example.invalid")
        self.output = str(Path("outputs.txt").resolve())
        env = patch.dict(os.environ, {"GITHUB_OUTPUT": self.output, "GITHUB_EVENT_NAME": "schedule"})
        env.start()
        self.addCleanup(env.stop)
        self.data = {"season": "2026-27", "updated_at": START.isoformat(),
                     "source": "https://asia.pokemon-card.com/tw/event-search/list/",
                     "authority_note": "本資料供賽事整理與積分核算輔助；正式積分與排名以 Pokémon Asia 官方排行榜為準。",
                     "schedule": ["00:01", "12:01", "17:01"], "events": [old_event(1), old_event(2)]}
        self.put(scraper.DATA_FILE, self.data)
        self.put(scraper.RECHECK_FILE, {"season": "2026-27", "success": {},
                                        "last_complete_by_league": {"Great": (START - timedelta(days=1)).isoformat()}})
        self.put(update_log.REGISTRATION_FILE, {"events": {}})
        self.put(update_log.TOURNAMENT_LOG, {"max_entries": 5, "entries": []})
        self.git("add", "data")
        self.git("commit", "-qm", "fixture")
        self.pages = {(6, 1): html(1, 0, 0, [], "Ultra"),
                      (7, 1): html(1, 0, 0, [], "Premier"),
                      (8, 1): html(1, 0, 0, [], "Master")}

    @staticmethod
    def put(path, data):
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    @staticmethod
    def git(*args):
        return subprocess.run(["git", *args], check=True, capture_output=True, text=True).stdout

    def detail(self, session, seed, old):
        if seed["event_id"] == "69713" and not old:
            raise requests.HTTPError("fixture excludes pinned historical event")
        item = copy.deepcopy(old or old_event(seed["event_id"], seed["league"]))
        for key in ("official_status", "official_missing_since", "official_missing_checks"):
            item.pop(key, None)
        item["checked_at"] = Clock.current.isoformat()
        return item

    def run_scraper(self, now, great, ultra=None):
        Clock.current = now
        pages = dict(self.pages)
        pages.update({(5, i): v for i, v in enumerate(great, 1)})
        if ultra is not None:
            pages[(6, 1)] = ultra
        http = MockHTTP(pages)
        with patch.object(scraper, "datetime", Clock), patch.object(scraper, "make_session", return_value=http), \
             patch.object(scraper, "parse_event_detail", side_effect=self.detail), \
             patch.object(scraper, "priority_event_ids", return_value=set()), \
             patch.object(scraper.time, "sleep"), patch.object(requests.sessions.Session, "request", side_effect=AssertionError("no network")):
            self.assertEqual(scraper.main(), 0)
        return http

    def read_events(self):
        return {e["event_id"]: e for e in json.loads(scraper.DATA_FILE.read_text())["events"]}

    def gate(self):
        workflow = WORKFLOW.read_text(encoding="utf-8")
        shell = re.search(r'(          if git diff --quiet -- data/update_log_tournaments\.json; then\n.*?          fi\n)', workflow, re.S).group(1)
        self.assertIn("- name: Notify after tournament data changes\n        if: steps.commit.outputs.public_changed == 'true'", workflow)
        subprocess.run(["bash", "-c", textwrap.dedent(shell)], check=True)
        return Path(self.output).read_text().splitlines()[-1]

    def test_no_change_persists_only_state_and_skips_log_and_notification(self):
        log_before = update_log.TOURNAMENT_LOG.read_bytes()
        data_before = scraper.DATA_FILE.read_bytes()
        self.run_scraper(START, [html(1, 2, 2, [1]), html(2, 2, 2, [2])])
        self.assertEqual(scraper.DATA_FILE.read_bytes(), data_before)
        self.assertIn("data/tournament_recheck_state.json", self.git("diff", "--name-only"))
        # Exercise update_log's no-op guard even if another stage rewrites timestamps.
        changed = copy.deepcopy(self.data)
        changed["updated_at"] = (START + timedelta(hours=1)).isoformat()
        changed["events"][0]["checked_at"] = changed["updated_at"]
        self.put(scraper.DATA_FILE, changed)
        with patch.object(sys, "argv", ["update_log.py", "tournaments"]):
            self.assertEqual(update_log.main(), 0)
        self.assertEqual(update_log.TOURNAMENT_LOG.read_bytes(), log_before)
        self.assertEqual(self.gate(), "public_changed=false")
        changed["events"].append(old_event(9))
        self.put(scraper.DATA_FILE, changed)
        with patch.object(sys, "argv", ["update_log.py", "tournaments"]):
            self.assertEqual(update_log.main(), 0)
        self.assertEqual(self.gate(), "public_changed=true")

    def test_partial_league_through_main_and_other_league_import(self):
        before = json.loads(scraper.RECHECK_FILE.read_text())["last_complete_by_league"]["Great"]
        for day in range(4):
            now = START + timedelta(days=day)
            http = self.run_scraper(now, [html(1, 2, 2, [1]), 503], html(1, 1, 1, [3], "Ultra"))
            self.assertIn((5, 2), http.calls)
            events = self.read_events()
            self.assertEqual(set(events), {"1", "2", "3"})
            self.assertEqual(events["2"]["official_status"], "active")
            self.assertNotIn("official_missing_since", events["2"])
            self.assertEqual(events["2"]["results"], self.data["events"][1]["results"])
            state = json.loads(scraper.RECHECK_FILE.read_text())
            self.assertEqual(state["last_complete_by_league"]["Great"], before)
            self.assertEqual(state["last_complete_by_league"]["Ultra"], now.isoformat())

    def test_complete_absence_and_maintenance_hold(self):
        for day in range(4):
            self.run_scraper(START + timedelta(days=day), [html(1, 1, 1, [1])])
        self.assertEqual(self.read_events()["2"]["official_status"], "removed")
        data_before, state_before = scraper.DATA_FILE.read_bytes(), scraper.RECHECK_FILE.read_bytes()
        http = self.run_scraper(datetime(2026, 12, 28, 12, 1, tzinfo=TAIPEI), [])
        self.assertEqual(http.calls, [])
        self.assertEqual(scraper.DATA_FILE.read_bytes(), data_before)
        self.assertEqual(scraper.RECHECK_FILE.read_bytes(), state_before)
        # After Jan 4 begins, an HTTP outage still cannot mutate public records.
        self.pages = {(6, 1): 503, (7, 1): 503, (8, 1): 503}
        self.run_scraper(datetime(2027, 1, 4, 12, 1, tzinfo=TAIPEI), [503])
        self.assertEqual(scraper.DATA_FILE.read_bytes(), data_before)
        self.assertIn("listing_available=false", Path(self.output).read_text())


if __name__ == "__main__":
    unittest.main()
