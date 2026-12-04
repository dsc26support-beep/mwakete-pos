# handoff: live
branch: claude/beautiful-fermi-vdsx4j -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS + connect it to mwakete.com. Honest line: launch CANDIDATE, not production-ready (docs/ACCEPTANCE.md). User wants phone-first UI (Nexchar-style), working Mwakete link, categories matching mwakete.com, and in-app help for SKU/categories.

## state
- Mwakete link v1 BUILT+pushed, vs FAKE only (tests/helpers/fake-mwakete.js). Never run live.
- Phone home DONE. Set-up form fix DONE.
- Categories DONE (e396fba): js/categories.js (CategoryCore: Mwakete's 16, suggest, plan), js/categories-ui.js (one-time move, undo). Selects replace free text.
- Help guide DONE+pushed (318a743): js/guides.js new `g-sku-categories` (Inventory), g-add-products links to it, g-barcode camera line corrected. tests/tier-guides.test.js updated. SW v51. User chose Help guide (not on-screen hints) to keep product screens text-free.
- Tests: unit 480/480; all package e2e pass; a11y passed on 3 re-runs but failed once on first run ("4 !== 0", cause not captured, not reproduced). firebase-cloud e2e NOT run (needs emulators+Java). Camera faked.
- NOTHING deployed to Firebase (no valid login; user denied credential form/host adds).

## next-steps
1. User deploys: `npx -y firebase-tools@latest login`, `deploy --only firestore:rules --project mwakete-pos`, then `--only hosting`.
2. Real phone camera test; live Mwakete test (POS_HUB=on, test seller, script.google.com reachable; docs/MWAKETE_INTEGRATION.md).
3. If a11y flakes again, capture the violations list.
4. Later: signing relay, pull stock from Mwakete, replace keyword list with Mwakete's category register, subcategories.

## decisions
No secrets in files/Git. Mwakete data separate (mwOutbox); synced only on applied/duplicate/echo. Phone tiles reuse drawer tabs (data-go). Breakpoint 699px. product.category stores label text (no schema/rules change). Categories: all 16, Mwakete list only, top level only, on-device keyword suggestion, auto-move old typed categories with device-only undo.

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python/node -e; use Write/Edit + scripts; commit with git commit -F. Push via scratchpad/push.sh. GitHub MCP retired; use gh REST. Fake camera canvas must repaint. #year hidden on phones: wait state "attached". Playwright waitForFunction with promise predicate flaky for startup state: poll from Node. Capability test: Verified rows must cite existing tests.

## open-questions
POS_HUB on? test seller? script.google.com allowance? legal review, real-device pilot, App Check, monitoring, tax review.
