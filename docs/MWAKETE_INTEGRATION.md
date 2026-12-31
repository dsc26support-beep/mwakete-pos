# The POS and mwakete.com

Optional and off by default: the POS works fully without a mwakete.com store. This page says who owns what, how a till connects and where the code is. How to test it: `INTEGRATION_TEST.md`.

## Who owns what
| Data | True copy | The other side |
|---|---|---|
| **Stock of a linked shop** | **mwakete.com** | each till keeps a copy, so it can sell without internet |
| Name, price, category, photo of an online product | mwakete.com | copied down to the till |
| Cost price, reorder level, unit, price lists, packs | the till (some also in the shop's cloud account) | never sent |
| Store name and logo | the newest change on either side | copied to the other |
| Online orders and their customers | mwakete.com | the till sees how many units are held. If the owner switches it on for a till, it also shows the open orders with the buyer's first name and phone; nothing of that is saved |
| Sales, credit, trade customers, staff | the shop's own till and cloud account | never sent, except by the one-way push below |

## The stock rule (owner's decision, 30 and 31 December 2026)
**For a shop linked to mwakete.com there is one true stock count: the online one.**

1. A till sends what **changed** ("2 fewer"), never a count. Changes from several tills and from online orders add up.
2. Each change has its own id and counts once, also when it is sent again after a lost answer.
3. The till takes the count from the answer. `mwaketeStockBase` on the product is the count last agreed.
4. No agreed count yet: the **online** count is used, and the person is told which numbers were replaced.
5. An online order is **held** first. Stock goes down when the seller completes it or hands it over.
6. A sale is a fact. Stock stops at 0 and the sale stands.
7. A till with online products that does not share stock says so on Quick sale. Also when it is linked and mwakete.com refuses it: removed, paused, switched off, wrong clock (`StockLinkCore.refusal`).
8. On the till, a screen saves only what was changed, on the record as it is now (`POSDB.saveProduct`, `POSDB.addStock`).

Tests that keep it: `tests/stock-link.test.js`, `tests/product-save.test.js`, `tests/integration/online-order.integration.js`.

### Before anything new keeps a stock number
A second true count must never exist. Whoever adds one has to make it a copy.
- **Cloud account** (`businesses/**`): its stock number only fills in a product that is new on a till. It never replaces a till's count.
- **Central stores pilot** (`stores/**`, switched off): it lowers a stock number of its own with every sale. For a linked shop that number is a **copy for looking at**, never sent to a till or to mwakete.com. Before the pilot is switched on for a linked shop, this has to be tested with both running at once. That test does not exist yet.
- A shop **without** a mwakete.com store has no shared count: each till counts for itself.

## Ways to connect
| Way | For | Direction | Proof |
|---|---|---|---|
| **Link a till with a code** (suggested) | any till | stock both ways, name and logo | a key of that till, made from a code that works once for 10 minutes |
| Connection ID and Secret | the older way to link | the same | a shared secret, signed |
| **Connect to Mwakete** | the owner's till: import and publish products | stock and products both ways | the shop's cloud sign-in, plus an emailed code when the store asks for one |
| Send in-store sales (hub push) | a shop with its own Google backend | till to online only | a secret in that backend, never in the app: `MWAKETE_HUB_PUSH_SETUP.md` |

The one-way push sends nothing while a till is linked or connected, so a sale is never counted twice.

## What the app calls
One address, `https://script.google.com/macros/s/<id>/exec`, with a `text/plain` POST of `{action, ...}`.

| Action | From | For |
|---|---|---|
| `pairPosTill`, `posBrandSync` | `js/brand-sync-ui.js` | link a till; name and logo |
| `posStockSync` (signed), `posStockSyncOwner` (signed-in owner) | `js/stock-link.js` | shared stock |
| `posWaiting` (signed), `posWaitingOwner` (store account) | `js/online-orders.js` | how many orders are open and how many chats have something unread: two numbers, for every connected till |
| `posOpenOrders` (signed, tills linked with a code only) | `js/online-orders.js` | open online orders, view only. Off for each till until the owner switches it on |
| `firebaseSignIn`, `loginCustomer`, `verifyCustomerLogin`, `ownerFromCustomer`, `verifyLoginCode`, `registerOwner` | `js/integrations/mwakete.js` | sign in and open the owner's store |
| `listOwnerProducts`, `createProduct`, `uploadProductPhoto` | `js/integrations/mwakete.js` | import and publish |
| `posPush` | the shop's own Google backend | one-way push |

The marketplace side is in the `simple-kiri-shop` repo: `PosStockSync.gs`, `PosPairing.gs`, `Inventory.gs`, `Orders.gs`. Its guide: `docs/pos-shared-stock.md`.

## Rules for whoever changes this
- Never send a whole stock count (a test fails if the app does).
- Never put a secret in the front end.
- Keep marketplace data apart from the shop's own Firestore data; trade customers of the POS and shoppers on mwakete.com are not joined.
- Mark a record as sent only after the server confirms its id.
- Run the connection test after a change to the files listed in `INTEGRATION_TEST.md`.
