# Mwakete ↔ POS: the API the POS needs (PROPOSAL for the Mwakete developers)

**SUPERSEDED (2026-12-04): Mwakete's real contract is in `docs/MWAKETE_INTEGRATION.md`; use that, not this file.** Original note: **this is a proposal, not Mwakete's real API.** mwakete.com could not be read while this was written (the build environment had no network access to it), and no API documentation was supplied. Nothing in the POS calls Mwakete today. If Mwakete already has equivalent endpoints, map them to the table in `docs/MWAKETE_INTEGRATION.md` and discard this file.

## What the POS will do once this exists
1. A seller connects a POS device to **their existing Mwakete store** (no second account, no second customer list).
2. The POS **reads** the store's products and stock (read-only first).
3. A sale made in the POS is **sent once** to Mwakete; the POS marks it synced **only when Mwakete returns the sale id**.
4. Marketplace data stays apart from independent-business (Firebase) data.

## Requirements (all must be met before the POS connects to anything live)
| # | Requirement | Why |
|---|---|---|
| 1 | HTTPS only; a **test environment** and test seller accounts | nothing is tried on live data |
| 2 | **Delegated sign-in** (OAuth 2.0 authorisation-code with PKCE, or an equivalent device-authorisation flow) returning a short-lived access token for **one store**; revocable by the seller | the POS never sees the seller's password and holds no long-term secret in the browser |
| 3 | Every call carries `Authorization: Bearer <token>`; the **store is taken from the token**, never from a request field | a browser cannot choose another seller's store |
| 4 | `GET /pos/v1/products?cursor=&limit=` → `{items:[{id, name, sku, barcode, price, currency, stock, category, updatedAt}], next}` | catalogue pull, paged, small payloads (low-cost phones) |
| 5 | `GET /pos/v1/stock?ids=` → `{items:[{id, stock, updatedAt}]}` | cheap stock refresh |
| 6 | `POST /pos/v1/sales` with header `Idempotency-Key: <POS sale id>` and body `{id, createdAt, currency, items:[{productId, quantity, unitPrice}], total, paymentMethod, paymentVerified:false}` → `201 {id, receiptNo?}`; the **same key sent again returns the same sale, never a second one** | safe retries after lost connections |
| 7 | Server **recomputes the total** and rejects a mismatch with `422 {code:"total_mismatch"}`; prices come from Mwakete's catalogue unless the seller allows overrides | the server never trusts browser money |
| 8 | Stock effect of a sale is applied by Mwakete (single source of truth) | no second inventory authority |
| 9 | Errors: `401` token expired (POS re-authorises), `403` store not allowed, `404` unknown product (kept with reason), `409` stock conflict, `422` validation (kept with reason), `429`/`5xx` retry with back-off | clear, per-record outcomes |
| 10 | CORS allows the POS origin (`https://mwakete-pos.web.app`) for the above paths | browser app, no server relay |
| 11 | A webhook or poll endpoint for **order status changes** (optional, later) | online orders appearing at the till |

## Rules the POS already follows (so Mwakete knows what to expect)
- A sale is **pending** until Mwakete confirms its id; a refused sale is kept with Mwakete's reason and is never retried blindly.
- Digital payment methods are sent as **recorded, not verified** (`paymentVerified:false`). Only cash is `true`.
- The POS never stores a token in files or source control. Access tokens live in memory (and are re-obtained when the app reopens).
- Customer personal data is sent to Mwakete only if the seller turns that on, and only the fields Mwakete's customer service already holds.

## What the POS needs from Mwakete's team to start building
The base URL for test and live, the OAuth client registration for the POS (client id, redirect URI `https://mwakete-pos.web.app/`), one test store with a few products, and the exact response shapes if they differ from the above.
