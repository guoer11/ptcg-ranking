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
