# handoff: live
branch: claude/beautiful-fermi-vdsx4j -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2 activity.

## goal
User: "Read and complete the POS according to document" (Master Capability Dev Reference PDF). User chose "recommended": adopt other branch as main line, verify + close gaps. Never claim production-ready without evidence.

## state
- My branch = other branch tree + docs/TAX_REVIEW.md (merge commit keeps history). My wholesale PR3 purchasing dropped (dup) but kept in tag backup-pr3-a9f6a27.
- Verified here: unit 386/386, 26 browser suites, rules 50/50 (emulator), cloud e2e (emulator), a11y pass.
- Cloud e2e failed first only because sandbox blocks gstatic CDN; fixed via FIREBASE_SDK_DIR local SDK (scratchpad/fbsdk).
- Added: tests/capability.test.js (Verified rows must cite existing test), 55 rows re-evidenced, e2e/cart.e2e.js, sign-out step in firebase-cloud e2e, docs/ACCEPTANCE.md (8 demonstrated/15 partial/2 not), TESTING + CHANGELOG notes.

## next-steps
1. Wait for user; offered POS-069 (per-product customer price) + POS-156 (second admin role); both touch firestore.rules -> rerun rules + cloud e2e.
2. Handle PR #2 comments/CI if events arrive.
3. Other branch's open review findings (see its LIVE.md history): PIN to change approval limits, refund duplicate guard, PBKDF2 PIN, narrow CSP, precache vendor/*, Code.gs auth.

## decisions
Firebase via adapter (user supplies config); link-based messaging; Mwakete safe boundary only; free only; tax 12.5%.

## gotchas
- Bash hook: <=10 statements, <=500 chars, no inline python/heredocs; use Write + script.
- push via scratchpad/push.sh (sixth-sense override authorised).
- e2e needs NODE_PATH=$(npm root -g); cloud e2e: scratchpad/run_cloud_e2e.sh.
- Untracked .handoff/*auto-snapshot.md are hook output; do not commit.
- Only push my branch; never push other session's branch.

## open-questions
Blocked on user/hardware: real phone pilot, printer, App Check secret + enforcement, monitoring, off-device backup drill, Cloud Functions (paid), Mwakete API contract, SMS/email/WhatsApp provider, tax review, production deploy verification.
