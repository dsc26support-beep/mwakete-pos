# handoff: import-overwrite-fix
project: mwakete-pos
type: code
generated: 2026-12-30 UTC
goal: Continue the PR 48 handoff; check that PRs 46, 47 and 48 work together.

## next-steps  <!-- resume here -->
1. PR 49 is merged and live (v63), on the owner's word. The follow-up PR from branch claude/stoic-clarke-4x43p7 (v64) makes the import leave out and name a product with the same name (owner's choice). Merge ONLY on the owner's word.
   The same PR adds product photos on Quick sale and in the cart (js/photos.js). Owner's choices: small photo beside the name, first letter when there is none, a small offline copy of online photos, a switch in Business setup. Copies are NOT in the product record: a data: picture there counts as the shop's own and is uploaded.
   Not seen with real mwakete.com photos: whether its photo host allows the small version and the copy (it falls back to the full photo, then to the letter).
2. Owner to check the VAT rate on each till that adds VAT (it starts at 0% since PR 48).
3. Unchanged from the PR 48 note: Connect to Mwakete (paused to 2 Jan 2027), cloud rules ("teremo" search).

## state
- live: v63, PRs up to 49 (46 merged after 47, with the same cache number)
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
