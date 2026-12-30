# handoff: import-overwrite-fix
project: mwakete-pos
type: code
generated: 2026-12-30 UTC
goal: Continue the PR 48 handoff; check that PRs 46, 47 and 48 work together.

## next-steps  <!-- resume here -->
1. Two PRs wait for the owner's word. Merge ONLY on it:
   - PR 48 (branch claude/fervent-keller-xiys7z, v62): TAX wording. Open question: merge as is, or first start new shops at 0%? See 20261230-0910-pr48-tax-wording-connect.md on that branch.
   - This branch (claude/stoic-clarke-4x43p7, v63): import fix. Whichever merges second conflicts on the cache line (service-worker.js, tests/mwakete-push.frontend.test.js) and the top of docs/CHANGELOG.md: keep v63 and both changelog entries.
2. Ask the owner: "Import my Mwakete products" (PR 46) never compares names, so a product that is on the till with the same name and another price is imported a second time. The automatic way (PR 47, owner's choice) leaves it alone and names it. Which one should the import do?
3. Unchanged from the PR 48 note: Connect to Mwakete (paused to 2 Jan 2027), cloud rules ("teremo" search).

## state
- live: v61, PRs up to 47 and 46 (46 merged after 47, with the same cache number)
- PRs 33 and 34 look replaced by PR 37; PR 2 is an old stacked branch. Not closed: owner's call.

## decisions
- Import confirm makes the plan again from the till's present records, after reading the cloud account; if that fails nothing is imported.
- "Add new products" switched on: StockLink.lookAgain(), because an "unchanged" answer from the store skipped the look.

## verified
- main + PR 48 merged together (before this fix): unit 606/606, 35 offline browser suites
- the overwrite was reproduced with the old code (stock 3 became 5, cost price lost) and is gone with the new
- unverified: real mwakete.com, real phone or till, firebase-cloud.e2e.js

## gotchas
- .handoff/LIVE.md is changed on PR 48's branch: not touched here, to avoid a conflict.
