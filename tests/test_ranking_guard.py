import copy
import unittest
from unittest.mock import patch
import requests
from bs4 import BeautifulSoup
from ranking_guard import validate_snapshot
from tournament_listing import listing_filter_matches, collect_pages
import scraper


def row(i, rank=1):
    return {"rank": rank, "name": f"player{i}", "player_id": f"tw{i}", "points": 10, "region": "TW"}


class RankingGuardTests(unittest.TestCase):
    def setUp(self):
        self.groups = {g: [row(i)] for i, g in enumerate(scraper.GROUPS, 1)}

    def test_each_group_required_and_nonempty(self):
        for group in scraper.GROUPS:
            candidate = copy.deepcopy(self.groups)
            candidate[group] = []
            with patch.object(scraper, "load_existing", return_value={"season": scraper.SEASON, "groups": self.groups}), \
                 patch.object(scraper, "write_json") as write, patch.object(scraper, "append_history_snapshot") as history:
                with self.assertRaises(RuntimeError):
                    scraper.save_if_changed(candidate)
                write.assert_not_called()
                history.assert_not_called()
        with self.assertRaises(RuntimeError):
            validate_snapshot({"Master": [row(1)]}, self.groups)

    def test_shrinking_nonempty_group_rejected(self):
        old = copy.deepcopy(self.groups)
        old["Senior"].append(row(9, 2))
        with self.assertRaises(RuntimeError):
            validate_snapshot(self.groups, old)

    def test_healthy_snapshot_and_unchanged(self):
        validate_snapshot(self.groups, self.groups)
        with patch.object(scraper, "load_existing", return_value={"season": scraper.SEASON, "groups": self.groups}), \
             patch.object(scraper, "write_json") as write, patch.object(scraper, "append_history_snapshot") as history:
            self.assertFalse(scraper.save_if_changed(self.groups))
            write.assert_not_called()
            history.assert_not_called()

    def test_empty_and_malformed_html(self):
        for html in ('<div class="rankingTable"></div>',
                     '<div class="rankingTable"><div class="tableRow"><p>1</p></div></div>'):
            with self.assertRaises(RuntimeError):
                scraper.parse_rows(BeautifulSoup(html, "html.parser"))

    def test_pagination_url_alias(self):
        self.assertEqual(scraper.ranking_url_key("https://asia.pokemon-card.com/tw/mypage/ranking/Senior/?pageNo=1"),
                         scraper.ranking_url_key("https://asia.pokemon-card.com/tw/mypage/ranking/Senior/"))

    def test_filter_reset_and_unverified_empty(self):
        valid = BeautifulSoup('<input name="csps[]" type="checkbox" value="6" checked>', "html.parser")
        reset = BeautifulSoup('<input name="csps[]" type="checkbox" value="6">', "html.parser")
        self.assertTrue(listing_filter_matches(valid, 6))
        self.assertFalse(listing_filter_matches(reset, 6))
        self.assertFalse(listing_filter_matches(valid, 5))
        self.assertFalse(collect_pages(lambda _: BeautifulSoup("搜尋結果 0 個", "html.parser"), lambda _: {}, 1)[1])
        self.assertTrue(collect_pages(lambda _: BeautifulSoup("搜尋結果 0 個 第 1 頁 / 共 0 頁", "html.parser"), lambda _: {}, 1)[1])

    def test_fetch_group_second_page_and_duplicates(self):
        root = scraper.BASE_URL + "/tw/mypage/ranking/Senior/"
        def page(i, next_page=False):
            return ('<div class="rankingTable"><div class="tableRow">'
                    f'<p>{i}</p><p>player{i} tw{i}</p><p>TW</p><p>10</p></div></div>'
                    + ('<div class="myPaginationBlock"><a href="?pageNo=2">2</a></div>' if next_page else ''))
        def response(url, html, status=200):
            r = requests.Response()
            r.url, r.status_code, r.encoding = url, status, "utf-8"
            r._content = html.encode()
            return r
        class Fake:
            def __init__(self, second, status=200):
                self.second, self.status = second, status
            def get(self, url, **kwargs):
                return response(url, page(1, True)) if url == root else response(url, self.second, self.status)
        self.assertEqual([r["player_id"] for r in scraper.fetch_group(Fake(page(2)), "Senior")], ["tw1", "tw2"])
        with self.assertRaises(requests.HTTPError):
            scraper.fetch_group(Fake("", 503), "Senior")
        with self.assertRaises(RuntimeError):
            scraper.fetch_group(Fake(page(1)), "Senior")
        with self.assertRaises(RuntimeError):
            scraper.fetch_group(Fake('<div class="rankingTable"></div>'), "Senior")

    def test_confirmed_growth_writes_snapshot(self):
        candidate = copy.deepcopy(self.groups)
        candidate["Senior"].append(row(9, 2))
        with patch.object(scraper, "load_existing", return_value={"season": scraper.SEASON, "groups": self.groups}), \
             patch.object(scraper, "write_json") as write, patch.object(scraper, "append_history_snapshot") as history:
            self.assertTrue(scraper.save_if_changed(candidate))
            write.assert_called_once()
            history.assert_called_once()
            self.assertEqual(history.call_args.args[0]["groups"], candidate)

    def test_reported_twenty_plus_four_page_shape(self):
        from test_tournament_listing import html, listing
        found, complete, _ = listing([html(1, 2, 24, list(range(1, 21)), "Ultra"),
                                      html(2, 2, 24, list(range(21, 25)), "Ultra")], "Ultra")
        self.assertTrue(complete)
        self.assertEqual(len(found), 24)

    def test_same_count_replacement_and_growth_with_disappearance_held(self):
        from ranking_guard import ReviewRequired
        for extra in ([], [row(10, 2)]):
            candidate = copy.deepcopy(self.groups)
            candidate["Senior"] = [row(9)] + extra
            with patch.object(scraper, "load_existing", return_value={"season": scraper.SEASON, "groups": self.groups}), \
                 patch.object(scraper, "quarantine_candidate") as hold, patch.object(scraper, "write_json") as write, \
                 patch.object(scraper, "append_history_snapshot") as history:
                with self.assertRaises(ReviewRequired):
                    scraper.save_if_changed(candidate)
                hold.assert_called_once()
                self.assertEqual(hold.call_args.args[1]["Senior"]["missing_count"], 1)
                write.assert_not_called()
                history.assert_not_called()

    def test_quarantine_is_outside_repo_and_summary_excludes_ids(self):
        import json, os, tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as directory:
            summary = Path(directory) / "summary.md"
            changes = {"Senior": {"previous_count": 1, "candidate_count": 1, "missing_count": 1, "added_count": 1}}
            with patch.dict(os.environ, {"RUNNER_TEMP": directory, "GITHUB_STEP_SUMMARY": str(summary)}):
                path = scraper.quarantine_candidate(self.groups, changes)
            self.assertEqual(path.parent, Path(directory))
            self.assertEqual(json.loads(path.read_text())["groups"], self.groups)
            self.assertNotIn("tw2", summary.read_text())
            self.assertIn("missing_count", summary.read_text())

    def test_duplicate_across_groups_and_missing_id_rejected(self):
        candidate = copy.deepcopy(self.groups)
        candidate["Senior"] = candidate["Master"]
        with self.assertRaises(RuntimeError):
            validate_snapshot(candidate, self.groups)
        candidate = copy.deepcopy(self.groups)
        candidate["Senior"][0]["player_id"] = None
        with self.assertRaises(RuntimeError):
            validate_snapshot(candidate, self.groups)

    def test_numeric_page_coverage_and_unknown_layout(self):
        from ranking_guard import page_index, validate_page_range
        root = scraper.BASE_URL + "/tw/mypage/ranking/Senior/"
        self.assertEqual(page_index(root, "Senior"), 1)
        self.assertEqual(page_index(root + "?pageNo=3", "Senior"), 3)
        self.assertEqual(page_index(root + "2/", "Senior"), 2)
        self.assertIsNone(page_index(root + "?cursor=abc", "Senior"))
        self.assertTrue(validate_page_range([1, 3, 2], "Senior"))
        self.assertFalse(validate_page_range([1, None], "Senior"))
        for indices in ([1, 3], [1, 2, 2], [1, 1, None]):
            with self.assertRaises(RuntimeError):
                validate_page_range(indices, "Senior")
        with self.assertRaises(RuntimeError):
            page_index(root + "?page=2&pageNo=3", "Senior")

    def test_actual_fetch_rejects_skipped_page_and_cross_page_order(self):
        root = scraper.BASE_URL + "/tw/mypage/ranking/Senior/"
        def page(rank, id_, link=''):
            return ('<div class="rankingTable"><div class="tableRow">'
                    f'<p>{rank}</p><p>player{id_} tw{id_}</p><p>TW</p><p>10</p></div></div>'
                    + (f'<div class="myPaginationBlock"><a href="{link}">next</a></div>' if link else ''))
        class Fake:
            def __init__(self, link, first_rank, last_rank):
                self.link, self.first_rank, self.last_rank = link, first_rank, last_rank
            def get(self, url, **kwargs):
                r = requests.Response()
                r.url, r.status_code, r.encoding = url, 200, "utf-8"
                r._content = (page(self.first_rank, 1, self.link) if url == root else page(self.last_rank, 2)).encode()
                return r
        for fake in (Fake('?pageNo=3', 1, 3), Fake('?pageNo=2', 2, 1)):
            with self.assertRaises(RuntimeError):
                scraper.fetch_group(fake, 'Senior')

    def test_ranking_recovery_requires_verified_authenticated_source(self):
        from datetime import datetime
        from zoneinfo import ZoneInfo
        from ranking_guard import ranking_maintenance_hold
        taipei = ZoneInfo("Asia/Taipei")
        before = datetime(2026, 12, 27, 22, 59, tzinfo=taipei)
        during = datetime(2027, 1, 3, 23, 59, tzinfo=taipei)
        after = datetime(2027, 1, 4, 12, 0, tzinfo=taipei)
        self.assertFalse(ranking_maintenance_hold(before))
        self.assertTrue(ranking_maintenance_hold(during))
        self.assertTrue(ranking_maintenance_hold(after))
        with patch("ranking_guard.RANKING_RECOVERY_VERIFIED", True):
            self.assertTrue(ranking_maintenance_hold(during))
            self.assertFalse(ranking_maintenance_hold(after))
