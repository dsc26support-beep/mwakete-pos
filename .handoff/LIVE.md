# handoff: mwakete-pos-live
project: mwakete-pos
type: code
generated: 2026-12-03
goal: Camera scan on all phones + receipt share (WhatsApp/email) + user recs 2-5 done autonomously. Free only, all tests green before each deploy.

## state
- Branch claude/pensive-curie-l1iir1 pushed (draft PR #1, body refreshed 2026-12-03). Register: 173 Verified / 15 Partial / 0 Missing.
- LIVE = hosting cache v34 + current rules. COMMITTED NOT DEPLOYED: security batch 2 + SW cache v35 (approval-PIN to change limits, refund re-check, restore keeps newer, verifyStaff on start, firebase.json ignore md/log, vendor/LICENSES.txt hashes, held sale repriced).
- Docs done: CHANGELOG, SECURITY_REVIEW (second pass + accepted list), TESTING, README counts, PR body.
- Tests green twice (unit 385, browser 25 suites, a11y 0, rules 50, cloud e2e).
- DEPLOY BLOCKED: Firebase CLI creds lapse within hours. Pending sign-in session ID 265C7 (link given to user); needs user's one-time code -> `npx -y firebase-tools@latest login <code>` -> deploy hosting.
- App Check: public site key set, not enforced; owner registers secret key in console.

## next-steps  <!-- resume here -->
1. Deploy when user sends code (or new link via login-start.sh in scratchpad): deploy --only hosting, then csp-check.js + scan-bundled e2e with BASE_URL live.
2. User: register reCAPTCHA v3 secret in Firebase console App Check, test on phone, enforce later; real-phone pilot (camera, share, printer); Kiribati tax check; send Mwakete API contract.
3. Optional later: 15 Partial rows (hardware/paid items), cloud sync of activity log (DB v6), screen-reader test.

## decisions
- Not changed on purpose (documented in SECURITY_REVIEW): device code label; PIN hash stays SHA-256 10k; restore does not force pending; rules do not check payment customer exists / customers updatedAt; CSP script-src not narrowed; vendor not precached.
- Free only: no billing APIs (reCAPTCHA Enterprise not enabled).

## gotchas
- Bash hook: <=10 statements, <=500 chars, no heredocs/inline scripts; use Write/Edit. regress.sh in scratchpad runs everything (grep FAILED).
- Firebase login: code via `firebase login <code>` after login-start.sh printed the link; background fifo fails.
- reCAPTCHA reachable path untestable in sandbox (proxy blocks google.com/recaptcha).
- GitHub: no MCP github tools; use `gh api` REST (PATCH body via -F body=@file).

## open-questions
- Real-phone results; Mwakete API contract; App Check enforcement timing.
