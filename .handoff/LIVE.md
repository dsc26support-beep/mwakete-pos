# handoff: mwakete-integration (LIVE)
project: mwakete-pos (+ simple-kiri-shop = marketplace)
type: code
generated: 2026-12-31 ~01:35 UTC
goal: POS + mwakete.com as one dependable system. Owner approves every merge in words; drafts only.

## next-steps  <!-- resume here -->
1. Online orders on the till: DONE, all 4 parts live (marketplace 295, 296; POS 62, v69). Owner told: open each till once, then switch it on per till in POS & Integrations (off by default). Not yet seen with a real order.
2. DONE: POS 63, v70 live. Till remembers its cloud account (ProductAccount, js/sync.js); stores pilot locked (docs/STORES_PILOT_TEST_PLAN.md, option 1).
   Privacy sentence about orders on a till: DONE (marketplace 297).
   Owner told: open each till once for v70, do not switch accounts before that, sync first (unsent sales go to the signed-in account), backup before a switch.
3. docs/STORE_SWITCH_PLAN.md (draft PR) = D3. Owner to answer A (when; suggested: only step 1 now), B (stores start on), C (only Mwakete switches). Found by running: a till that mwakete.com refuses (removed, paused, POS_HUB off) says nothing on Quick sale, online stock stops following: StockLinkCore.alone looks only at the link, not at the refusal. posStockSyncOwner ignores POS_HUB. Build nothing before the yes.
   Later, ask first: item 5 (faster sync), D6 (outbox off).
4. Hub push: suggested to skip, till codes do more. No yes in words yet.

## state
- live: POS v70 (checked on the site); marketplace backend orders1-2026-12-31
- merged: POS 52, 54-63; marketplace 288, 293, 294, 295, 296, 297. Closed: POS 51 (52 replaced it)
- not live: firestore.rules changes (owner publishes by hand; stores pilot LOCKED, no rush)
- open, not from this session: POS 53 (Edit button size), 33, 34, 38, 40

## decisions (why)
- Owner: Claude runs all tests; no live test by owner when they pass (memory, CLAUDE.md, docs/INTEGRATION_TEST.md).
- Test stores: DSC26, Mote Nakau Fishing. Pick & Pay off in both, second shows no products: owner told, their choice.
- mwakete.com owns the stock count; tills send changes only.
- Step 1 (56): screens saved whole old products and wiped sales from the count. Now POSDB.saveProduct / addStock, stock as a difference.
- Step 2 (57), owner's choice: online count wins when none was agreed (no mwaketeStockBase, e.g. after one-way hub push); till lists what was replaced. Unlink + link again keeps the base, so both sides add up. Publish stores the sent count as base, or a sale meanwhile is lost.
- Step 3 (58): older whole-count sync removed; the live backend knows posStockSync since 26 Dec. mwaketeStockPending is still settled for old tills.
- Step 4 (59): message on Quick sale (StockLinkCore.alone). "off" = not linked/connected; "paused" = was connected, 2FA store cannot reconnect alone; only after 60 s online, so no flash. Silent with hub push on. Hide is per till, cleared when shared again.
- Orders on tills (296): switch is a Script Property, not in the till's row, because a till rewrites its row at check-in and could put an old "on" back. Code-linked tills only; Connection ID + Secret gets nothing. Goods already sent/handed over are left out. Field list = Privacy Policy: change neither alone. Till (js/online-orders.js) keeps only the count while the list is closed; names fetched on open, wiped on close/lock/unlink/3 min idle, so nothing personal lies on a counter device.
- v70: older tills have no account noted; own account recognised when at least half of the synced products are in it (else held, never deleted). Unsent sales still go to the signed-in account (unchanged, said in Help).

## verified
- 63: unit 626/626, browser 37/37, connection 81/81, rules 78/78, a11y. Not: two real accounts
- 62: unit 613/613, connection 81/81, browser 36/36, a11y scan. Marketplace live check after deploy 66/66
- marketplace 296: open orders 30/30, hub page 22/22, suites 92/93 (compare-appscript fails on main too), POS connection 56/56 against it
- unverified: live online order, real emails, phone, printer, real 2FA reconnect, firebase-cloud.e2e.js

## gotchas
- Never POSDB.put("products") over a saved record (tests/product-save.test.js guards it).
- Products made on another till have no mwakete mark here, so step 4 cannot see them.
- Connection test needs simple-kiri-shop beside this repo, up to date with its main. Not in CI. a11y: npm install in tests/a11y first.
- Marketplace tests have /home/user/simple-kiri-shop written in; its test-compare-appscript.js fails on main too.
- Every .gs change needs a new APP_VERSION. Deploy: Actions "Deploy Apps Script", check then deploy. invalid_grant = owner renews CLASPRC_JSON (about 16 h); never in chat.
- "online" event restarts the till's 0.6 s wait: nudge once. Node fetch needs NODE_USE_ENV_PROXY=1.
- Bash hook: max 10 separators, 500 chars: use script files. Each release: bump cache in service-worker.js + tests/mwakete-push.frontend.test.js.

## open-questions
- Store switch plan: A, B, C? Skip the hub?
- Connect to Mwakete was failing; owner paused it to 2 Jan 2027
- Is `teremo` in the published firestore.rules? Not confirmed
