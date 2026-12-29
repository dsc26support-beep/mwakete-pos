# handoff: till-ux-fixes (LIVE)
project: mwakete-pos
type: code
generated: 2026-12-29 23:55 UTC
goal: Small till UX fixes the owner requests from screenshots of the live site; each via PR, owner approves the merge.

## next-steps  <!-- resume here -->
1. Business setup PR (v59, branch claude/fervent-keller-xiys7z): merge only on owner yes. After it is live: owner presses Connect to Mwakete and sends the reason shown; real cause still unknown (owner is signed in; suspects: unverified email, or marketplace refusing tokens of project mwakete-pos).
2. Credit: owner told to try Wholesale "On account" with made-up customers first (Accounts page warns ledger not production-ready). Loyalty/discounts: not built, plan first.
3. PR 38 is dependabot's (deploy workflow bump), not ours; untouched.

## state
- live: PR 36 (split payment in dropdown, "Set Up Now" link), PR 37 v54 (Remove -> X -> confirm, phone cards, full Add form, suggested category)
- live: PR 39 v55 (customer box, price lists), PR 41 v56 (35 help guides), PR 42 v57 (shop name in header, heading, tab, footer), PR 43 v58 (pack sizes in Edit; pack ids kept so held sales still resolve). Branch restarted from main.

## decisions
- Customer box: owner thought "Walk-in only" was a fault; list was just empty. Search by name/phone + quick add at the till; Walk-in stays default (fast queue).
- Hidden select#saleCustomer stays source of truth: quotes, hold, wholesale read/set it. UI in js/customer-picker-ui.js
- Hold clears the customer, resume restores: before, next sale could be saved under the wrong name.
- Price lists: owner is Wholesale. Could not price existing products; now Set prices sheet (percent fill, then by hand; js/price-sheet-ui.js) + boxes in Edit. Till box hidden with no lists. List price does not follow later base price changes (stated on screen).
- Same person = same name AND phone; families share phones.
- Credit exists in Wholesale (On account), owner now on Wholesale: check if enough before building. Not in Retail; customer details are device-only, so balances across tills need a design. No money rules without a plan.
- Guides: tests/guides-current.test.js ties guide wording to button labels; update js/guides.js with every UI change.
- Business name: header said Mwakete because no name was saved (logo saves alone, name needs Save settings); so empty name -> header link. Owner wants no "Mwakete POS" subtitle.
- Setup: drop-downs, store open rest closed, one Mwakete section, Google box under Advanced (owner chose). Owner had pasted mwakete.com own script URL there: refused + removed.
- Verification link: owner skipped the question; symptom unknown. Page itself loads fine.
- Split: two methods, second pays the rest; cash first or last. Rules still allow 4 lines.
- Remove needs X + confirm: one tap used to delete, also in the cloud on next sync.
- Category SUGGEST only, tap to accept; shop's own filing first, then word list by marketplace id.
- Working style: clarifying questions before builds, short plan, plain language.

## verified
- setup PR: unit 569/569; 33 offline browser suites; axe scan
- unverified: firebase emulator suites (firebase-cloud.e2e.js edited, never run); any real phone/till

## gotchas
- Bash hook: <=10 separators, <=500 chars -> script files
- Cache version asserted in tests/mwakete-push.frontend.test.js: bump with service-worker.js
- New js file needs index.html script tag + service-worker FILES
- a11y test needs axe-core on NODE_PATH (not in repo); fails ~1 in 3 on refund row, main too
- brandsync + a11y can fail under parallel load; rerun alone
- #saleCustomer is hidden: tests use selectOption(..., { force: true })
- Preview/new installs start in Counter: no customer box there
- Merge to main auto-deploys the live site

## open-questions
- Tax exempt still only settable when adding a product, not in Edit: offered to owner 2026-12-29
- Price list names are device-only; other tills do not get them
- Kiribati words babai, kamaimai, tibuta: owner to confirm / add more
- Owner had 2 sales waiting to sync, no cloud account set up yet
- Older backlog: .handoff/20261125-0900-capability-checklist.md (may be stale)
- Firebase Phase A pilot (PR 24, default OFF): admin must deploy firestore.rules + create owner invite; see git history of this file
