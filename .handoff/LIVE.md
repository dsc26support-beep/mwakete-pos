# handoff: mwakete-integration (LIVE)
project: mwakete-pos (+ simple-kiri-shop = marketplace)
type: code
generated: 2026-12-30 ~23:50 UTC
goal: POS + mwakete.com as one dependable system. Owner approves every merge in words; drafts only.

## next-steps  <!-- resume here -->
1. Step 2 of docs/STOCK_PLAN.md BUILT (v66, draft PR from this branch). Merge only on the owner's word. Owner chose: online count wins.
2. Then steps 3 (remove older sync), 4 (warn on a till that shares no stock), 5 (write the rule down; stores pilot stock = copy only). One PR each.
3. After the plan: D3 per-store POS_HUB, item 4 (buyer contact on held orders), item 5 (faster sync), D6 (outbox off). Confirm each with owner first.
4. Hub push: suggested to skip, till codes do more. No yes in words yet.

## state
- live: POS v65 (checked on the site); marketplace backend aud1-2026-12-30, script version 119
- merged: POS 52, 54, 55, 56; marketplace 288, 293, 294. Closed: POS 51 (replaced by 52)
- not live: firestore.rules changes (owner publishes by hand; stores pilot OFF, no rush)
- open, not from this session: POS 53 (Edit button size), 33, 34, 38, 40

## decisions (why)
- Owner: Claude runs all tests; no live test by owner needed when they pass. In memory, CLAUDE.md, docs/INTEGRATION_TEST.md. Merges still need owner's word.
- Test stores: DSC26, Mote Nakau Fishing. Others may be real sellers. Pick & Pay is off in both, Mote Nakau Fishing shows no products: owner told, their choice.
- Step 1 (56): Edit product, bulk, CSV import, stock take saved the whole product from when the screen opened, wiping sales in between from the count. Now only what changed, stock as a difference (POSDB.saveProduct, addStock). tests/product-save.test.js guards it.
- Stock take notes the record when a count is typed: later sales come off the count.
- Fix does not repair wrong counts: owner told to update each till and do one stock take.
- Step 2: no agreed count (mwaketeStockBase missing, e.g. after one-way hub push) = online count used, person told (setting mwaketeStockReplaced, box in setup, Activity log). Unlink + link again keeps the base, so both sides add up. Publish stores the sent count as base, or a sale during publishing would be lost.
- Linked tills already treat the online count as the true one; the plan closes the ways around it.
- PR 51 alone would have refused every cashier sale (till reads the sale id before it exists).

## verified
- 56: unit 619/619, connection 41/41, browser suites 36/36. Rules 78/78 (PR 52)
- live: DSC26 socks 200 -> 198 after a till sale; live check 66/66
- unverified: live online order, real emails, phone, printer, firebase-cloud.e2e.js; a11y scan passed with step 2

## gotchas
- Never POSDB.put("products") over a saved record; new products only.
- Connection test needs simple-kiri-shop beside this repo, up to date with its main. Not in CI.
- Marketplace tests have /home/user/simple-kiri-shop written in. Its test-compare-appscript.js fails on main too (old wording).
- Every .gs change needs a new APP_VERSION. Deploy: Actions "Deploy Apps Script", check then deploy. invalid_grant = owner renews CLASPRC_JSON (about 16 h); never in chat.
- "online" event restarts the till's 0.6 s wait: nudge once in tests.
- Node fetch needs NODE_USE_ENV_PROXY=1; script.google.com + script.googleusercontent.com are allowed hosts.
- Bash hook: max 10 separators, 500 chars: use script files.

## open-questions
- Merge step 2? Skip the hub?
- Connect to Mwakete was failing; owner paused it to 2 Jan 2027
- Is `teremo` in the published firestore.rules? Not confirmed
- Backend answers took 2.5 to 5 s in one check: watch it
