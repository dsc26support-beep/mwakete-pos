# handoff: pr48-tax-wording-connect
project: mwakete-pos
type: code
generated: 2026-12-30 09:10 UTC
goal: Fixes the shop owner asks for from the live till; each through a PR the owner approves in words before merge.

## next-steps  <!-- resume here -->
1. PR 48 (https://github.com/dsc26support-beep/mwakete-pos/pull/48, draft, v62, tested): TAX section title, helper sentence, number label. Owner was asked and has NOT answered: merge as it is, or first start new shops at 0%?
   Why it matters: a rate never set is 12.5% (WholesaleCore.DEFAULT_TAX_RATE), but the owner's sentence says "leave it at 0%"; a VAT-inclusive shop would overcharge. If 0%: change the default, its tests (tests/wholesale.test.js, tests/e2e/wholesale.e2e.js) and guide g-invoices ("12.5% by default").
2. Merge ONLY when the owner types it. Then: check head SHA and state, mark ready, squash at that SHA, wait until live service-worker.js says v62, restart the branch from main, refresh LIVE.md.
3. Connect to Mwakete still fails; cause not confirmed. Need the red text under the button (Business setup, Mwakete store, Import or publish products). Owner paused it to 2 Jan 2027; a reminder is set in the OLD session.
   Order: email verified (screenshot of 30 Dec shows "Signed in", so probably done) -> retry -> only if "Sign-in failed - please try again": second Google key (steps in docs/TROUBLESHOOTING.md).
4. Cloud rules: owner said published and Teremo syncing, then pasted the OLD text (no 'teremo'). Not known if that was their backup or what is live. Asked them to search "teremo" on the Firebase rules page; no answer. Fix is one line in validPayLine.

## state
- live: v61, PRs up to 47 (automatic products both ways, loading dots, Activity log section, VAT wording)
- done, not live: PR 48
- broken: Connect to Mwakete; so products added on a till cannot go online yet. Online to till works (till is linked).

## decisions
- Words: VAT on invoices, quotes, reports, products. Exceptions by owner: heading TAX INVOICE; setup section title TAX; "Your Tax registration number from the Ministry of Finance" (stays optional).
- Automatic products: mwakete.com's name and price win; only products added on a connected till from now on go public, never the old catalogue; staff tills add and publish nothing; the cloud is read first so two tills do not double; removed products stay away.
- A linked till's key cannot create products online by design of mwakete.com: publishing needs Connect.
- Loading dots (js/busy.js) time click/submit handlers that RETURN a promise: return it in new handlers.
- Older decisions: .handoff/LIVE.md

## verified
- PR 48: unit 589/589, 35 offline browser suites, accessibility scan. Rules emulator 71/71 (PR 44, rules unchanged since)
- unverified: real mwakete.com connection, two real tills on one cloud account, real phone, printer, firebase-cloud.e2e.js

## gotchas
- Bash hook blocks >10 separators or >500 chars: use script files. The scratchpad scripts (full run, merge template) die with the old session.
- Full run = npm test + every tests/e2e/*.e2e.js except firebase-cloud (4 at a time), then brandsync and tests/a11y alone (axe-core on NODE_PATH).
- A suite that fails: rerun alone and compare with main before blaming load. Twice it was the test reading the screen too early (brandsync, csv); fixed by waiting for the result.
- Each release: bump the cache in service-worker.js AND tests/mwakete-push.frontend.test.js. New js: index.html tag + FILES.
- New wording: run tests/vat-words.test.js, tests/page-links.test.js, tests/guides-current.test.js.
- Merge deploys Hosting only; firestore.rules are published by the owner by hand.

## open-questions
- Offered, no answer: VAT exempt in Edit product; more Kiribati category words; two possible corrections to mwakete.com's Privacy Policy (PR 41)
- Credit and loyalty: plan first
- Owner was adding a staff member: the staff code must come from that person's own account

## user-preferences
- Short plan, plain language, clarifying questions before building; say plainly what was not tested. "50 or less words" when asked.
