# handoff: live
branch: claude/beautiful-fermi-vdsx4j -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS + connect it to mwakete.com. Honest line: launch CANDIDATE, not production-ready (docs/ACCEPTANCE.md). User wants a phone-first UI (Nexchar-style) and a working Mwakete link.

## state
- Mwakete link v1 BUILT+pushed, vs FAKE only (tests/helpers/fake-mwakete.js). Never run against live Mwakete.
- Phone home DONE+pushed: <=699px opens on big-button tiles (js/phone-home-ui.js; data-phone home|till on #view-sale), header untouched; Scan = camera strip + cart list + total/Next bar (body.phone-scan). Desktop/tablet unchanged.
- Set-up form fix DONE+pushed (b490fce): checkboxes aligned (.check rules in css/till.css), "Edition" -> "Business type". SW v49.
- Tests: unit 471/471; phone-home e2e 42; mwakete-link e2e 36; all package suites + a11y pass. firebase-cloud e2e NOT run (needs emulators+Java). Camera faked, no real-phone test.
- NOTHING deployed to Firebase (no valid login; user denied credential form/host adds). User's phone screenshots come from the live site; unclear which build is live.
- Last turn: user asked (screenshot of Products form) for instructions on creating a barcode/SKU and adding categories. I answered in chat only (no code change): SKU = scan or type printed barcode, or own unique code like TEA-250 (<=80 chars); Scan tile -> unknown barcode offers "Add as new product"; Category = free text <=40 chars, datalist suggestions, shows as till category row, "No category" bucket; Category box hidden when Business type lacks categories feature (data-feature="categories").

## next-steps
1. AWAIT user answer: add these instructions in-app (Help guides, js/help.js/official guides) or as a short hint under Barcode/SKU + Category boxes? They earlier asked to strip descriptions from setup page, so don't add hints without their OK.
2. User deploys: `npx -y firebase-tools@latest login`, `deploy --only firestore:rules --project mwakete-pos`, then `--only hosting`.
3. Real phone camera test; live Mwakete test (POS_HUB=on, test seller, script.google.com reachable; docs/MWAKETE_INTEGRATION.md).
4. Later: signing relay, pull stock from Mwakete.

## decisions
No secrets in files/Git. Mwakete data separate (mwOutbox); synced only on applied/duplicate/echo. Phone tiles reuse drawer tabs (data-go). Breakpoint 699px. Ask before adding on-screen descriptions.

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python; use Write/Edit + scripts; commit with git commit -F. Push via scratchpad/push.sh. GitHub MCP retired; use gh REST. Fake camera canvas must repaint. #year hidden on phones: wait state "attached". Capability test needs Verified rows to cite existing tests.

## open-questions
Where to put SKU/category help; POS_HUB on? test seller? script.google.com allowance? legal review, real-device pilot, App Check, monitoring, tax review.
