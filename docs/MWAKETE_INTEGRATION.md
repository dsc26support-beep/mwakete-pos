# Mwakete Marketplace integration (optional)

**Status (2026-12-04): contract found, link NOT built yet.** The real Mwakete backend is the public repository `dsc26support-beep/simple-kiri-shop` (an Apps Script web app on a Google Sheet). This page records what that code actually offers, read from the repository on 2026-12-04 (shallow clone, branch `main`). Nothing has been called live: the sandbox cannot reach `script.google.com`, and nothing in the POS calls Mwakete today. `docs/MWAKETE_API_SPEC.md` was my earlier *proposal*; Mwakete already has its own contract, below, and the proposal is superseded by it.

The POS works fully on its own. `js/integrations/mwakete.js` is still a closed door (no network call). Mwakete's own site already links to this POS (`MWAKETE_POS_URL = https://mwakete-pos.web.app` in `assets/js/config.js`) and its seller help says "Sign in with your Mwakete seller account", so the intended design is the one below.

## Verified facts (all paths are in `simple-kiri-shop`)

| Topic | What the code says | Source |
|---|---|---|
| Transport | One web-app URL ending `/exec` (public, in `assets/js/config.js`). Reads are `GET ?action=...`; everything else is `POST` with a JSON body sent as `text/plain` (no preflight). Every answer is `{ok:true,...}` or `{ok:false,error}` with HTTP 200, so branch on `ok`. POST answers via a 302; senders must follow it. | `docs/architecture.md` s1, `assets/js/api.js`, `docs/pos-integration-architecture.md` |
| Seller sign-in | `POST {action:"loginOwner", username, password}` returns a session `token` (7 days) or, with 2FA, `{twoFactorRequired:true, pendingToken}` then `verifyLoginCode`. Protected actions carry `token` in the body. Google/Facebook seller sign-in also exist. | `docs/architecture.md` s7, `apps-script/Auth.gs`, `docs/auth.md` |
| Read catalogue and stock | `listOwnerProducts` (protected) returns the seller's products with variants (`Label, Price, SKU, StockQty`). Stock model: physical `StockQty`, held `ReservedQty`, available = max(0, stock - held). | `docs/architecture.md` s5-6, `docs/pos-integration-architecture.md` |
| Read online orders | `listOwnerOrders` (protected). Orders are never written by a POS sale. | `docs/architecture.md` s5, `apps-script/IntegrationHub.gs` header |
| Send POS sales / returns / counts | **`posPush`** (public, signed, no session): body `{action:"posPush", connectionId, timestamp, payload, signature}`; `signature` = hex HMAC-SHA256(secret, `connectionId.timestamp.payload`), payload is the exact JSON string sent; timestamp within 5 minutes. Events: `ping`, `sale`, `refund`, `stock`. | `apps-script/IntegrationHub.gs` (`actionPosPush`, `hubNormalizeSale/Refund/Stock`), `docs/pos-integration-setup.md` |
| Idempotency | Same event `id` is a duplicate and is ignored (answer `{duplicate:true}`); a higher sale `version` updates, an older one is ignored. | `IntegrationHub.gs` `hubIdempotencyKey`, `actionPosPush` |
| Item matching | Exact external variant/product id, SKU or unique barcode. **Never by name.** A sale is all-or-nothing: one unmatched line holds the whole sale for the seller to map. | `docs/pos-integration-architecture.md` |
| A sale is a fact | Applied as a stock change even if Mwakete's number was wrong (floor 0); an attention item is raised if oversold. A stock count is never applied automatically; the seller chooses. | same |
| Errors | `bad_request`, `too_large`, `invalid_signature`, `rate_limited` (120/min), `stale_timestamp`, `paused`, `bad_payload`, `not_enabled`. Responses `status`: applied, needs_mapping, conflict, pending_parent, failed, rejected, echo. | `IntegrationHub.gs` |
| Online orders to the seller's system | Outbox sends signed `order.created/paid/cancelled/completed` to a seller **HTTPS URL**; it needs a server that can receive, which a browser app cannot. | `docs/pos-integration-setup.md` s3 |
| Off by default | Script Property `POS_HUB` must be `on`; the seller creates a connection in `owner/integrations.html` and copies the Connection ID and Secret (shown once). | `docs/pos-integration-setup.md` s1-2 |
| Limits | `posPush` payload 60,000 characters, 200 lines per sale, whole quantities only, sale time not more than 24 h ahead or 2 years back. | `IntegrationHub.gs` |

## Design for the POS link (not built)

1. **Sign in with Mwakete**: the seller types their Mwakete username and password (and 2FA code) into the POS; the POS sends them only to the Mwakete web app, keeps only the 7-day session token (IndexedDB), and never stores the password.
2. **Products and stock in (read-only first)**: `listOwnerProducts` into a separate marketplace store, matched to POS products by exact SKU/barcode. Never overwrite POS prices or stock automatically.
3. **Sales out**: each completed POS sale becomes a `sale` event whose `id` is the POS transaction id; the POS marks it `synced` only when Mwakete answers `applied` or `duplicate`; `needs_mapping` / `conflict` / `failed` stay visible with the reason and can be retried. Refunds use `refund`.
4. **Marketplace orders in**: poll `listOwnerOrders` read-only into a "marketplace orders" list; never mix with independent-business Firebase data.
5. **Secret handling**: the posPush secret is entered by the seller, held on that device only (never in files or Git). Risk to state in SECURITY.md: anyone with the device can forge sales for that seller's stock; a small relay that signs server-side would remove this and is a later step.

## What is needed to go live
- The Mwakete owner switches `POS_HUB` to `on` and deploys the current backend (`?action=getVersion` check).
- The POS allows the Apps Script hosts in its content-security `connect-src` (`script.google.com`, `script.googleusercontent.com`) and in this build environment.
- A test seller account and a test connection (ID + secret), supplied through a secure form, never pasted in chat or code.

## Rules (unchanged)
- Marketplace sellers use the existing Mwakete identity, customers and inventory; never create a second source of truth.
- Keep marketplace data separate from independent-business Firestore data.
- Sales reach the marketplace only after the server confirms the sale id; reuse the `pending -> synced` rule.
- Never put a secret in the front end files. Tests for the adapter must prove no call is made without configuration.
