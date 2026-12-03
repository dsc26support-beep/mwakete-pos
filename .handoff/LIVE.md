# handoff: mwakete-pos-live
project: mwakete-pos
type: code
generated: 2026-12-03
goal: Camera scan on all phones + receipt share (WhatsApp/email) + user recs 2-5 done autonomously. Free only, all tests green before each deploy.

## state
- Branch claude/pensive-curie-l1iir1 pushed (draft PR #1). LIVE site = hosting cache v34 + rules from 2026-11-26/12-02.
- COMMITTED NOT DEPLOYED: security batch 2 + SW cache v35: PIN needed to change approval limits; refund re-check after approval + submit guard; backup restore keeps newer products/customers (BackupCore.keepExisting); FirebaseBackend.verifyStaff() on start (removed staff lose business, role refreshed); firebase.json ignore **/*.md,**/*.log; vendor/README.md -> vendor/LICENSES.txt with SHA-256 (tests/vendor.test.js); held sale resumes at shelf price.
- Regression green twice (unit 385, browser 25 suites, a11y 0, rules 50, cloud e2e incl. removed-staff-after-reload).
- DEPLOY BLOCKED: Firebase CLI creds expired again (they lapse within hours). New login started; session ID 265C7; waiting for user's one-time code. Then `firebase login <code>` (state persists), deploy hosting (+rules if changed), live checks.
- App Check: site key set (public), NOT enforced; user must register secret key in console. Preflight skips App Check if reCAPTCHA unreachable.

## next-steps  <!-- resume here -->
1. Get fresh code from user -> `npx -y firebase-tools@latest login <code>` -> deploy hosting -> csp-check.js + scan-bundled e2e (BASE_URL live).
2. Rules batch (needs rules deploy): customers updatedAt guard; payments only for existing customers; tests in tests/rules.
3. Docs: README test counts (unit 385, 25 browser suites), CHANGELOG, TESTING, CAPABILITY_REGISTER, SECURITY.md/SECURITY_REVIEW.md (mark fixed vs accepted), PR #1 body.
4. User tasks: register reCAPTCHA secret in App Check console; real-phone pilot; Kiribati tax check; Mwakete API contract.

## decisions
- Not changed on purpose: restore does not force records to pending (re-sending synced records would be rejected by rules); device code stays a label; PIN hash stays 10k-round SHA-256 (migration needed); CSP script-src not narrowed (cannot test reCAPTCHA here); vendor not precached (MBs on slow links; cached on first use).
- Free only: no billing APIs.

## gotchas
- Bash hook: <=10 statements, <=500 chars, no heredocs/inline scripts; use Write/Edit. regress.sh in scratchpad runs everything (grep FAILED).
- login-start.sh prints link; code later via `firebase login <code>` (fifo approach fails).
- Cloud-reachable-only items cannot be tested in sandbox (google.com/recaptcha blocked).
- Top-level const not on window; new synced fields need rules + productToCloud/CATALOGUE.

## open-questions
- Real-phone App Check/camera/share results; Mwakete API contract.
