import unittest
from audit_tournament_points import track_result_state,reconcile,report,scores
class AuditTests(unittest.TestCase):
    def setUp(self):
        self.rows=[{"player_id":"tw1","points":20},{"player_id":"tw2","points":12}]
        self.event={"event_id":"1","results":self.rows,"result_count":2,
                    "checked_at":"2026-12-11T12:00:00+08:00",
                    "results_missing_since":"2026-12-10T12:00:00+08:00",
                    "results_missing_checks":2,"results_status":"missing_pending"}
        self.t={"season":"2026-27","events":[self.event]}
        self.r={"season":"2026-27","updated_at":"2026-12-11T00:05:00+08:00",
                "groups":{"Master":[{"player_id":"tw1","points":0},{"player_id":"tw2","points":0}]}}
    def test_confirm(self):
        self.assertEqual(reconcile(self.t,self.r),["1"])
        self.assertEqual(self.event["archived_results"],self.rows)
        self.assertEqual(self.event["results"],[])
        self.assertEqual(report(self.t,self.r)[1],[])
    def test_stale_ranking(self):
        self.r["updated_at"]="2026-12-09T00:05:00+08:00"
        self.assertEqual(reconcile(self.t,self.r),[])
        self.assertEqual(self.event["results"],self.rows)
    def test_single_check(self):
        self.event["results_missing_checks"]=1
        self.assertEqual(reconcile(self.t,self.r),[])
    def test_existing_section(self):
        item={"results":self.rows}
        track_result_state(item,self.event,[],True,self.event["checked_at"])
        self.assertNotIn("results_missing_checks",item)
    def test_restore(self):
        reconcile(self.t,self.r)
        item={"results":self.rows,"result_count":2}
        track_result_state(item,self.event,self.rows,True,self.event["checked_at"])
        self.assertEqual(item["results_status"],"published")
        self.assertEqual(item["archived_results"],self.rows)
    def test_top_eight(self):
        events=[{"event_id":str(i),"results":[{"player_id":"tw1","points":i}]} for i in range(1,11)]
        self.assertEqual(scores(events)["tw1"],sum(range(3,11)))

    def test_masked_zero_not_actionable_and_history_unchanged(self):
        from audit_tournament_points import masked_zero_ids
        self.r["groups"]["Master"][0]["name"] = "********************"
        self.r["groups"]["Master"][1]["name"] = "Normal"
        self.assertEqual(masked_zero_ids(self.r), {"tw1"})
        self.assertEqual(report(self.t,self.r)[1],[("Master","tw2",0,12)])
        self.assertEqual(scores(self.t["events"])["tw1"],20)
        self.assertEqual(self.event["results"],self.rows)
        self.r["groups"]["Master"][0]["points"] = 1
        self.assertEqual(len(report(self.t,self.r)[1]),2)
        self.r["groups"]["Master"][0].update(points=0,name="Recovered")
        self.assertEqual(len(report(self.t,self.r)[1]),2)
        self.r["groups"]["Master"][0]["name"] = "*Name*"
        self.assertEqual(len(report(self.t,self.r)[1]),2)
