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

# Exact public browser-storage names, verified at their declaration and
# localStorage/sessionStorage call sites. These are not stored credentials.
# Scope to rule, file, variable, and complete literal; never exclude a prefix.
# Encrypted identity artifacts contain a public RSA-OAEP ciphertext that wraps
# a per-file AES-256-GCM data key. It is not the private decryption key.
# Keep this exception limited to the exact files and exact JSON field.
ENCRYPTED_IDENTITY_FILES = {
    "data/player_identity.enc.json",
    "data/player_identity_20261114_additions.enc.json",
    "data/player_identity_20261207_corrections.enc.json",
    "data/player_identity_overrides.enc.json",
}

# This file contains only the RSA public encryption key. Its PEM body is
# public key material, never the private decryption key.
PUBLIC_ENCRYPTION_KEY_FILE = "privacy/player_identity_public.pem"

PUBLIC_STORAGE_IDENTIFIERS = {
    ("family-notify.js", "FAMILY_PREF_KEY", "ptcgFamilyDevicePreferencesV250"),
    ("baseball-online.html", "walletKey", "cpblChallenge312"),
    ("baseball-online.html", "profileKey", "cpblFantasyV20State"),
    ("baseball-game.html", "STATS_KEY", "cpblFantasyGameStatsV6"),
    ("baseball-game.html", "LINEUP_KEY", "cpblFantasyLineupV6"),
    ("baseball-game.html", "POS_KEY", "cpblFantasyPositionsV6"),
    ("baseball-game.html", "CFG_KEY", "cpblFantasyConfigV6"),
    ("baseball-game.html", "GAME_SAVE_KEY", "cpblFantasyLiveGameV13"),
    ("baseball-game.html", "V14_SEASON_KEY", "cpblFantasySeasonV14"),
    ("baseball-game.html", "V14_ACH_KEY", "cpblFantasyAchievementsV14"),
    ("baseball-game.html", "V14_LIVE_KEY", "cpblFantasyLiveMetaV14"),
    ("baseball-game.html", "V15_PREF_KEY", "cpblFantasyPrefsV15"),
    ("baseball-game.html", "V15_PROFILE_KEY", "cpblFantasyProfileV15"),
    ("baseball-game.html", "V15_LIVE_KEY", "cpblFantasyLiveV15"),
    ("baseball-game.html", "V20_STATE_KEY", "cpblFantasyV20State"),
    ("baseball-game.html", "V20_SAVE_KEY", "cpblFantasyV20Saves"),
    ("baseball-game.html", "V20_PROFILE_KEY", "cpblFantasyV20Profiles"),
    ("baseball-game.html", "V20_TASK_KEY", "cpblFantasyV20Tasks"),
    ("baseball-game.html", "v309Key", "cpblHomeRunDerby309"),
    ("baseball-game.html", "v312Key", "cpblChallenge312"),
}

def private_file_identifier(path):
    value = 14695981039346656037
    for byte in path.encode("utf-8"):
        value ^= byte
        value = (value * 1099511628211) & 0xFFFFFFFFFFFFFFFF
    return f"{value:016x}"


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
    if item.get("RuleID") == "generic-api-key" and item.get("File") == PUBLIC_ENCRYPTION_KEY_FILE:
        if secret in match and re.fullmatch(r"[A-Za-z0-9+/]{52,64}={0,2}", secret):
            return "public_rsa_encryption_key_material"
    if item.get("RuleID") == "generic-api-key" and item.get("File") in ENCRYPTED_IDENTITY_FILES:
        # Gitleaks versions may report either the JSON assignment or only the
        # captured value. In these fixed artifacts, the 512-char base64 field
        # is the RSA-wrapped data key; ciphertext, nonce and digest have other shapes.
        wrapped_assignment = re.search(
            r'"?wrapped_key"?\s*:\s*"' + re.escape(secret) + r'"?',
            match.strip(),
        )
        value_only = match.strip().strip("'\"") == secret
        if (wrapped_assignment or value_only) and re.fullmatch(r"[A-Za-z0-9+/]{512}", secret):
            return "encrypted_identity_wrapped_key"
    if item.get("RuleID") == "generic-api-key":
        for file_name, variable, value in PUBLIC_STORAGE_IDENTIFIERS:
            if item.get("File") == file_name and secret == value:
                # Only a complete assignment to the reviewed storage variable.
                pattern = re.escape(variable) + r"\s*=\s*(['\"])" + re.escape(value) + r"\1[;\s]?"
                if re.fullmatch(pattern, match.strip()):
                    return "public_browser_storage_identifier"
            # The reviewed literal also appears in this classifier's own
            # allowlist. Match its exact tuple syntax, not arbitrary usage.
            if item.get("File") == "scripts/security-scan-summary.py" and secret == value:
                pattern = re.escape(variable) + r'"\s*,\s*"' + re.escape(value) + r'"'
                if re.fullmatch(pattern, match.strip()):
                    return "public_browser_storage_identifier"
    return "unreviewed"

def diagnostic_shape(item):
    """Fixed aggregate categories only; never output a path, match or value."""
    secret = str(item.get("Secret", "")).strip()
    if re.fullmatch(r"[A-Za-z0-9]{6}-[A-Za-z0-9]{6}-[A-Za-z0-9]{6}", secret):
        shape = "deck_code_shape"
    elif re.fullmatch(r"[a-fA-F0-9]{40}", secret):
        shape = "hex40"
    elif re.fullmatch(r"[a-fA-F0-9]{64}", secret):
        shape = "hex64"
    elif secret.startswith("eyJ"):
        shape = "jwt_like"
    elif secret.startswith("sb_"):
        shape = "supabase_like"
    else:
        shape = "other"
    path = str(item.get("File", ""))
    if path.startswith("baseball"):
        scope = "baseball"
    elif path.startswith("supabase/") or path.endswith(".sql"):
        scope = "database"
    elif path.startswith(".github/"):
        scope = "workflow"
    elif path.endswith((".js", ".html", ".ts")):
        scope = "web_code"
    else:
        scope = "other"
    return scope + "_" + shape

def main(path):
    with open(path, encoding="utf-8") as f:
        rows = json.load(f)
    if not isinstance(rows, list):
        raise ValueError("unexpected scanner report")
    category = collections.Counter()
    unresolved = collections.Counter()
    unresolved_paths = collections.Counter()
    distinct = set()
    diagnostic = collections.defaultdict(set)
    encrypted_path_matches = 0
    encrypted_path_generic = 0
    encrypted_path_512_b64 = 0
    encrypted_path_match_has_field = 0
    encrypted_path_match_value_only = 0
    # Report only counts by controlled categories or scanner rule names.
    for item in rows:
        file_path = str(item.get("File", "")).replace("\\", "/").removeprefix("./")
        if file_path in ENCRYPTED_IDENTITY_FILES:
            encrypted_path_matches += 1
            if item.get("RuleID") == "generic-api-key":
                encrypted_path_generic += 1
            secret_value = str(item.get("Secret", "")).strip().strip(chr(39) + chr(34))
            match_value = str(item.get("Match", "")).strip()
            if re.fullmatch(r"[A-Za-z0-9+/]{512}", secret_value):
                encrypted_path_512_b64 += 1
            if "wrapped_key" in match_value:
                encrypted_path_match_has_field += 1
            if match_value.strip(chr(39) + chr(34)) == secret_value:
                encrypted_path_match_value_only += 1
        label = classify(item)
        category[label] += 1
        if label == "unreviewed":
            rule = str(item.get("RuleID", "other"))
            if not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", rule):
                rule = "other"
            unresolved[rule] += 1
            file_path = str(item.get("File", "")).replace("\\", "/")
            path_id = private_file_identifier(file_path)
            unresolved_paths[path_id] += 1
            secret = str(item.get("Secret", ""))
            if secret:
                distinct.add(secret)
                diagnostic[diagnostic_shape(item)].add(secret)
    print("Security scan summary (counts only):")
    print("TOTAL_MATCHES=" + str(len(rows)))
    for label, n in sorted(category.items()):
        print(label + "=" + str(n))
    print("UNREVIEWED_DISTINCT_VALUES=" + str(len(distinct)))
    for rule, n in sorted(unresolved.items()):
        print("UNREVIEWED_RULE " + rule + "=" + str(n))
    for path_id, n in sorted(unresolved_paths.items()):
        print("UNREVIEWED_FILE_ID " + path_id + "=" + str(n))
    for label, values in sorted(diagnostic.items()):
        print("UNREVIEWED_SHAPE " + label + "=" + str(len(values)))
    print("ENCRYPTED_IDENTITY_PATH_MATCHES=" + str(encrypted_path_matches))
    print("ENCRYPTED_IDENTITY_GENERIC_API_KEY=" + str(encrypted_path_generic))
    print("ENCRYPTED_IDENTITY_512_BASE64=" + str(encrypted_path_512_b64))
    print("ENCRYPTED_IDENTITY_MATCH_HAS_FIELD_NAME=" + str(encrypted_path_match_has_field))
    print("ENCRYPTED_IDENTITY_MATCH_VALUE_ONLY=" + str(encrypted_path_match_value_only))
    return 1 if unresolved else 0

if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1]))
    except Exception:
        # No traceback: malformed report contents may contain private values.
        print("Security report processing failed; no raw report data printed.")
        sys.exit(2)
