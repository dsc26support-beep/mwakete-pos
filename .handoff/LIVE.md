# handoff: products-and-checkout-ux
project: mwakete-pos
type: code
generated: 2026-12-27 02:56 UTC
goal: Small till UX fixes the owner requests from screenshots of the live site; each via PR, owner approves the merge.

## next-steps  <!-- resume here -->
1. Customer box PR (branch claude/fervent-keller-xiys7z, v55): merge only on owner's yes.
1b. Owner also wants credit sales + loyalty/discounts for customers: NOT built, plan first (credit exists in Wholesale only; customer details are device-only, so balances across tills need a design).
2. If owner sends Kiribati product words + categories: add to WORDS in js/category-suggest.js, extend tests/category-suggest.test.js, bump cache.
3. If owner reports a phone problem with photo upload, Remove/X or split sale: reproduce first; none was tried on a real device.

## state
- done, live (PR 36, v53): split payment in the payment dropdown; "Set Up Now" sync link
- done (PR 37, v54): merged as 90018af; live site checked, serves v54
  - product Remove -> X -> confirm; green Edit below; product cards on phones
  - Add form: category + picture in all editions, other Edit fields under "More details"; category suggested from name

## decisions
- Split: checkbox removed, two methods, second pays the rest; cash first or last. Saved format unchanged; rules still allow 4 lines.
- Sync text "Your sales are saved on this device only. Set Up Now" -> #cloudPanel. Owner cut the second sentence.
- Remove: X appears only after tapping Remove, then asks. Why: buttons too close on mobile; one tap deleted at once, and in the cloud on next sync.
- Cards under 740px, same buttons on computer: table was cut off; one layout for staff.
- Category SUGGEST only, tap to accept; rejected: auto-fill. Shop's own filing first, then word list keyed by marketplace id (renamed labels follow). Offline, sends nothing.
- Category list rendered in catalogue-ui.js, not retail-ui.js: Counter edition had an empty list.
- Reorder level moved into "More details" (owner chose "everything in Edit", folded).
- Customer box: search + quick add at till, Walk-in stays default. Hidden select#saleCustomer stays the source of truth (quotes, hold, wholesale read/set it).
- Hold sale clears the customer, resume restores: before, next sale could get the wrong name.
- Working style: clarifying questions before builds, short plan, plain language.

## verified
- works: unit 561/561; 30 offline browser suites; axe scan
- unverified: firebase emulator suites (firebase-cloud.e2e.js edited for new remove steps, never run); real phone/till

## gotchas
- Bash hook: <=10 separators, <=500 chars -> script files
- Cache version asserted in tests/mwakete-push.frontend.test.js: bump with service-worker.js
- New js file needs index.html script tag + service-worker FILES
- a11y test needs axe-core on NODE_PATH (not in repo)
- brandsync + a11y suites can fail when run in parallel; rerun alone before blaming a change
- Merge to main auto-deploys the live site
- mwakete-pos.web.app allowed in Default environment; gstatic/mwakete.com blocked, harmless in tests

## git
- branch claude/fervent-keller-xiys7z: merged; restart from main for new work

## open-questions
- Kiribati words babai, kamaimai, tibuta: owner to confirm / add more
- Owner had 2 sales waiting to sync, no cloud account set up yet
- Older backlog: .handoff/20261125-0900-capability-checklist.md (may be stale)
- Firebase Phase A pilot (PR 24, default OFF): admin must deploy firestore.rules + create owner invite; notes in git history of .handoff/LIVE.md
