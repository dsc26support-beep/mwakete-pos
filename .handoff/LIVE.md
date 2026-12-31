# handoff: mwakete-integration (LIVE)
project: mwakete-pos (+ simple-kiri-shop = marketplace)
type: code
generated: 2026-12-31 ~00:25 UTC
goal: POS + mwakete.com as one dependable system. Owner approves every merge in words; drafts only.

## next-steps  <!-- resume here -->
1. docs/ONLINE_ORDERS_PLAN.md (draft PR from this branch) = item 4, buyer contact. Owner to answer A (what staff see; suggested: first name, phone after a tap) and B (who switches on; suggested: owner per till, off by default). Build nothing before that. Stock plan is done (rule: docs/MWAKETE_INTEGRATION.md, CLAUDE.md item 11).
2. Before the central stores pilot is switched on for a linked shop: test both at once (its stock number must stay a copy). No such test yet.
3. After that, ask first: D3 per-store POS_HUB, item 5 (faster sync), D6 (outbox off). Confirm each with owner first.
4. Hub push: suggested to skip, till codes do more. No yes in words yet.

## state
- live: POS v68 (checked on the site); marketplace backend aud1-2026-12-30 (script version 119)
- merged: POS 52, 54-60; marketplace 288, 293, 294. Closed: POS 51 (52 replaced it)
- not live: firestore.rules changes (owner publishes by hand; stores pilot OFF, no rush)
- open, not from this session: POS 53 (Edit button size), 33, 34, 38, 40

## decisions (why)
- Owner: Claude runs all tests; no live test by owner when they pass (memory, CLAUDE.md, docs/INTEGRATION_TEST.md).
- Test stores: DSC26, Mote Nakau Fishing. Pick & Pay off in both, second shows no products: owner told, their choice.
- mwakete.com owns the stock count; tills send changes only.
- Step 1 (56): screens saved whole old products and wiped sales from the count. Now POSDB.saveProduct / addStock, stock as a difference.
- Step 2 (57), owner's choice: online count wins when none was agreed (no mwaketeStockBase, e.g. after one-way hub push); till lists what was replaced. Unlink + link again keeps the base, so both sides add up. Publish stores the sent count as base, or a sale meanwhile is lost.
- Step 3 (58): older whole-count sync removed; the live backend knows posStockSync since 26 Dec. mwaketeStockPending is still settled for old tills.
- Step 4 (59): message on Quick sale (StockLinkCore.alone). "off" = not linked/connected; "paused" = was connected, 2FA store cannot reconnect alone; only after 60 s online, so no flash. Silent with hub push on. Hide is per till, cleared when shared again.
- Owner told: update each till, then one stock take; wrong old counts are not repaired.

## verified
- 59: unit 607/607, connection 56/56, browser 36/36, a11y scan. Rules 78/78 (PR 52)
- unverified: live online order, real emails, phone, printer, real 2FA reconnect, firebase-cloud.e2e.js

## gotchas
- Never POSDB.put("products") over a saved record (tests/product-save.test.js guards it).
- Products made on another till have no mwakete mark here, so step 4 cannot see them.
- In-app guide js/guides.js (near "Stock counts are kept per device") is not true for linked tills: fix with the next app release.
- Connection test needs simple-kiri-shop beside this repo, up to date with its main. Not in CI. a11y: npm install in tests/a11y first.
- Marketplace tests have /home/user/simple-kiri-shop written in; its test-compare-appscript.js fails on main too.
- Every .gs change needs a new APP_VERSION. Deploy: Actions "Deploy Apps Script", check then deploy. invalid_grant = owner renews CLASPRC_JSON (about 16 h); never in chat.
- "online" event restarts the till's 0.6 s wait: nudge once. Node fetch needs NODE_USE_ENV_PROXY=1.
- Bash hook: max 10 separators, 500 chars: use script files. Each release: bump cache in service-worker.js + tests/mwakete-push.frontend.test.js.

## open-questions
- Orders plan: decisions A and B? Skip the hub?
- mwakete.com Privacy Policy is out of date: says a linked POS shares only name and logo; stock and products are shared too. Fix with the owner's wording, whether or not orders are built.
- Connect to Mwakete was failing; owner paused it to 2 Jan 2027
- Is `teremo` in the published firestore.rules? Not confirmed
