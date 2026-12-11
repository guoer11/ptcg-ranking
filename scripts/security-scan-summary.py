"""Classify Git history scanner matches without emitting credential values.

Run only on ephemeral CI scratch files. Never print Match, Secret, Message, or
the raw report. Do not treat unknown findings as false positives.
"""
import base64
import collections
import json
import re
import sys

PUBLIC_SRI = {
    "52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV",
    "ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H",
}

def classify(item):
    secret = str(item.get("Secret", "")).strip().strip("'\"")
    match = str(item.get("Match", ""))
    if re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]{20,}", secret):
        return "public_supabase_publishable"
    if re.fullmatch(r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", secret):
        try:
            payload = secret.split(".")[1]
            claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            if claims.get("iss") == "supabase" and claims.get("role") == "anon":
                return "public_supabase_anon"
        except (ValueError, TypeError, AttributeError):
            pass
    if secret.removeprefix("sha384-") in PUBLIC_SRI and re.search(r"(?:integrity|SRI|sha384-)", match, re.I):
        return "public_sri_digest"
    return "unreviewed"

def main(path):
    with open(path, encoding="utf-8") as f:
        rows = json.load(f)
    if not isinstance(rows, list):
        raise ValueError("unexpected scanner report")
    category = collections.Counter()
    unresolved = collections.Counter()
    distinct = set()
    # Report only counts by controlled categories or scanner rule names.
    for item in rows:
        label = classify(item)
        category[label] += 1
        if label == "unreviewed":
            rule = str(item.get("RuleID", "other"))
            if not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", rule):
                rule = "other"
            unresolved[rule] += 1
            secret = str(item.get("Secret", ""))
            if secret:
                distinct.add(secret)
    print("Security scan summary (counts only):")
    print("TOTAL_MATCHES=" + str(len(rows)))
    for label, n in sorted(category.items()):
        print(label + "=" + str(n))
    print("UNREVIEWED_DISTINCT_VALUES=" + str(len(distinct)))
    for rule, n in sorted(unresolved.items()):
        print("UNREVIEWED_RULE " + rule + "=" + str(n))
    return 1 if unresolved else 0

if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1]))
    except Exception:
        # No traceback: malformed report contents may contain private values.
        print("Security report processing failed; no raw report data printed.")
        sys.exit(2)
