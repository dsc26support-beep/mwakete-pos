# handoff: mwakete-pos-live
project: mwakete-pos
type: code
generated: 2026-12-14
goal: Camera scan on all phones + receipt share (WhatsApp/email) + user recs 2-5. Free only, tests green before deploy.

## state
- PR #1 MERGED into main. Others' #3 (marketplace link), #4 (help guides), #5 (install pop-up) also in main. Old branch claude/pensive-curie-l1iir1 is done; do not push to it.
- Current branch claude/post-merge-deploy-prep (from origin/main dea68e9), pushed, no PR needed yet.
- Regression on main 2026-12-14: unit 386, browser 25 suites, a11y 0, rules 50, cloud e2e all green.
- main SW cache = mwakete-pos-shell-v37. LIVE site last confirmed at cache v34 + rules (2026-12-03); security batch 2 + #3/#4/#5 NOT deployed.
- App Check: public reCAPTCHA v3 site key set, not enforced; owner registers secret key in console.
- Register 173 Verified / 15 Partial / 0 Missing.

## next-steps  <!-- resume here -->
1. User gives fresh Firebase one-time code: run scratchpad login-start.sh (prints link), then `npx -y firebase-tools@latest login '<code>'`. Creds lapse within hours; deploy right after.
2. Bump SW cache to v38 (pwa.test enforces FILES list), commit, deploy hosting (+rules only if changed), live checks: csp-check.js, scan-bundled e2e BASE_URL=https://mwakete-pos.web.app, sign-in answers.
3. Open draft PR for the bump; push only to a new branch.
4. User side: App Check secret in console then enforce later; real-phone pilot; Kiribati tax check (docs/TAX_NOTES.md unverified); Mwakete API contract.
5. Optional: 15 Partial rows (hardware/paid), activity-log cloud sync (DB v6).

## decisions
- Accepted/not changed (docs/SECURITY_REVIEW.md): device code label, PIN SHA-256 10k rounds, restore not forced pending, no rules check for payment customer, CSP script-src not narrowed, vendor not precached.
- Free only: no billing APIs (reCAPTCHA Enterprise stays disabled).
- Secrets never to me/Git; login codes used once, not stored.

## gotchas
- Bash hook: <=10 statements, <=500 chars, no heredocs/inline scripts; use Write/Edit.
- GitHub via `gh api` REST only.
- Sandbox blocks google.com/recaptcha; recaptchaReachable() preflight skips App Check then.

## open-questions
- Real-phone results; Mwakete API contract; whether anyone else deployed main.
