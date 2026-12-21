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
