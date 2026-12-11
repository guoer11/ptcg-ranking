# Phase 3 security hardening (2026-12-11)

CSP is enforced on the five PTCG pages. Existing inline scripts use content hashes; no unsafe-inline or unsafe-eval for scripts. HTTPS image/connect origins remain broad for compatibility. Inline styles remain enabled. GitHub Pages meta CSP cannot enforce frame-ancestors or HTTP-only headers. Other games in this repository and origin isolation across repositories are not changed.

The exact browser Supabase bundle (2.120.0) is pinned with SRI verified against the npm distribution. Browser dependency updates require reviewing the HTML, CSP and SRI together. Dependabot creates reviewable updates, not automatic merges. PTCG deployment and data-update Actions are pinned to verified full commit SHAs; unrelated game workflows are not modified.

The read-only weekly GitHub workflow checks the policy and runs a redacted scan of reachable Git history. Potential matches cause a separate security workflow failure, not a site deployment failure. Findings are not automatically removed or rotated. Existing private keys and pairing schedules were not changed.
