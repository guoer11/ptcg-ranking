"""Fail closed before publishing a Taiwan ranking snapshot."""
GROUPS = ("Master", "Senior", "Junior")


def validate_page(rows, group):
    if not rows:
        raise RuntimeError(f"{group} 排名頁為空，保留上一份排名")
    for row in rows:
        if not isinstance(row.get("rank"), int) or row["rank"] < 1:
            raise RuntimeError(f"{group} 排名列缺少有效名次")
        if not isinstance(row.get("points"), int) or row["points"] < 0:
            raise RuntimeError(f"{group} 排名列缺少有效積分")
        if not row.get("player_id") and not row.get("name"):
            raise RuntimeError(f"{group} 排名列缺少玩家")
    return rows


def player_key(row):
    return str(row.get("player_id") or "").lower() or (
        row.get("rank"), row.get("name"), row.get("points"), row.get("region")
    )


def validate_snapshot(groups, previous):
    if set(groups) != set(GROUPS):
        raise RuntimeError("排行榜組別不完整，保留上一份排名")
    for group in GROUPS:
        rows = validate_page(groups[group], group)
        old = previous.get(group) or []
        # No independently verified total is available in the existing ranking
        # parser. Any shrink may be a silently omitted page: require review
        # rather than automatically replacing a known good snapshot.
        if len(rows) < len(old):
            raise RuntimeError(f"{group} 人數減少（{len(old)} → {len(rows)}），須確認完整性")
        keys = [player_key(row) for row in rows]
        if len(set(keys)) != len(keys):
            raise RuntimeError(f"{group} 排行榜有重複玩家")
        if min(row["rank"] for row in rows) != 1:
            raise RuntimeError(f"{group} 排行榜缺少首位")
