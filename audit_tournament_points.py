"""Compare official ranking and the best eight tournament results; preserve historical rows."""
import argparse
import json
import os
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
DATA = Path("data/tournaments.json")
RANKING = Path("data/ranking.json")

def track_result_state(item, old, fresh, has_section, checked_at):
    for key in ("archived_results", "results_withdrawn_at", "results_withdrawn_reason", "replaced_by_event_id"):
        if key in old:
            item[key] = old[key]
    if fresh:
        item.pop("replaced_by_event_id", None)
        if old.get("results_status"):
            item["results_status"] = "published"
    elif old.get("results_status") == "withdrawn":
        item.update(results=[], result_count=0, results_status="withdrawn")
    elif old.get("results") and not has_section:
        item["results_missing_since"] = old.get("results_missing_since") or checked_at
        item["results_missing_checks"] = int(old.get("results_missing_checks", 0)) + 1
        item["results_status"] = "missing_pending"

def scores(events, exclude=None):
    points = defaultdict(list)
    for event in events:
        if event.get("event_id") == exclude:
            continue
        for row in event.get("results", []):
            pid = str(row.get("player_id") or "").lower()
            value = row.get("points")
            if pid and isinstance(value, (int, float)) and value > 0:
                points[pid].append(value)
    return {pid:sum(sorted(values, reverse=True)[:8]) for pid, values in points.items()}

def official_scores(ranking):
    return {str(p["player_id"]).lower():(group,p["points"])
            for group, players in ranking["groups"].items() for p in players
            if isinstance(p.get("points"), (int,float))}

def masked_zero_ids(ranking):
    """Masked, zero-point accounts are not actionable LP discrepancies.

    This does not establish a ban or change any historic event result.
    """
    return {str(p["player_id"]).lower()
            for players in ranking["groups"].values() for p in players
            if isinstance(p.get("points"), (int, float)) and p["points"] == 0
            and (name := str(p.get("name") or "").strip())
            and all(ch in "*＊" for ch in name)}


def actionable_diffs(tournaments, ranking):
    actual = scores(tournaments["events"])
    ignored = masked_zero_ids(ranking)
    return [(g, pid, pts, actual.get(pid, 0))
            for pid, (g, pts) in official_scores(ranking).items()
            if pid not in ignored and actual.get(pid, 0) != pts]


def reconcile(tournaments, ranking):
    if tournaments.get("season") != ranking.get("season"):
        return []
    official = official_scores(ranking)
    events = tournaments["events"]
    changed = []
    for event in events:
        if event.get("results_status") != "missing_pending" or not event.get("results"):
            continue
        try:
            since = datetime.fromisoformat(event["results_missing_since"])
            checked = datetime.fromisoformat(event["checked_at"])
            ranked = datetime.fromisoformat(ranking["updated_at"])
            if event.get("results_missing_checks",0) < 2 or checked-since < timedelta(hours=12) or ranked < since:
                continue
        except (KeyError,TypeError,ValueError):
            continue
        before, after = scores(events), scores(events,event["event_id"])
        ids = {str(row.get("player_id") or "").lower() for row in event["results"]}
        if not ids or not all(pid in official and after.get(pid,0)==official[pid][1] for pid in ids):
            continue
        if sum(before.get(pid,0)>official[pid][1] for pid in ids)<2:
            continue
        event.update(archived_results=event["results"],results=[],result_count=0,
                     results_status="withdrawn",results_withdrawn_at=event["checked_at"],
                     results_withdrawn_reason="多次確認官方無結果，且新版官方排行榜全部相符")
        changed.append(event["event_id"])
    return changed

def report(tournaments, ranking):
    if tournaments.get("season") != ranking.get("season"):
        raise ValueError("ranking and tournament seasons differ")
    official = official_scores(ranking)
    ignored = masked_zero_ids(ranking) & official.keys()
    count = len(official) - len(ignored)
    diffs = actionable_diffs(tournaments, ranking)
    lines = [f"積分稽核：{count-len(diffs)}/{count} 相符；差異 {len(diffs)} 人；全星號且官方 0 分排除 {len(ignored)} 人",
             f"排行榜：{ranking.get('updated_at')}；賽事：{tournaments.get('updated_at')}"]
    lines += [f"{g} | {pid} | 官方 {pts} | 計算 {calc} | 差異 {calc-pts:+}" for g,pid,pts,calc in diffs]
    return lines,diffs

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--reconcile",action="store_true")
    args=parser.parse_args()
    tournaments=json.loads(DATA.read_text(encoding="utf-8"))
    ranking=json.loads(RANKING.read_text(encoding="utf-8"))
    if args.reconcile:
        changed=reconcile(tournaments,ranking)
        if changed:
            DATA.write_text(json.dumps(tournaments,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
            print("排除已確認撤回的賽事：",", ".join(changed))
    lines,diffs=report(tournaments,ranking)
    print("\n".join(lines))
    if diffs:
        print(f"::warning::PTCG 積分稽核有 {len(diffs)} 筆差異，請檢查官方資料與更新時間。")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf-8") as out:
            out.write("### PTCG 積分稽核\n\n"+"\n\n".join(lines)+"\n")

if __name__=="__main__":
    main()
