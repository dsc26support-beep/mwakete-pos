# Mwakete POS

Standalone, no-build-step PWA starter for a free, offline-first point of sale.

## Current implementation
- Responsive cashier interface and product catalogue.
- IndexedDB persistence for products, settings and sales.
- Offline app-shell caching with a service worker.
- Local cash sale recording and pending-sync status.
- Unique transaction IDs and an Apps Script sample using `LockService` and duplicate-ID checks.
- Explicit integration boundaries for Google and Mwakete.
- **Help & guides tab (Guides & Links)** — hybrid management model:
  - *Official guides and links* (Mwakete-managed) are bundled in `js/guides.js`, cached by the service worker, and work offline. They are updated through normal app releases and are read-only for businesses.
  - *Business links and staff notes* (owner-managed) are stored locally in the IndexedDB `settings` store (keys `helpResources`, `helpBookmarks`, `helpRecent`). They are **per device only**: not synced, not shared with staff on other devices, not encrypted. No schema migration; existing products, sales and settings are untouched.
  - Search (title, subtitle, description), categories, step-by-step guides, bookmarks, recently viewed.
  - External links: https only, no embedded credentials, no localhost/IP/intranet hosts, `rel="noopener noreferrer"`, and a confirmation naming the destination site before leaving the app.
  - **Not implemented yet:** admin publish/update/archive UI and remote guide updates (needs the authenticated Mwakete backend), owner-vs-cashier permissions, cross-device sync of business links, screenshots, video tutorials, delivery of problem reports to Mwakete (see below), and an official Mwakete Marketplace link (URL not yet supplied; add it to `OFFICIAL_LINKS` once confirmed).
  - **Support contacts** (supplied by the Mwakete owner, in `SUPPORT_CONTACTS` in `js/guides.js`): email `admin@mwakete.com`, Messenger `https://m.me/moote.nakau`, phone `+686 73052765` (Kiribati). Shown under "Contact Mwakete Support"; Messenger goes through the leave-the-app confirmation. The Messenger handle looks like a personal profile — confirm it is the intended business channel.
  - **Report a problem:** form on the Help tab (also "Report a problem with this guide"). Reports are saved **on this device only (`helpReports`) and are never sent automatically** — each is labelled "Not sent". Users can Copy a report, or Email it to `SUPPORT_EMAIL` (`admin@mwakete.com`), which opens the user's own email app — nothing is sent until they press send there. Technical details (app version, online status, browser) are opt-in and contain no sales, product or customer data. A server-side report inbox needs the authenticated backend.
  - To change an official guide, edit `OFFICIAL_GUIDES` in `js/guides.js`, and bump `CACHE` in `service-worker.js` so devices refresh.

## Business types (tiers)
One app, three tiers, chosen in **Business setup → Business type** (stored locally under the `tier` setting). Switching never deletes data; it only shows or hides screens.

| Tier | For | Status |
| --- | --- | --- |
| **Counter** | Restaurants, micro-sellers (very limited products) | The original app, unchanged. Default for every existing install. |
| **Retail** | Shops with many products | Barcode scan-to-add (keyboard-style scanner + Enter, exact SKU match), reorder levels and low-stock list, product categories, percent/fixed discounts, receipts (print/copy/reopen from Sales history), customers, and reports (sales by day/category, top products, stock value). |
| **Wholesale** | Trade sellers | **Parts 1-3 of 4 built (trade selling, invoices and credit ledger, purchasing):** everything in Retail plus named **price lists** (per-product price per list; falls back to the base price), **pack sizes** (e.g. Carton = 24; own barcode; optional fixed pack price, else unit price × units; stock always counted in single units), **trade customers** (price list, credit limit and payment terms as notes), and tax settings (default 12.5%, prices before tax, per-product tax-exempt flag). Choosing a trade customer selects their price list at the till and re-prices the cart. **Part 2 (invoices and credit ledger):** every Wholesale sale is a **tax invoice** (prices before tax, 12.5% by default, tax computed once on the taxable amount after a pro-rata discount, per-product exempt flag), paid at the till or **on account** (needs a trade customer). Invoice numbers are `INV-<device code>-<n>`. Over a customer's credit limit you get a warning and can continue (offline, the balance can be stale). The **Accounts** tab shows each trade customer's *confirmed* balance (from the ledger) plus *pending on this device*, lets you record cash payments against the account balance (not matched to invoices), and lists invoices. A rejected record is kept, shows its reason, and can be retried. **The credit ledger is NOT production-ready** (see Ledger below). **Part 3 (purchasing):** suppliers and **purchase orders** with a unit cost per line (a pack size multiplies the quantity into single units). A draft stays on the device and can be edited; **placing** the order freezes it, gives it a number `PO-<device code>-<n>`, and queues it for sync. Goods are received in **one or more deliveries**; each delivery adds to local stock **atomically** (the delivery record and every stock change are saved together or not at all, via `POSDB.transact`) and remembers the last cost per product. Receiving more than outstanding asks for confirmation and is flagged as an over-receipt. An order can be **closed** (short delivery accepted) or **cancelled** (only if nothing was received). Status and outstanding quantities are derived from the order, its deliveries and its events, never stored twice. **A delivery the ledger rejects does not undo local stock** (the goods arrived); it is flagged with the reason. **Not built yet:** quotes and delivery notes (PR 4); also supplier balances/payments, tax on purchases (input tax), purchase returns, editing a placed order, sales-driven stock movements on the server; also refunds/credit notes, voiding invoices, per-invoice payment allocation and customer statements. See `docs/ROADMAP.md`. |

Important limits:
- The tier is a **UI setting, not an authorization boundary**. Real enforcement needs the authenticated backend.
- Customers, reports, stock counts and discounts are **local to the device** (IndexedDB). Reports are not the cloud ledger. Customer names/phones are never synchronised; a sale carries only an opaque `customerId`.
- Not included: camera barcode scanning, thermal-printer drivers, cross-device customer sync.
- Wholesale part 3 adds IndexedDB version 5 (`suppliers`, `purchaseOrders`, `receipts`, `poEvents`) and `POSDB.transact(stores, fn)`, one transaction in which every write succeeds or none does. Products gain an optional `lastCost`. Draft orders are never synced; only placed orders, deliveries and close/cancel events are.
- Wholesale part 2 adds IndexedDB version 4 (a `payments` store). An invoice is stored **on the sale** (`sale.invoice`, `sale.tax`), so a sale and its invoice are saved in one atomic write; for an invoice `sale.total` is the **gross** amount owed and reports subtract `sale.tax`. Counter and Retail sales are unchanged.
- Wholesale part 1 adds IndexedDB version 3 (a `priceLists` store). Products gain optional `prices` (per list), `packs` and `taxExempt`; customers gain optional `type:"trade"`, `priceListId`, `creditLimit`, `terms`, `taxNumber`; a sale line for a pack carries `packId`/`packUnits` and its `productId` still points at the product. Counter and Retail sales are saved exactly as before. Price lists, trade customers and credit limits are **local to the device**; a credit limit is only a note until the PR 2 ledger exists.
- Data model is additive only: IndexedDB version 2 adds a `customers` store; products gain optional `category`/`reorderLevel`; Retail sales gain optional `tier`, `subtotal`, `discount`, `customerId`. Counter sales are saved exactly as before.
- The sample Apps Script (`google-apps-script/Code.gs`) now recomputes every sale in integer cents and **rejects** a total that does not equal items minus discount, a discount above the subtotal, or malformed line items. It also stores Discount / Customer ID / Tier columns and upgrades an old 6-column sheet header. Re-deploy your Apps Script after updating.

## Credit ledger (Wholesale invoices) — NOT production-ready
Invoices, payments and balances are kept in the **business's own Google Sheet** through `google-apps-script/Code.gs` (schema v2). Read this before enabling it:
- **No verified sign-in.** The Apps Script cannot yet verify who is calling it (secrets may not live in the browser). Do **not** use the ledger with real customer or payment data until authenticated Google sign-in and owner-authorised provisioning exist.
- **Off until the owner switches it on.** Invoices and payments are rejected with "Ledger not enabled" unless the owner sets the script property `LEDGER_ENABLED=true`. Optional `TAX_RATE` (for example `12.5`) rejects invoices at any other rate. Plain sales (Counter, Retail and cash sales without an invoice) never need the ledger.
- **The server does not trust the browser's money.** It recomputes subtotal, discount, taxable amount, tax and total in integer cents, rejects any mismatch, and computes each customer's **balance itself** (invoices on account minus payments). The app never sends a balance.
- **Idempotent and per-record.** Re-sending a record is safe (stored once). The server answers for each record: accepted or rejected with a reason; one bad record never blocks the rest. The app marks a record **synced only when the server returns its id**. A reused invoice number with a different sale id is rejected.
- **The credit limit lives in the owner's Sheet.** The app seeds a trade customer's limit into the `Customers` tab the first time; after that only the owner edits it there. Invoices over the limit are flagged in the `Invoices` tab.
- Sheets created: `Invoices`, `Payments`, `Customers` (plus new columns on `Sales`), and for purchasing `PurchaseOrders` (an immutable snapshot taken when the order is placed), `Receipts`, `PoEvents` and `StockMovements` (**written by the server** from accepted deliveries, one row per line, idempotent). **After updating, re-deploy `Code.gs`.** Customer names, trade details, supplier names and costs are written to that Sheet. Purchasing records are gated by the same `LEDGER_ENABLED` switch.
- Purchasing on the server: totals are recomputed in cents; an order number can be used once; a delivery must reference a recorded order, cannot exceed the ordered quantity per line unless flagged as an over-receipt, and is judged **oldest first** regardless of the order the browser lists it in; a delivery after a close/cancel is rejected; every line of a delivery is validated before anything is written. If your Apps Script is out of date the app says so instead of leaving purchasing records pending silently.
- Prices are chosen by the browser, so the server can verify arithmetic only; stock stays local; balances shown offline can be out of date.
- **Tax has not been reviewed by an accountant.** `docs/TAX_REVIEW.md` lists exactly what the software does (rate, exempt goods, discount, rounding), with worked examples, and the questions to ask. Do not rely on Wholesale invoices for real tax purposes until that review is done.

## Tests
No build step or dependencies. Requires Node 20+:

```powershell
npm test
```

`npm test` runs the unit tests in `tests/*.test.js`: guides/reports/support contacts, tier rules, discount/receipt/report/customer logic, and the real `Code.gs` loaded with stubbed Google services (validation, idempotency, header upgrade).

Browser test (optional, needs Playwright + Chromium; not part of `npm test`):

```powershell
npm run test:e2e
```

`tests/e2e/tiers.e2e.js` seeds a v1 database like an existing install, upgrades it, and checks Counter is unchanged, Retail features work, offline reload keeps data, and switching tiers keeps data. `tests/e2e/purchasing.e2e.js` seeds a v4 database, upgrades it to v5, and covers suppliers, drafts (edit, then place), partial deliveries that raise stock, a forced mid-transaction failure that must write nothing, over-receipt confirmation, close and cancel, sync against the **real `Code.gs`** (ledger off, then on, a poisoned order, an out-of-date script) and offline reload. `tests/e2e/invoices.e2e.js` seeds a v3 database, upgrades it to v4, and runs invoices, over-limit warnings, payments and rejected/retried records against the **real `Code.gs`** (served to the browser through a stub), including a poison record, reports excluding tax, and offline reload. `tests/e2e/wholesale.e2e.js` seeds a v2 (Retail) database, upgrades it to v3, and checks price lists, pack sales (stock in single units), trade-customer pricing, re-pricing, barcode scan of a pack, tier switching and offline reload.

## Important status
This is a **working local prototype / integration foundation**, not a production-ready POS. It does not yet implement secure Google OAuth, automatic Google Drive/Sheets/Apps Script provisioning, production authentication, Mwakete API integration, refunds, staff permissions, multi-outlet inventory, digital-payment verification, or a complete server-authoritative stock ledger. Do not use it for live business transactions until those items are implemented and independently tested.

The Apps Script sample is a starting point only. Its endpoint currently accepts requests without production-grade identity verification. Do not deploy it publicly with real customer or financial data. Add authenticated identity validation, strict access control, schema validation, rate limiting and audit logging first.

## Run locally
Serve this directory over localhost (service workers and IndexedDB require a secure context; localhost is treated as secure). For example, with Python installed:

```powershell
cd C:\path\to\Mwakete-POS
py -m http.server 8080
```

Open `http://localhost:8080`.

## Deploy to Cloudflare Pages
Create a Pages project connected to this repository. Framework preset: **None**. Build command: leave empty. Build output directory: `/`.

## Google backend direction
The intended model is one Google-owned data environment per independent business. The owner authorises Google access; provisioning creates the spreadsheet and backend under that owner's account. The secure OAuth + provisioning broker is not included yet. Never request or store a Google password, OAuth client secret, refresh token or service-account private key in browser code or Git.

## Mwakete integration
Mwakete sellers must use the existing Mwakete identity, customer and inventory services. Implement the adapter in `js/integrations/mwakete.js` only after inspecting the current Mwakete repository and confirming the actual API contracts. Do not create a second source of truth for marketplace stock or customers.

## Data and privacy
- Local browser data is stored in IndexedDB on the device.
- Device users with access to the browser profile may be able to access local data. Add device-level protection and a secure local-data policy before production.
- Independent businesses must have separate Google-owned data stores and access permissions.
- Never sync or expose one retailer's private customer records to another retailer.
- Digital payment selection is currently labelled unverified and must not be treated as proof of payment.

## Project structure
- `index.html`, `css/`, `js/`: POS application
- `service-worker.js`, `manifest.webmanifest`: PWA shell
- `google-apps-script/`: sample per-business Apps Script backend
- `docs/`: implementation roadmap and API contracts
