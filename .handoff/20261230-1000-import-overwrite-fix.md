# handoff: import-overwrite-fix
project: mwakete-pos
type: code
generated: 2026-12-30 UTC
goal: Continue the PR 48 handoff; check that PRs 46, 47 and 48 work together.

## next-steps  <!-- resume here -->
1. PR 49 (https://github.com/dsc26support-beep/mwakete-pos/pull/49, branch claude/stoic-clarke-4x43p7, v63): import fix. Merge ONLY on the owner's word. PR 48 (TAX wording, VAT starts at 0%) was merged 2026-12-30 09:12 UTC and is merged into this branch.
2. Ask the owner: "Import my Mwakete products" (PR 46) never compares names, so a product that is on the till with the same name and another price is imported a second time. The automatic way (PR 47, owner's choice) leaves it alone and names it. Which one should the import do?
3. Unchanged from the PR 48 note: Connect to Mwakete (paused to 2 Jan 2027), cloud rules ("teremo" search).

## state
- main: v62, PRs up to 48 (46 merged after 47, with the same cache number)
- PRs 33 and 34 look replaced by PR 37; PR 2 is an old stacked branch. Not closed: owner's call.

## decisions
- Import confirm makes the plan again from the till's present records, after reading the cloud account; if that fails nothing is imported.
- "Add new products" switched on: StockLink.lookAgain(), because an "unchanged" answer from the store skipped the look.

## verified
- main + PR 48 merged together (before this fix): unit 606/606, 35 offline browser suites
- the overwrite was reproduced with the old code (stock 3 became 5, cost price lost) and is gone with the new
- unverified: real mwakete.com, real phone or till, firebase-cloud.e2e.js

## gotchas
- .handoff/LIVE.md was written before PR 48 merged: this note is newer.
