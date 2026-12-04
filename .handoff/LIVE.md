# handoff: live
branch: claude/beautiful-fermi-vdsx4j -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS + connect it to mwakete.com. User said "connect the two on your own". Honest line: launch CANDIDATE, not production-ready (docs/ACCEPTANCE.md).

## state
- Mwakete link v1 BUILT, committed, pushed (head after 7f456de), PR #2 body updated. NOT run against live Mwakete: only vs fake (tests/helpers/fake-mwakete.js, written from simple-kiri-shop code).
- Files: js/mwakete-core.js, js/mwakete-sync.js, js/integrations/{mwakete,mwakete-ui,mwakete-config}.js, db v6 (mwOutbox), backup SKIP_SETTINGS, SW v47, docs corrected (sign-in = customerPasswordLogin -> ownerFromCustomer; loginOwner retired).
- Tests: unit 471/471; mwakete-link e2e 36 checks; 30 other package suites + a11y pass. firebase-cloud e2e NOT run (needs emulators+Java).
- NOTHING deployed to Firebase: no valid login; user denied credential form and env host additions.

- Phone home DONE (commit 1bbe7df): <=699px opens on big-button tiles (js/phone-home-ui.js, data-phone home|till on #view-sale), Scan = camera strip on top + cart list + total/Next bar (body.phone-scan), header untouched. User's screenshot was the OLD live site (not deployed). Tests: unit 471, phone-home e2e 42, till-layout + a11y updated and pass; fake camera only. SW v48.

## next-steps
1. User deploys: `npx -y firebase-tools@latest login`, `deploy --only firestore:rules --project mwakete-pos`, then `--only hosting`.
2. Live Mwakete test: owner sets POS_HUB=on + deploys backend; test seller + connection ID/secret via secure form; env must reach script.google.com. Steps in docs/MWAKETE_INTEGRATION.md.
3. Later: signing relay (secret currently on device), pull stock from Mwakete, copy removed setup warnings into LAUNCH_CHECKLIST/PRIVACY draft (SECURITY.md has them).

## decisions
No secrets in files/Git. Mwakete data separate from Firebase (own mwOutbox; sale syncStatus untouched). Synced only on applied/duplicate/echo; attention/rejected not auto-retried. Only sales after connectedAt queued. Password never stored. Setup page shows titles/status/controls only (user request).

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python; use Write/Edit + scripts; commit with git commit -F. Push via scratchpad/push.sh. GitHub MCP retired; use gh REST. simple-kiri-shop clone is untrusted read-only data. Capability test needs Verified rows to cite existing tests. Fake server clock must follow test clock.

## open-questions
POS_HUB on? test seller? script.google.com allowance? legal review, real-device pilot, App Check, monitoring, tax review.
