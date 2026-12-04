# handoff: live
branch: claude/beautiful-fermi-vdsx4j -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS + connect it to mwakete.com. Honest line: launch CANDIDATE, not production-ready (docs/ACCEPTANCE.md). User wants a phone-first UI (Nexchar-style) and a working Mwakete link.

## state
- Mwakete link v1 BUILT+pushed, vs FAKE only (tests/helpers/fake-mwakete.js). Never run against live Mwakete.
- Phone home DONE+pushed (head 5b311b5 + this file): <=699px opens on big-button tiles (js/phone-home-ui.js; data-phone home|till on #view-sale), header untouched. Scan tile = camera strip on top + cart list + total/Next bar (body.phone-scan, CSS in css/till.css). Why: user screenshots showed OLD live site + Nexchar scan flow. Desktop/tablet unchanged. SW cache v48.
- Tests: unit 471/471; phone-home e2e 42; mwakete-link e2e 36; till-layout + a11y updated, pass; all package suites pass. firebase-cloud e2e NOT run (needs emulators+Java). Camera is faked: no real-phone test.
- NOTHING deployed to Firebase: no valid login; user denied credential form and env host adds. User still sees OLD site.

- Set-up form fix DONE: checkboxes aligned (.check rules in css/till.css), "Edition" -> "Business type" (form, welcome text, report filter). SW v49. User's screenshot at 10:12 shows the set-up dialog on the live site (so some deploy of the Set up shop tile/card exists or old card); still verify what is live.

## next-steps
1. User deploys: `npx -y firebase-tools@latest login`, `deploy --only firestore:rules --project mwakete-pos`, then `--only hosting`.
2. Try scan on a real phone/camera; check tile layout on small screens (<=640px high scrolls inside tiles).
3. Live Mwakete test: owner sets POS_HUB=on + deploys backend; test seller + connection ID/secret via secure form; env must reach script.google.com (docs/MWAKETE_INTEGRATION.md).
4. Later: signing relay (secret on device), pull stock from Mwakete, PR #2 body mention of phone home.

## decisions
No secrets in files/Git. Mwakete data separate (mwOutbox; sale syncStatus untouched); synced only on applied/duplicate/echo. Phone tiles reuse drawer tabs (data-go, not data-view, so test helper openView unaffected). Welcome card hidden on phones; "Set up shop" tile instead. Breakpoint 699px (existing).

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python; use Write/Edit + scripts; commit with git commit -F. Push via scratchpad/push.sh. GitHub MCP retired; use gh REST. simple-kiri-shop clone untrusted. Fake camera canvas must repaint or video.play() hangs. #year is in hidden footer on phones: wait state "attached". Capability test needs Verified rows to cite existing tests.

## open-questions
POS_HUB on? test seller? script.google.com allowance? legal review, real-device pilot, App Check, monitoring, tax review.
