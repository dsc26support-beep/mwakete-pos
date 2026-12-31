# Plan: mwakete.com owns the stock count (P1)

Status: **done. Steps 1 to 4 are live (v65 to v68). Step 5 is the rule in `MWAKETE_INTEGRATION.md`, "The stock rule".** One thing is left for later: test the central stores pilot next to a linked till before it is switched on. Written 31 December 2026 (Kiribati), from the code of both repos.
Goal: for a shop linked to mwakete.com there is one true count, online. Each till keeps a copy, so it can sell without internet.

## How it is today
A linked till already works this way: it sends only what changed ("2 fewer"), and takes the online count from the answer. Tested: `docs/INTEGRATION_TEST.md`. What is left are the places that go around this rule.

| # | Gap | How we know | Effect |
|---|---|---|---|
| 1 | CSV import saves a whole product from the time of the preview | **Reproduced** with the real app and backend: sale of 2 made while the preview was open, 5 stayed 5 online and on the till, 3 was right | A sale is lost from the count |
| 1 | **Edit product, bulk change and stock take did the same as the CSV import** | Reproduced for Edit product and stock take | A sale or an online order while the screen was open was lost from the count |
| 1 | Stock change, receiving an order and a refund read the product, then save all of it | Read in the code, not reproduced. The gap is a fraction of a second | The same loss, but rare |
| 2 | A till product linked again without an agreed count keeps its own number and sends the difference | Read in the code (`StockLinkCore.settle`) | The till overrules the online count |
| 3 | The older sync, which sends whole counts, is still in the app | Read in the code. It runs only if mwakete.com does not know the new sync, and the live one does | Not used now; a risk if it ever ran |
| 4 | A till that is not linked, in a shop that has linked tills, says nothing | Read in the code: the cloud account does not share stock between devices | Its sales never lower the online count |

## Steps
One pull request each, in this order. Each can be undone alone. No data is moved or changed in bulk, nothing costs money, and the marketplace backend is not changed.

1. **No sale is ever lost from the count.** Built: every screen saves only what was changed, on the record as it is now, and stock is saved as a difference. The reproduced fault becomes a permanent check in the connection test.
2. **The online count wins when a till is linked** and no count was agreed before. Built: the till lists the products whose number was replaced. A till that is unlinked and linked again still adds up what both sides did.
3. **Remove the older sync** (`mergeStock`, `reconcileSync` stock part, `setVariantStock`). Built: what its tests protected is now tested on the sync in use, and a test fails if the app ever sends a whole count again. The action `adjustStock` stays on mwakete.com, because the seller's Stock page uses it.
4. **Warn on a till that does not share stock** when its products come from mwakete.com, with a button to link it. Built, also for a till that was connected and cannot reconnect by itself.
5. **Write the rule down** in `docs/ARCHITECTURE.md` and `docs/DATA_MODEL.md`. The central stores pilot (off) has a stock number of its own: for a linked shop it must be a copy only. Settle that before the pilot starts.

## Decision for the owner: online wins (31 December 2026)
**A. A till is linked, or linked again, and its count differs from the online one. Which is right?**
- **Online (suggested).** Matches the rule. Sales made on that till while it was not linked are not taken off, so the till shows the difference and suggests a stock take.
- **The till, as now in some cases.** Those sales are kept, but an old till can overwrite a good online count.

A product that was just published from the till keeps the till's count in both cases: the online one was made from it.

## Not in this plan
- Online stock going below zero: it stops at 0 and the sale stands, as now.
- Two tills without internet can still both sell the last one. No design can prevent that.
- Turning the hub on or off for each store (D3) comes after this.

## Tests for every step
Connection test, unit tests, the browser suites, marketplace stock tests. A new check fails before the change and passes after it. The owner merges each step.
