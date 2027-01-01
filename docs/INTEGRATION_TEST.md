# POS and mwakete.com: the connection test

How to test that a till and the online store share one stock count. Three parts. Claude runs parts 1 and 2 itself. **When they pass, that is enough** (owner, 30 December 2026): part 3 is optional, and nothing waits for it.

| Part | What it tests | Touches live data? | Who |
|---|---|---|---|
| 1. Full test | The real POS app in a browser with the real mwakete.com backend code, tests A to D | No, all in memory | Claude |
| 2. Live store check | Whether the live stores can take an order now | Reads public pages only | Claude |
| 3. Live test | The same tests A to D on the live site | Yes, in a test store | Owner, optional |

## When to run it
- Someone says "run the connection test", or reports a problem with stock, tills or online orders: parts 1 and 2, **before** guessing at a cause.
- A change to `js/stock-link.js`, `js/online-orders.js`, `js/brand-sync*.js`, `js/integrations/mwakete*.js`, or to `PosStockSync.gs`, `PosPairing.gs`, `PosOpenOrders.gs`, `Orders.gs`, `Inventory.gs`, `Transactions.gs` in the marketplace repo: part 1.
- After a marketplace backend deploy: part 2.

## Part 1: full test
Needs Node 20+, Playwright with Chromium, and a copy of the marketplace repo (public) beside this one:

```bash
git clone --depth 1 https://github.com/dsc26support-beep/simple-kiri-shop ../simple-kiri-shop
```

If it is already there, bring it up to date with its `main` first: the test uses whatever code is in that folder. `MARKET_REPO=<folder>` points to a copy somewhere else.

```bash
NODE_PATH=$(npm root -g) npm run test:connection
```

It takes under a minute and ends with `56 checks passed`. What it covers:

| Test | Must happen |
|---|---|
| Link | A code links the till once; the online product and its stock arrive |
| A. Till sale | 2 sold: online stock goes from 10 to 8 |
| B. Online order | The till says "8 in stock, 1 held online". The stock number does not drop yet |
| C. Completed | Stock drops to 7 on both and nothing is held. Tested from the Orders list and in the order room, where it drops at the handover |
| Cancelled | No longer held, stock unchanged |
| D. No internet | The sale is sent when the till is back online and counts once, also when the first answer is lost |
| Other screens | A sale or an online order while Edit product, a CSV import or a stock take is open is not lost from the count |
| Linking | With no agreed count the online one wins, and the till says which number was replaced. Linked again: sales from the time between are kept |
| Not sharing | A till with online products that does not share stock says so on Quick sale; the message can be hidden and comes back when sharing stops again |

It also checks that an order is refused, and holds no stock, when no delivery method reaches the customer or the customer is not signed in.

Part 1 also runs `tests/integration/connect.integration.js`: Connect to Mwakete with a wrong and a right server key, the emailed codes, a restart, a store with two-step sign-in, and an account without a store. Google's own check of the sign-in is a stand-in there.

## Part 2: live store check

```bash
npm run check:stores
```

In a Claude cloud session put `NODE_USE_ENV_PROXY=1` before it. The network must allow `script.google.com` and `script.googleusercontent.com`.

It prints the backend version and, for each store, READY or NOT READY with the reason. Add a store's address name to look at one only: `npm run check:stores -- dsc26`. "Careful: pick-up is off" means that customers on some islands cannot order.

## Part 3: live test (owner, optional)
The owner's test stores are **DSC26** and **Mote Nakau Fishing** (owner, 30 December 2026). Any other store may be a real seller's: do not test there. Claude cannot do this part: it needs the seller's and the customer's sign-in. Never ask for a password, a till code or a key.

1. Run part 2. The store must be READY, with **Pick & Pay** on (Settings, Delivery Methods).
2. Open the POS in a separate browser profile. Link it: mwakete.com, POS & Integrations, Add a till; then on the till Business setup, Mwakete store. Skip this if the till is linked to that store.
3. A: sell 2 on the till. The online stock drops by 2 within about 15 seconds.
4. B: in another profile sign in on mwakete.com as a customer with another email. Order 1 with Pick & Pay. Quick sale on the till shows "1 held online".
5. C: complete it as the seller. If the Orders page says it uses the order room, open the room: checklist, then handover. The stock drops by 1 and "held" goes away.
6. D: switch the internet off, sell 1, switch it on. The stock drops by 1, once.

Claude can confirm A, C and D from outside: run part 2 before and after and compare the stock.

## If a test fails
| What you see | Likely cause |
|---|---|
| Place Order is grey, or "not available for your location" | No delivery method reaches that island. Switch Pick & Pay on |
| "Sign in" when ordering | Guests cannot order |
| Order placed, till shows no "held" | Till linked to another store, share stock not ticked, or the till is closed or offline |
| "This order uses the order room" | Not a fault: complete it in the room |
| Till says 1 held and the stock did not drop | Not a fault: it drops when the order is completed |

Report which parts were run and their real output. Part 1 passing does not prove the live site: say so.

## Results
| Date | Part 1 | Part 2 | Part 3 |
|---|---|---|---|
| 30 Dec 2026 | 33 of 33 | Backend `aud1-2026-12-30`. DSC26 ready, pick-up off. Mote Nakau Fishing not ready: no product showing | A: DSC26 socks 200 to 198. B and C: the order was not accepted; D: not reported |
| 30 Dec 2026, after PR 54 | 33 of 33. Also unit 615/615, marketplace stock 27/27 and order rooms 183/183 | Same as above, socks 198 | Not needed (owner) |
| 31 Dec 2026, online orders on the till (v69) | 81 of 81. Also unit 613/613, browser suites 36/36, accessibility scan | Backend `orders1-2026-12-31`; marketplace live check 66/66 | Not needed (owner) |
| 31 Dec 2026, cloud account fix (v70) | 81 of 81. Also unit 626/626, browser suites 37/37, accessibility scan, rules 78/78 | Not run: nothing changed on mwakete.com | Not needed (owner) |
| 31 Dec 2026, a refused till says so (v71) | 93 of 93. Also unit 627/627, browser suites 37/37, accessibility scan | Not run: nothing changed on mwakete.com | Not needed (owner) |
| 31 Dec 2026, Connect to Mwakete | Connect 13 of 13 (new). Rest of part 1 not run again: no app change | Four harmless requests: project name right, both settings filled in | Owner put a key for servers on mwakete.com: it connects |
| 31 Dec 2026, product list after an update (v72) | 94 of 94. Also Connect 13/13, unit 628/628, browser suites 37/37, accessibility scan | Not run: nothing changed on mwakete.com | Not needed (owner) |
| 31 Dec 2026, screen check (v73) | 94 of 94. Also unit 630/630, browser suites 38/38 (new: screens, 24 checks), accessibility scan | Not run: nothing changed on mwakete.com | Not needed (owner) |
| 31 Dec 2026, staff roles (v74) | 94 of 94. Also unit 633/633, browser suites 39/39 (new: staff, 18 checks), accessibility scan, real sign-in and rules in the emulators (`firebase-cloud.e2e.js`) | Not run: nothing changed on mwakete.com | Not needed (owner) |
| 31 Dec 2026, test order on v75 | 94 of 94 | Both stores READY, backend orders1-2026-12-31; pick-up is off in both | Not needed: Claude does test orders itself (owner) |
| 31 Dec 2026, no sign-in code (v76) | 94 of 94, Connect 21 of 21 (8 new). Also unit 633/633, browser suites 39/39, accessibility scan | Not run again: nothing changed on mwakete.com | Not needed (owner) |
| 31 Dec 2026, one store switched off (v77 and the new backend, not deployed yet) | 103 of 103 (9 new), and today's v76 with the new backend 94 of 94. Connect 21/21, unit 633/633, browser suites 39/39, accessibility scan | Main switch on at the live site | Not needed (owner) |
| 31 Dec 2026, photos with Publish (v78) | 103 of 103, Connect 32 of 32 (11 new). Also unit 633/633, browser suites 39/39, accessibility scan | Not run: nothing changed on mwakete.com | Not needed (owner) |
| 31 Dec 2026, photos, updates and what shoppers do not see (v78 to v80) | 103 of 103, Connect 35 of 35. Also unit 634/634, browser suites 40/40 (new: update), accessibility scan | DSC26 read by hand: the photos from the till are there | Owner published from their till: 6 photos added |
| 31 Dec 2026, archive in both places (v81) | 103 of 103, Connect 52 of 52. Also unit 637/637, browser suites 40/40, accessibility scan | not tested live | not needed |
| 31 Dec 2026, against marketplace PR 302 (the way of a buyer) | 103 of 103, Connect 52 of 52 | not tested live | not needed |
| 31 Dec 2026, against marketplace PR 303 (rentals and services) | 103 of 103, Connect 52 of 52 | not tested live | not needed |
| 31 Dec 2026, against marketplace PR 304 (a booking taken by phone) | 103 of 103, Connect 52 of 52 | not tested live | not needed |
| 31 Dec 2026, mwakete.com buttons under the last product, price lists (v82) | 103 of 103, Connect 70 of 70. Also unit 641/641, browser suites 40/40, accessibility scan | not tested live | not needed |
| 31 Dec 2026, online orders and messages on every screen (v84) | 109 of 109, Connect 82 of 82. Also unit 643/643, browser suites 40/40, accessibility scan | not tested live | not needed |
| 1 Jan 2027, categories to check (v87) | All pass: connect 103 of 103, online orders. Also unit 650/650, browser suites and accessibility scan 43/43 | Backend `tillcats1-2027-01-01`: both stores READY, live check 66/66 | Not needed (owner) |
| 1 Jan 2027, against marketplace PR 318 (seller pages) | All pass: connect 103 of 103, online orders 109 | Backend `sellerpages1-2027-01-01`: both stores READY, live check 66/66 | Not needed (owner) |
| 1 Jan 2027, a barcode for every new product (v88), against the new marketplace backend | All pass: connect 104 of 104 (new: the same internal SKU on both sides), online orders 109. Also unit 652/652, browser suites and accessibility scan 44/44 | Backend `barcodes1-2027-01-01`: both stores READY, live check 66/66 | Not needed (owner) |
| 1 Jan 2027, "Erase this till" (v89), against the same backend | All pass: connect 104 of 104, online orders 109. Also unit 652/652, browser suites and accessibility scan 45/45 (`brandsync` timed out once on a busy machine, then passed 3 of 3) | Backend not changed | Not needed (owner) |
| 1 Jan 2027, barcode labels (v90), against the same backend | All pass: connect 104 of 104, online orders 109. Also unit 659/659, browser suites and accessibility scan 46/46 | Backend not changed | Not needed (owner) |
| 1 Jan 2027, category list of mwakete.com allowed (v91), against the same backend | All pass: connect 104 of 104, online orders 109. Also unit 659/659, browser suites and accessibility scan 47/47 | Backend not changed; live check 67/67 | Not needed (owner) |
| 1 Jan 2027, a damaged record does not stop the till (v92), against the same backend | All pass: connect 104 of 104, online orders 109. Also unit 660/660, browser suites and accessibility scan 48/48 | Backend not changed | Not needed (owner) |
