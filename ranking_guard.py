"""Fail closed before publishing a Taiwan ranking snapshot."""
import re
from urllib.parse import parse_qsl, urlparse
from tournament_listing import MAINTENANCE_START, maintenance_hold

GROUPS = ("Master", "Senior", "Junior")

# Do not infer authenticated ranking recovery from anonymous tournament pages.
# Only release this lock in a reviewed code change after verifying all three
# divisions' actual first/penultimate/last-page structure and completeness.
RANKING_RECOVERY_VERIFIED = False


def ranking_maintenance_hold(now):
    return maintenance_hold(now) or (
        now >= MAINTENANCE_START and not RANKING_RECOVERY_VERIFIED
    )


class ReviewRequired(RuntimeError):
    """Well-formed candidate, but membership changes require source evidence."""
    def __init__(self, changes):
        self.changes = changes
        super().__init__("排行榜有未確認的玩家名單異動；保留原快照")


def player_key(row):
    value = str(row.get("player_id") or "").strip().lower()
    if not re.fullmatch(r"tw[0-9]{1,16}", value):
        raise RuntimeError("排名列缺少有效 PTCG ID")
    return value


def validate_page(rows, group):
    if not rows:
        raise RuntimeError(f"{group} 排名頁為空，保留上一份排名")
    for row in rows:
        if type(row.get("rank")) is not int or row["rank"] < 1:
            raise RuntimeError(f"{group} 排名列缺少有效名次")
        if type(row.get("points")) is not int or row["points"] < 0:
            raise RuntimeError(f"{group} 排名列缺少有效積分")
        player_key(row)
    if any(a["rank"] > b["rank"] for a, b in zip(rows, rows[1:])):
        raise RuntimeError(f"{group} 排名列順序異常")
    return rows


def page_index(url, group):
    """Recognize only unambiguous page/pageNo or numeric path forms.

    An unrecognized format is not authoritative proof of completeness.
    """
    parsed = urlparse(url)
    prefix = f"/tw/mypage/ranking/{group}/"
    path = parsed.path.rstrip("/") + "/"
    if not path.startswith(prefix):
        raise RuntimeError(f"{group} 排名組別路徑異常")
    suffix = path[len(prefix):].strip("/")
    values = [v for k, v in parse_qsl(parsed.query, keep_blank_values=True)
              if k.lower() in ("page", "pageno")]
    if suffix:
        if not suffix.isdecimal():
            return None
        values.append(suffix)
    if not values:
        return 1 if not parsed.query and not suffix else None
    if any(not v.isascii() or not v.isdecimal() or int(v) < 1 for v in values):
        raise RuntimeError(f"{group} 排名頁碼不合法")
    if len({int(v) for v in values}) != 1:
        raise RuntimeError(f"{group} 排名頁碼衝突")
    return int(values[0])


def validate_page_range(indices, group):
    known = [n for n in indices if n is not None]
    if len(set(known)) != len(known):
        raise RuntimeError(f"{group} 排名分頁重複")
    if len(known) != len(indices):
        # Unknown pagination is not proof; old IDs must still all be present.
        return False
    if not known or min(known) != 1 or max(known) != len(known):
        raise RuntimeError(f"{group} 排名分頁缺漏")
    return True


def validate_snapshot(groups, previous):
    if set(groups) != set(GROUPS):
        raise RuntimeError("排行榜組別不完整，保留上一份排名")
    changes = {}
    global_ids = set()
    for group in GROUPS:
        rows = validate_page(groups[group], group)
        keys = [player_key(row) for row in rows]
        ids = set(keys)
        if len(ids) != len(keys) or global_ids.intersection(ids):
            raise RuntimeError(f"{group} 排行榜有組內或跨組重複玩家")
        global_ids.update(ids)
        if rows[0]["rank"] != 1:
            raise RuntimeError(f"{group} 排行榜缺少首位")
        old_ids = {player_key(row) for row in (previous.get(group) or [])}
        missing = old_ids - ids
        if missing:
            changes[group] = {"previous_count": len(old_ids), "candidate_count": len(ids),
                              "missing_count": len(missing), "added_count": len(ids - old_ids)}
    if changes:
        # Even equal/growing counts cannot justify loss of a known player.
        # Genuine removals require a future verified-source/manual review path.
        raise ReviewRequired(changes)
