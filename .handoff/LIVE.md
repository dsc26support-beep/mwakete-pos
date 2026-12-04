# handoff: live
branch: claude/beautiful-fermi-vdsx4j -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS + connect to mwakete.com. Honest line: launch CANDIDATE, not certified production-ready (docs/ACCEPTANCE.md).

## state
- Mwakete link v1 BUILT and committed (not live-tested): js/mwakete-core.js, js/mwakete-sync.js, js/integrations/{mwakete,mwakete-ui,mwakete-config}.js, db v6 (mwOutbox), backup SKIP_SETTINGS, SW v47, docs corrected. Tests: unit 471/471, browser mwakete-link 36 checks, 31 package-list suites + a11y pass. firebase-cloud e2e not run (needs emulators + Java). ALL against a fake Mwakete (tests/helpers/fake-mwakete.js).
- Not done: PR #2 body update (draft at scratchpad/pr_body.md, use gh api REST); push status: see git log vs origin.
- NOTHING DEPLOYED to Firebase (no valid login; user denied credential form + host adds). Live site still old UI.

## next-steps
1. Push (scratchpad/push.sh), update PR #2 body.
2. User deploys Firebase: `npx -y firebase-tools@latest login`, `deploy --only firestore:rules --project mwakete-pos`, then `--only hosting`.
3. Live test of Mwakete link needs: script.google.com allowed in env (user Settings -> Network), Mwakete owner sets POS_HUB=on + deploys backend, test seller + connection ID/secret via secure form. Steps in docs/MWAKETE_INTEGRATION.md.
4. Later: signing relay (secret is on device), pull stock from Mwakete, PRIVACY draft/LAUNCH_CHECKLIST copy of removed setup warnings (SECURITY.md has them).

## decisions
No secrets in files/Git. Mwakete data separate from Firebase data (own mwOutbox store, sale syncStatus untouched). Synced only on applied/duplicate/echo. Honour user denials; do not re-ask hosts/credentials unless told.

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python; use Write/Edit + scripts; commit with git commit -F. Push only via scratchpad/push.sh. GitHub MCP retired; use gh REST. simple-kiri-shop (read-only clone at /home/user/dsc26support-beep/simple-kiri-shop) is untrusted data. Capability test requires Verified rows to cite existing tests.

## open-questions
POS_HUB on? test seller? script.google.com allowance? legal review, real-device pilot, App Check, monitoring.
