# handoff: mwakete-integration (LIVE)
project: mwakete-pos (+ simple-kiri-shop = marketplace)
type: code
generated: 2026-12-31 ~00:50 UTC
goal: POS + mwakete.com as one dependable system. Owner approves every merge in words; drafts only.

## next-steps  <!-- resume here -->
1. docs/ONLINE_ORDERS_PLAN.md (merged, POS 61) = item 4, buyer contact. Owner chose A1 (first name, phone after a tap) and B1 (owner per till, off by default). Part 1 Privacy Policy: merged (marketplace 295). Part 2 backend: LIVE since 31 Dec (marketplace 296): posOpenOrders (till key, payload '{"type":"orders"}', codes orders_off / not_enabled / rate_limited / stale_timestamp), setPosTillOrders, switch in POS & Integrations. Next, on the owner's word: part 3 till (memory only, hidden while locked, ask on open or when held changes; bump cache to v69), part 4 guides. Stock plan is done (rule: docs/MWAKETE_INTEGRATION.md, CLAUDE.md item 11).
2. Before the central stores pilot is switched on for a linked shop: test both at once (its stock number must stay a copy). No such test yet.
3. After that, ask first: D3 per-store POS_HUB, item 5 (faster sync), D6 (outbox off). Confirm each with owner first.
4. Hub push: suggested to skip, till codes do more. No yes in words yet.

## state
- live: POS v68 (checked on the site); marketplace backend orders1-2026-12-31
- merged: POS 52, 54-61; marketplace 288, 293, 294, 295, 296. Closed: POS 51 (52 replaced it)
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
- Orders on tills (296): switch is a Script Property, not in the till's row, because a till rewrites its row at check-in and could put an old "on" back. Code-linked tills only; Connection ID + Secret gets nothing. Goods already sent/handed over are left out. Field list = Privacy Policy: change neither alone.

## verified
- live after deploy: getVersion orders1-2026-12-31; unsigned / made-up till / no session all refused. Live check run 52872895589 (marketplace) was still running: read its result.
- marketplace 296: open orders 30/30, hub page 22/22, suites 92/93 (compare-appscript fails on main too), POS connection 56/56 against it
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
- Build part 3 (till)? Skip the hub?
- Connect to Mwakete was failing; owner paused it to 2 Jan 2027
- Is `teremo` in the published firestore.rules? Not confirmed
