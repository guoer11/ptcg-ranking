# Phase 3 security hardening (2026-12-11)

CSP is enforced on the five PTCG pages. Existing inline scripts use content hashes; no unsafe-inline or unsafe-eval for scripts. HTTPS image/connect origins remain broad for compatibility. Inline styles remain enabled. GitHub Pages meta CSP cannot enforce frame-ancestors or HTTP-only headers. Other games in this repository and origin isolation across repositories are not changed.

The exact browser Supabase bundle (2.120.0) is pinned with SRI verified against the npm distribution. Browser dependency updates require reviewing the HTML, CSP and SRI together. Dependabot creates reviewable updates, not automatic merges. PTCG deployment and data-update Actions are pinned to verified full commit SHAs; unrelated game workflows are not modified.

The read-only weekly GitHub workflow checks the policy and runs a redacted scan of reachable Git history. Potential matches cause a separate security workflow failure, not a site deployment failure. Findings are not automatically removed or rotated. Existing private keys and pairing schedules were not changed.


## Follow-up RPC privilege review (2026-12-21)

The public VAPID-key RPC and push-sync token validator are now executable only by `service_role`; browser clients use the `ptcg-push` Edge Function for the public VAPID key. The identity-sync RPC remains intentionally callable by `anon` because `sync_identity_supabase.py` uses the publishable key plus a high-entropy token derived from the private identity key; execution by `authenticated` has been removed. The six user-facing pairing RPCs remain `SECURITY DEFINER` with explicit caller/role checks and an empty search path; they were reviewed and left unchanged to preserve the admin/member workflows. RLS-enabled tables without policies remain closed to direct client access; no broad policies were added.
