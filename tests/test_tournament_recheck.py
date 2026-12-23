import unittest
from datetime import datetime, timedelta
from scrape_tournaments import needs_detail, TAIPEI

class RecheckTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 21, 12, 1, tzinfo=TAIPEI)
    def event(self, days, **extra):
        return {"event_id":"123", "date":(self.now.date()-timedelta(days=days)).isoformat(), "results":[{"player_id":"tw1","points":20}], **extra}
    def last(self, days=0):
        return (self.now-timedelta(days=days, hours=1)).isoformat()
    def test_new_future_and_recent(self):
        for old in (None,self.event(-2),self.event(0),self.event(7)):
            self.assertTrue(needs_detail(old,self.now,self.last()))
    def test_daily_through_day_60(self):
        for days in (8,45,60):
            self.assertFalse(needs_detail(self.event(days),self.now,self.last()))
            self.assertTrue(needs_detail(self.event(days),self.now,self.last(1)))
    def test_rolling_weekly(self):
        self.assertFalse(needs_detail(self.event(61),self.now,self.last(6)))
        self.assertTrue(needs_detail(self.event(61),self.now,self.last(7)))
    def test_priority_and_abnormal(self):
        self.assertTrue(needs_detail(self.event(90),self.now,self.last(),True))
        for status in ("missing_pending","withdrawn"):
            self.assertTrue(needs_detail(self.event(90,results_status=status),self.now,self.last()))
        self.assertTrue(needs_detail(self.event(90,results=[]),self.now,self.last()))
        self.assertTrue(needs_detail(self.event(90),self.now,None))
        self.assertTrue(needs_detail(self.event(90),self.now,"invalid"))
    def test_missing_old_listing_does_not_force_permanent_rescan(self):
        self.assertFalse(needs_detail(self.event(90),self.now,self.last(),False,False))

    def test_masked_zero_not_priority_but_other_player_still_is(self):
        import json
        import tempfile
        from pathlib import Path
        from unittest.mock import patch
        from scrape_tournaments import priority_event_ids, SEASON
        events = [dict(self.event(90), event_id="1"),
                  dict(self.event(90), event_id="2", results=[{"player_id":"tw2","points":10}])]
        ranking = {"season":SEASON,"groups":{"Master":[
            {"player_id":"tw1","name":"*****","points":0},
            {"player_id":"tw2","name":"normal","points":0}]}}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"ranking.json"
            path.write_text(json.dumps(ranking),encoding="utf-8")
            with patch("audit_tournament_points.RANKING",path):
                self.assertEqual(priority_event_ids({"season":SEASON,"events":events}),{"2"})
                ranking["groups"]["Master"][0]["name"]="Restored"
                path.write_text(json.dumps(ranking),encoding="utf-8")
                self.assertEqual(priority_event_ids({"season":SEASON,"events":events}),{"1","2"})

    def test_closed_auxiliary_weekly_not_waiting_for_results(self):
        for league in ("Premier", "Master"):
            for title in ("Day2 Check-in: 2026-27 league", "Day 2 Check in：league", "Waiting List Entry：league"):
                event = self.event(40, league=league, title=title, results=[])
                self.assertFalse(needs_detail(event,self.now,self.last(6)))
                self.assertTrue(needs_detail(event,self.now,self.last(7)))
                self.assertTrue(needs_detail(event,self.now,None))
                self.assertTrue(needs_detail(event,self.now,self.last(),True))
                self.assertTrue(needs_detail(dict(event,official_status="unavailable"),self.now,self.last()))
                self.assertTrue(needs_detail(dict(event,date=self.now.date().isoformat()),self.now,self.last()))
                self.assertTrue(needs_detail(dict(event,league="Ultra"),self.now,self.last()))
        for title in ("2026-27 Taiwan Premier Ball League", "Day2 Final: 2026-27 league"):
            self.assertTrue(needs_detail(self.event(40,league="Premier",title=title,results=[]),self.now,self.last()))
        published=self.event(40,league="Premier",title="Day2 Check-in: league")
        self.assertTrue(needs_detail(published,self.now,self.last(1)))
