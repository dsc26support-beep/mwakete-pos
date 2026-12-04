# handoff: live
branch: claude/beautiful-fermi-vdsx4j -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS + connect it to mwakete.com. Honest line: launch CANDIDATE, not production-ready (docs/ACCEPTANCE.md). User wants phone-first UI (Nexchar-style), working Mwakete link, and categories matching mwakete.com so a later integration needs no mapping.

## state
- Mwakete link v1 BUILT+pushed, vs FAKE only (tests/helpers/fake-mwakete.js). Never run live.
- Phone home DONE (<=699px tiles, scan screen). Set-up form fix DONE.
- Categories DONE+pushed (e396fba): js/categories.js (CategoryCore: Mwakete's 16 ids/labels, suggest, plan, rank, optionsHtml), js/categories-ui.js (one-time move flag settings.categoryMapV1, undo row categoryMapUndo, button #categoryUndo). Selects `select[data-category]` replace free text (add form, edit form, bulk #bulkCategory). csv.js maps via CategoryCore. till.js rail ordered by Mwakete rank. SW v50.
- Tests: unit 480/480; categories e2e 26; all package e2e + a11y pass. firebase-cloud e2e NOT run (needs emulators+Java). Camera faked.
- NOTHING deployed to Firebase (no valid login; user denied credential form/host adds).

## next-steps
1. AWAIT user: SKU/category how-to inside app (Help guide / hint under boxes) or leave? Don't add on-screen text without OK (user earlier stripped descriptions).
2. User deploys: `npx -y firebase-tools@latest login`, `deploy --only firestore:rules --project mwakete-pos`, then `--only hosting`.
3. Real phone camera test; live Mwakete test (POS_HUB=on, test seller, script.google.com reachable; docs/MWAKETE_INTEGRATION.md).
4. Later: signing relay, pull stock from Mwakete, replace keyword list with Mwakete's category register, subcategories.

## decisions
No secrets in files/Git. Mwakete data separate (mwOutbox); synced only on applied/duplicate/echo. Phone tiles reuse drawer tabs (data-go). Breakpoint 699px. Categories: store label text in product.category (no schema/rules change); user chose all 16, Mwakete list only, top level only, keyword suggestion on device, auto-move old typed categories (mitigated: confident matches only, undo kept device-only).

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python/node -e; use Write/Edit + scripts; commit with git commit -F. Push via scratchpad/push.sh. GitHub MCP retired; use gh REST. Fake camera canvas must repaint. #year hidden on phones: wait state "attached". Playwright waitForFunction with promise predicate was flaky for startup state: poll from Node. Capability test: Verified rows must cite existing tests.

## open-questions
Where to put SKU/category help; POS_HUB on? test seller? script.google.com allowance? legal review, real-device pilot, App Check, monitoring, tax review.
