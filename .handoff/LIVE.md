# handoff: mwakete-pos-live
project: mwakete-pos
type: code
generated: 2026-12-14
goal: Camera scan on all phones + receipt share (WhatsApp/email) + user recs 2-5. Free only, tests green before deploy.

## state
- PR #1 (dsc26support-beep/mwakete-pos) MERGED into main on 2026-12-14; all my commits (up to 0262e25) are in main. Branch claude/pensive-curie-l1iir1 also got other people's commits (#3 marketplace link + Digital Asset Links, #4 Help & guides) merged on top. Do NOT push more to that branch or reopen the PR; new work = new branch from origin/main.
- Local checkout is behind origin/main (fetch + new branch before any edit).
- Register 173 Verified / 15 Partial / 0 Missing. Tests last green: unit 385, browser 25 suites, a11y 0, rules 50, cloud e2e (before #3/#4, rerun after pulling main).
- LIVE (as of 2026-12-03): hosting cache v34 + rules. NOT confirmed deployed: security batch 2 + SW cache v35, and main's new #3/#4 changes. Firebase CLI creds lapse within hours; needs user's one-time code (login-start.sh prints link, then `firebase login <code>`).
- App Check: public reCAPTCHA v3 site key set in firebase-config.js, not enforced; owner registers secret key in console.

## next-steps  <!-- resume here -->
1. `git fetch; git checkout -b <new> origin/main`; run regress.sh (scratchpad) on main; bump SW cache past whatever main has; deploy hosting (+rules if changed) after fresh login; live checks (csp-check.js, scan-bundled e2e BASE_URL live).
2. User: App Check secret key in console + enforce later; real-phone pilot (camera, share, printer); Kiribati tax check; Mwakete API contract.
3. Optional: 15 Partial rows (hardware/paid), activity-log cloud sync (DB v6), screen-reader test.

## decisions
- Accepted/not changed (docs/SECURITY_REVIEW.md): device code label, PIN hash SHA-256 10k, restore not forced pending, no rules check for payment customer/customers updatedAt, CSP script-src not narrowed, vendor not precached.
- Free only: no billing APIs.

## gotchas
- Bash hook: <=10 statements, <=500 chars, no heredocs/inline scripts; use Write/Edit.
- GitHub via `gh api` REST only (no MCP github tools).
- reCAPTCHA reachable path untestable in sandbox.

## open-questions
- Was main (#3/#4) deployed by someone else? Real-phone results; Mwakete API contract.
