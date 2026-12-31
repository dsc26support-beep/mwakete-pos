# handoff: mwakete-integration (LIVE)
project: mwakete-pos (+ simple-kiri-shop = marketplace)
type: code
generated: 2026-12-31, new seller journey tested
goal: POS + mwakete.com as one dependable system. Owner approves every merge in words; drafts only.
## next-steps  <!-- resume here -->
0. DONE: store switch live (marketplace 299, backend storeswitch1-2026-12-31, POS 72 v77). Also live today: v74 staff roles, v75 log count, v76 help when no sign-in code. Owner told: open each till once, compare prices on manager/inventory tills. OPEN: new seller journey walked by taps (360 px, real code, test copy); findings only, nothing changed. Asked "Fix all seven, with only Mwakete able to change a store's type?", no yes yet. Mostly marketplace: (1) sign-in with an unknown email says "enter the 6-digit code", but the notice email has only a create-account link, without next= and without the email; ends on My Account, not at opening the store. (2) owner/settings.html: logo required but not marked; error text off screen, Save seems to do nothing. (3) SellerApplications.gs:61,64 welcome mail speaks of a store username and password (none exist). (4) StoreType is never updatable; decides food rule for South Tarawa (canListFood); suggested admin-only change, else retailers get round the rule. (5) dashboard: no "add your first product"; 21-day call-or-deleted first told after opening. (6) till code box says "Business setup > Keep in step"; phone tab is Setup, section Mwakete store (closed). (7) new-order email has no link. Works: product form, linking, sale, order, held count. Logo + Messenger compulsory = owner's choice, left.
   Fixed: manager/inventory product changes never sent (sync.js pushed for owner only, rules allowed it); auditor could change stock (linked till would send it online); shop settings open to all; everyone told "cashier".
1. Online orders on the till: DONE, all 4 parts live (marketplace 295, 296; POS 62, v69). Owner told: open each till once, then switch it on per till in POS & Integrations (off by default). Test orders: Claude runs them itself (owner, 31 Dec), 94/94 on v75; never ask the owner for one.
2. DONE: POS 63, v70 live. Till remembers its cloud account (ProductAccount, js/sync.js); stores pilot locked (docs/STORES_PILOT_TEST_PLAN.md, option 1).
   Owner told: open each till once for v70, do not switch accounts before that, sync first (unsent sales go to the signed-in account), backup before a switch.
3. DONE: POS 64, v71 live = step 1 of docs/STORE_SWITCH_PLAN.md, owner's choice A1: Quick sale says when mwakete.com refuses the till (StockLinkCore.refusal: removed, key, stopped, closed, clock, paused). Steps 2-4 built: see 0 (B1 on, C only Mwakete).
   Item 5 = docs/FASTER_STOCK_PLAN.md (merged as a plan, not built): already 2-4 s till to online, 4-18 s back. Suggested: leave it. Limit is 30 requests at once for the one Apps Script account, shared with shoppers; each check reads 4 whole sheets, so asking more often only makes it worse. Option 2 (change mark per store) when 10+ tills. Later, ask first: D6 (outbox off).
   Connect to Mwakete: WORKS (owner, 31 Dec). Cause: FIREBASE_API_KEY on mwakete.com was the POS web key, limited to the web address, so Google refused the server. Now a second key (Identity Toolkit API only). Test: connect.integration.js 13/13. Keep both keys: the app uses the first one. Known trap, help added in v76 (always shown, so it gives nothing away; only signing up again with the same email confirms it): a Mwakete account whose email was never confirmed is told a code was emailed, but none is sent (decoy reply in actionLoginCustomer, on purpose, so nobody can test which emails exist). POS 65 merged; marketplace notes corrected (298 merged). FirebaseAuth.gs header comment corrected (299).
5. DONE: old PRs cleared, none open. POS 40, 66 (publishing actions; live deploy worked with them), 67 merged; 2, 33, 34, 38, 53, marketplace 277 closed. v72 fixed: product list went blank after a sync (CatalogueUI.render() without a list emptied it; my tests had not looked at that page). Only in closed PR 2, not in the app: administrator role, prices for one customer, a warning before saving a Google Sheets address.
6. DONE: POS 68, v73 live = screen check of a linked till, all five fixed: lock under open windows (same z-index, later in the page), quotes/stock/purchasing kept their own old product list, refresh() at the end of a sync overwrote unsaved setup fields, stock take lost the cursor, Stock page too wide. tests/e2e/screens.e2e.js guards them. Not checked: real phone. Why such faults were missed: earlier tests checked the numbers, not what each screen shows; a new screen that keeps its own product list must be drawn in drawPage() (js/app.js), a form filled by refresh() must use FormFill.set.
   Waiting on the owner (told): open each till once.
4. Hub push: suggested to skip, till codes do more. No yes in words yet.
## state
- live: POS v77 (checked on the site); marketplace backend storeswitch1-2026-12-31 (getVersion checked)
- merged: POS 40, 52, 54-72; marketplace 288, 293, 294, 295, 296, 297, 298, 299. Closed: POS 51 (52 replaced it)
- live: firestore.rules of main (0ee0061), published by the owner 31 Dec (confirmed on a till). Stores pilot stays LOCKED in the app.
- open PRs: none in either repo
## decisions (why)
- Owner: Claude runs all tests; no live test by owner when they pass (memory, CLAUDE.md, docs/INTEGRATION_TEST.md).
- Test stores: DSC26, Mote Nakau Fishing. Pick & Pay off in both, second shows products again (31 Dec): owner told, their choice.
- mwakete.com owns the stock count; tills send changes only.
- Step 1 (56): screens saved whole old products and wiped sales from the count. Now POSDB.saveProduct / addStock, stock as a difference.
- Step 2 (57), owner's choice: online count wins when none was agreed (no mwaketeStockBase, e.g. after one-way hub push); till lists what was replaced. Unlink + link again keeps the base, so both sides add up. Publish stores the sent count as base, or a sale meanwhile is lost.
- Step 4 (59): message on Quick sale (StockLinkCore.alone). "off" = not linked/connected; "paused" = was connected, 2FA store cannot reconnect alone; only after 60 s online, so no flash. Silent with hub push on. Hide is per till, cleared when shared again.
- Orders on tills (296): switch is a Script Property, not in the till's row, because a till rewrites its row at check-in and could put an old "on" back. Code-linked tills only; Connection ID + Secret gets nothing. Goods already sent/handed over are left out. Field list = Privacy Policy: change neither alone. Till (js/online-orders.js) keeps only the count while the list is closed; names fetched on open, wiped on close/lock/unlink/3 min idle, so nothing personal lies on a counter device.
- v70: older tills have no account noted; own account recognised when at least half of the synced products are in it (else held, never deleted). Unsent sales still go to the signed-in account (unchanged, said in Help).
- Store switch (299): Owners.PosSwitch, empty = on; only admin page; reason hidden from seller; answer keeps code not_enabled + scope store, so v76 tills already say "off"; posStockSyncOwner now obeys POS_HUB (on live, checked); orders to other systems wait, not fail. A POS action that forgets to ask fails test-pos-store-switch.js.
- v74: one table js/staff-rights.js = firestore.rules (unit test compares). Settings + backup: owner and manager only (owner's decision). Staff Remove = archive, since rules let only the owner delete. Offline start keeps last role (no role noted yet = cashier). Limit, told: signing out or leaving gives the device full rights; screen guard, not a wall.
- v71: only refusals a person must solve are shown; no internet, rate limit and server faults stay silent (they pass). Hidden message comes back only after stock was shared again.
## verified
- 72: connection 103/103, connect 21/21; marketplace 93/94 (compare-appscript fails on main too). 69: unit 633/633, connection 94/94, browser 39/39, a11y, firebase-cloud.e2e.js (first full pass). Connect 13/13 (67). Rules 78/78 (40)
- unverified: Google sign-in button, last tap of order-room hand-over (connection test covers it), live online order, real emails, phone, printer, real 2FA reconnect, real cloud accounts
## gotchas
- Never POSDB.put("products") over a saved record (tests/product-save.test.js guards it).
- Connection test needs simple-kiri-shop beside this repo, up to date with its main. Not in CI. a11y: npm install in tests/a11y first.
- Marketplace tests have /home/user/simple-kiri-shop written in; its test-compare-appscript.js fails on main too.
- Every .gs change needs a new APP_VERSION. Deploy: Actions "Deploy Apps Script", check then deploy. invalid_grant = owner renews CLASPRC_JSON (about 16 h); never in chat.
- "online" event restarts the till's 0.6 s wait: nudge once. Node fetch needs NODE_USE_ENV_PROXY=1.
- Bash hook: max 10 separators, 500 chars: use script files. Each release: bump cache in service-worker.js + tests/mwakete-push.frontend.test.js.
- firebase-cloud.e2e.js here: gstatic is blocked, so serve the SDK files from tests/rules/node_modules/firebase by Playwright route; CLI firebase-tools@13.35.1.
- New button/form that writes: add it to NEEDS in js/staff-rights.js.
- PR preview says "no URL was parsed": Firebase's limit of preview channels (429), they expire after 7 days; harmless. Live check of mwakete.com only from Actions (live-check.yml).
## open-questions
- Faster stock: option 1 (leave)? Skip the hub? New rules confirmed on a till (owner, 31 Dec): "Everything is synced", "Cloud copy: up to date". Activity log count was only made at start: fixed in POS 70 (v75); newest entry only is checked after each entry, because the log can be long and phones slow
