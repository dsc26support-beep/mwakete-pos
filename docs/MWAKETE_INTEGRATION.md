# Mwakete Marketplace integration (optional)

**Status (2026-12-04): version 1 built and tested against a FAKE Mwakete only. Never run against the live Mwakete.** The real Mwakete backend is the public repository `dsc26support-beep/simple-kiri-shop` (an Apps Script web app on a Google Sheet). The contract below was read from that repository on 2026-12-04 (shallow clone, branch `main`). The sandbox that built this cannot reach `script.google.com`, so the POS side is proven against `tests/helpers/fake-mwakete.js`, a stand-in written from that contract. Whether the live service answers the same way is **not** proven until the live test below is done. `docs/MWAKETE_API_SPEC.md` was an earlier *proposal* and is superseded by this page.

The POS works fully on its own. The link is optional: nothing is sent to Mwakete until a seller signs in on the Business setup page.

## What version 1 does
| Part | Behaviour | Code |
|---|---|---|
| Sign in with Mwakete | Email and password go **only** to the Mwakete web app. The password is never stored. Kept on the device: the 7-day session token. 2FA code supported. | `js/integrations/mwakete.js`, `mwakete-ui.js` |
| Connection check | The seller also enters the Connection ID and Secret (shown once in Mwakete's `owner/integrations.html`). A signed `ping` proves them before anything is saved. | `mwakete-ui.js` |
| Sales and credit notes out | Each sale and credit note made **after** connecting becomes a signed `sale` / `refund` event; the event id is the POS record id, the same on every retry. | `js/mwakete-core.js`, `js/mwakete-sync.js` |
| Never "synced" early | A row is `synced` only when Mwakete answers `applied` (or `duplicate`, `echo`, or a verified `pong`). `needs_mapping`, `conflict`, `pending_parent`, `failed` stay visible with Mwakete's message and a Retry button and are **not** retried by themselves. `rate_limited`, `stale_timestamp`, `paused`, `not_enabled`, offline and busy are retried later with backoff (5 s, 15 s, 1 min, 5 min, 15 min, then 30 min; stops after 12 tries and asks for Retry). | `mwakete-core.js` `classify`, `nextDelay` |
| Separate from Firebase | Mwakete's rows live in their own store `mwOutbox` (database version 6). A sale's cloud-account `syncStatus` is never touched. | `js/db.js` |
| Products in (read-only) | `listOwnerProducts` is matched to POS products by exact SKU or barcode, never by name; the page shows matched and not-matched counts. POS prices and stock are never changed by it. | `mwakete-core.js` `matchCatalogue` |
| Marketplace orders in (read-only) | `listOwnerOrders` is polled when the seller presses Sync now. Only order id, status, total, date, delivery method and an item summary are kept; customer name, phone, email and address are dropped. | `mwakete-core.js` `publicOrder` |
| Backups | The token, secret, catalogue and orders are never exported in a backup and never restored from one. The outbox is not part of a backup. | `js/backup.js` |

Not built: stock *from* Mwakete into POS stock, writing to Mwakete products or orders, order notifications (Mwakete's outbox needs a server that can receive, which a browser cannot), automatic stock counts, and a signing relay (below).

## Verified facts (all paths are in `simple-kiri-shop`)
| Topic | What the code says | Source |
|---|---|---|
| Transport | One web-app URL ending `/exec` (public, in `assets/js/config.js`, copied to `js/integrations/mwakete-config.js`). Reads are `GET ?action=...`; everything else is `POST` with a JSON body sent as `text/plain` (no preflight). Every answer is `{ok:true,...}` or `{ok:false,error}` with HTTP 200, so branch on `ok`. POST answers via a 302; `fetch` follows it. | `docs/architecture.md` s1, `assets/js/api.js` |
| Seller sign-in | **`loginOwner` is retired.** Current flow: `customerPasswordLogin {email,password,sharedDevice}` returns a shopper `token`; `ownerFromCustomer {customerToken}` returns the owner `token` (7 days), or `{twoFactorRequired,pendingToken}` then `verifyLoginCode {pendingToken,code}`, or `{noStore:true}`. `logoutOwner {token}` ends it. Protected actions carry `token` in the body. | `apps-script/Auth.gs`, `docs/auth.md` |
| Read catalogue | `listOwnerProducts {limit<=100, offset}` returns `{products[{productId,name,variants[{variantId,label,price,sku,stockQty,status}]}],total,hasMore}`. | `docs/architecture.md` s5-6 |
| Read orders | `listOwnerOrders` (protected). Includes customer personal data, which the POS discards. | `apps-script/IntegrationHub.gs` |
| Send sales / returns | **`posPush`** (public, signed, no session): `{action:"posPush", connectionId, timestamp, payload, signature}`; `signature` = hex HMAC-SHA256(secret, `connectionId.timestamp.payload`) over the exact payload string; timestamp within 5 minutes. Events: `ping`, `sale`, `refund`, `stock`. | `IntegrationHub.gs` `actionPosPush`, `docs/pos-integration-setup.md` |
| Idempotency | Same event id is a duplicate and is ignored (`{ok:true,duplicate:true}`). | `IntegrationHub.gs` `hubIdempotencyKey` |
| Item matching | Exact external id, SKU or unique barcode. **Never by name.** A sale is all-or-nothing: one unmatched line holds the whole sale. | `docs/pos-integration-architecture.md` |
| Errors | `bad_request`, `too_large`, `invalid_signature`, `rate_limited` (120/min), `stale_timestamp`, `paused`, `bad_payload`, `not_enabled`. Statuses: applied, needs_mapping, conflict, pending_parent, failed, rejected, echo. | `IntegrationHub.gs` |
| Off by default | Script Property `POS_HUB` must be `on`; the seller creates a connection in `owner/integrations.html` (ID and secret shown once). | `docs/pos-integration-setup.md` |
| Limits | Payload 60,000 characters, 200 lines per sale, whole quantities only (a pack is sent as whole units at the per-unit price). | `IntegrationHub.gs` |

## Categories
The POS product categories are Mwakete's own 16 seller categories (`CATEGORIES` in `simple-kiri-shop/assets/js/helpers.js`, `docs/categories.md`): ids `food, fashion, electronics, home, building, vehicles, fishing, agriculture, handicrafts, property, services, education, events, solar, hire, rental`. `product.category` holds the label (for example "Food & Groceries"); `CategoryCore.idOf(label)` gives Mwakete's id. Not copied: `featured` (a view), `other` (no longer offered to sellers) and the subcategory register. Sales events still match products by exact SKU/barcode, never by category, so categories are not needed for the sale link; they are kept aligned for a later product push. Assumption: Mwakete's list does not change without notice; `js/categories.js` is a fixed copy and `tests/categories.test.js` pins it.

## Security notes
- **The secret is on the device.** Anyone who can use that device can read the Connection secret from the browser's storage and forge sales that reduce that seller's marketplace stock. The seller's other data is not exposed by it. A small relay that signs on a server would remove this; it is a later step. Keep the till PIN-locked; whether Mwakete lets a seller revoke or replace a connection secret has not been checked here.
- The password is sent only to the fixed Mwakete script address; the adapter refuses any other address (pattern check) and the page's content-security policy allows only `script.google.com` and `script.googleusercontent.com` besides Firebase.
- Mwakete's web app answers with HTTP 200 whatever the result, so every answer is judged by its `ok`/`status` fields, never by the HTTP code alone.
- A restored backup never marks anything sent, and only records made after the connect time are ever queued, so old history cannot be counted twice.

## What is needed to prove it live (blocked until done)
1. The Mwakete owner deploys the current backend (`?action=getVersion`) and sets Script Property `POS_HUB` to `on`.
2. A **test** seller account and a test connection (ID and secret), supplied through a secure form, never pasted in chat or code.
3. The environment that runs the live check must be able to reach `script.google.com` and `script.googleusercontent.com`.
4. Then run one real `ping`, one sale of one unit against a test product, a repeat of the same sale (expect `duplicate`), an unknown SKU (expect `needs_mapping`), and a refund; check the stock in Mwakete each time.

## Rules (unchanged)
- Marketplace sellers use the existing Mwakete identity, customers and inventory; never a second source of truth.
- Marketplace data stays separate from independent-business Firestore data.
- A sale is synced to Mwakete only after Mwakete confirms its id.
- No key, secret, password or token in front-end files or Git (`tests/mwakete.test.js` scans the source for this).
