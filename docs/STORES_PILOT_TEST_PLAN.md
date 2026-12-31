# Plan: test the central stores pilot next to a linked till

Status: **the owner chose option 1 on 31 December 2026. The account problem is fixed and the pilot is locked (v70). The test and the other fixes are not built.** Written 31 December 2026, from the code and from running it on made-up data.
Goal: be sure that a till with the pilot on keeps one true stock count (mwakete.com's) and loses nothing.

## What the pilot is
One central database, owned by Mwakete, where each shop is one record and joins with an invite code (`stores/**`, `js/integrations/firestore.js`). It was meant to replace a Google Sheet and script for each shop, for free. Since then the shop's own cloud account (`businesses/**`) and linking a till with a code cover most of that. What only the pilot adds: joining with an invite code, and Mwakete seeing the sales of all shops in one place.

## Fixed in v70: this could happen without the pilot
A till remembers that a product was sent to the cloud, but **not to which account**. When a till that was in step with one cloud account signs in to **another** account, its products count as "removed by the owner" and disappear from the till. Run with the real code: 2 products in step with account A, sign in to a new account B, 0 products left. Cost prices and pictures are only on the till, so they are lost. They come back only from a backup file; names, prices and the first count are still in account A. Sales are not touched.

Not affected: signing out and in to the same account. No report of it happening is known.

**The fix** (`ProductAccount` in `js/sync.js`, `tests/product-account.test.js`): the till remembers the account with the products. In another account nothing is removed; the app says so and asks what to do. This also takes away finding 1 below.

## What was found in the pilot
**The pilot must not be switched on as it is.** Findings 1 to 4 come from running the app's real code; 5 to 7 from reading it.

| # | What happens | How bad |
|---|---|---|
| 1 | A till that already used the cloud account **loses its products** at the first pilot sync. The pilot's list starts empty, the products count as "already sent", so the app takes them for removed. They are also barred from coming back by themselves from mwakete.com. Run: 2 products before, 0 after | **Serious** |
| 2 | Goods sold before the first sync come off twice in the pilot. Run: had 10, sold 2, till 8, pilot 6 | Wrong number |
| 3 | A pack counts as 1. Run: had 100, sold a pack of 24, till 76, pilot 99 | Wrong number |
| 4 | A price changed on the till is **undone** when another sale reached the pilot in between. Run: 5 changed to 9, back to 5 after the sync | **Serious** |
| 5 | If the pilot cannot be reached for a moment, the sale goes to the shop's own cloud account and is marked as sent. The sales are then split over two places | **Serious** |
| 6 | Online orders and stock changes from mwakete.com never reach the pilot, so its number drifts away | Wrong number |
| 7 | Credit notes, payments on account, shifts and stock movements are not sent. They wait on the device, without a cloud copy, for as long as the pilot is on | Missing, known since the start |

The true count is safe in the cases that were run: the pilot's number is not sent to mwakete.com, and does not replace the count of a product that is already on the till. The test has to prove that with everything running at once.

## The test
A new file, `tests/integration/stores-pilot.integration.js`. It uses the real app in two browsers (owner and cashier), the real mwakete.com backend code in memory, and Google's own Firebase test tool on this computer with the real security rules. No live data, no cost, no real shop. Claude runs all of it.

| Part | What is done | What must be true |
|---|---|---|
| A. Switch on | A linked till with products, sales and a cloud account goes to the pilot | Every product is still there, with its count |
| B. Sell | Both tills sell, also packs, also before the first sync | mwakete.com is right; the pilot shows the same number |
| C. Online order | Ordered, held, completed, cancelled | The till and mwakete.com agree; the pilot follows |
| D. No internet | One till sells offline; an answer is lost on the way | Each sale is stored once, in one place |
| E. Pilot not reachable | Only the pilot fails | The sale waits. It does not go to the other cloud account |
| F. Edits | The owner changes a price while the cashier sells | The new price stays |
| G. Never the wrong way | The pilot's number is made wrong on purpose | No till and no online count changes |
| H. Two shops | Shop B tries to read and write shop A | Refused |
| I. Switch off again | Back to the shop's own cloud account | Nothing lost, nothing twice, and it is clear where the pilot's sales are |

The test will fail at first, on the findings above. That is its use: each fix is done when its part passes.

## Decision of the owner: option 1
1. **Fix the account problem above, put a lock on the pilot, and leave the rest (suggested).** One app update: a till never loses products by signing in to another account, and the pilot refuses to start, with a plain message. The plan stays here for the day the pilot is needed. Small, and it takes both dangers away.
2. **Write the test, fix findings 1 to 6, then a pilot in the owner's test store.** Right if joining by invite code, or seeing all shops' sales in one place, is wanted in the coming months. Finding 7 stays until later work that may need the paid Firebase plan.
3. **Take the pilot out of the app.** Less code to look after. Building it again later costs more.

**Why 1:** no shop needs the pilot today, and the cloud account does more (credit notes, shifts, payments). Fixing a second cloud path is work on every later change too.

## Steps
**If 1:** one pull request: the account remembered with the products, the lock, tests for both, and the pilot instructions in `README.md` changed to point here.

**If 2:** one pull request each, the owner merges each:
1. The test, parts A to I, failing where the findings are.
2. The account problem, products and prices (findings 1 and 4).
3. The pilot's number as a copy of the till's agreed count, sent as a copy and not lowered by each sale (2, 3, 6).
4. One place for each sale, also when the pilot is not reachable, and a safe way back (5).
5. The owner publishes the security rules (one step by hand, with instructions). Then the pilot in DSC26 or Mote Nakau Fishing only.

## Before any real shop
Also after option 2: an independent look at the security rules, and a check that the Privacy Policy still says enough about what Mwakete can read. The owner approves any new text.
