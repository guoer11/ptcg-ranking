import hashlib
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from deploy_identity import decrypt_for_deploy

import requests

SUPABASE_URL = "https://ceobnyikrudlxasyjukg.supabase.co"
SUPABASE_PUBLISHABLE_KEY = "sb_publishable_6uVBALI1T3lMZoFEUiLK4g__R7gv0fz"
SYNC_RPC = f"{SUPABASE_URL}/rest/v1/rpc/sync_player_identities"


def build_sync_token(private_key: str) -> str:
    normalized = private_key.strip().replace("\r\n", "\n")
    material = f"ptcg-ranking-identity-sync-v1\n{normalized}"
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def main() -> None:
    private_key = os.environ.get("PLAYER_IDENTITY_PRIVATE_KEY", "")
    if not private_key.strip():
        raise RuntimeError("PLAYER_IDENTITY_PRIVATE_KEY is required")

    source = Path("data/player_identity.json")
    payload = json.loads(source.read_text(encoding="utf-8"))
    players = payload.get("players")
    if not isinstance(players, dict) or not players:
        raise RuntimeError("Plain-text identity payload is empty; refusing to sync")

    # Apply encrypted manual corrections after scraping, before syncing.
    # Keep additions in a separate encrypted file so older overrides remain unchanged.
    override_paths = [
        Path("data/player_identity_overrides.enc.json"),
        Path("data/player_identity_20261114_additions.enc.json"),
        Path("data/player_identity_20261207_corrections.enc.json"),
    ]
    applied = False
    for overrides_path in override_paths:
        if not overrides_path.exists():
            continue
        with TemporaryDirectory() as directory:
            plain_path = Path(directory) / "overrides.json"
            decrypt_for_deploy(overrides_path, plain_path)
            overrides = json.loads(plain_path.read_text(encoding="utf-8"))
        for player_id, correction in overrides["players"].items():
            current = dict(players.get(player_id) or {})
            current.update(correction)
            players[player_id] = current
        applied = True
    if applied:
        payload["count"] = len(players)
        source.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    sync_token = build_sync_token(private_key)
    response = requests.post(
        SYNC_RPC,
        headers={
            "apikey": SUPABASE_PUBLISHABLE_KEY,
            "Content-Type": "application/json",
        },
        json={"payload": payload, "sync_token": sync_token},
        timeout=60,
    )
    response.raise_for_status()

    synced_count = response.json()
    expected = len(players)
    if int(synced_count) != expected:
        raise RuntimeError(
            f"Supabase identity count mismatch: expected {expected}, got {synced_count}"
        )
    print(f"Supabase private identity database synced: {synced_count} players")


if __name__ == "__main__":
    main()
