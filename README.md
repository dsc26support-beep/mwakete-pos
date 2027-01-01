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
  - **Official Mwakete Marketplace link:** `https://mwakete.com` is in `OFFICIAL_LINKS` ("Mwakete Marketplace"). The marketplace (mwakete.com) links back to this POS as its official till. The two backends stay separate — this is a link, not the deeper account/stock integration (see `g-marketplace`, still marked not active).
  - **Digital Asset Links:** `assetlinks.json` (repo root) is served at `/.well-known/assetlinks.json` via a `firebase.json` rewrite, so the Play TWA (`com.mwakete.pos`) can open this app full-screen. `appAssociation` is `NONE` there: with the default, Firebase Hosting answers with a file it makes itself, which was empty. Each live deploy checks the file on the live address and fails if it does not name the app (the POS itself is live by then). The SHA-256 fingerprint is a placeholder until the first Play upload.
  - **Not implemented yet:** admin publish/update/archive UI and remote guide updates (needs the authenticated Mwakete backend), owner-vs-cashier permissions, cross-device sync of business links, screenshots, video tutorials, and delivery of problem reports to Mwakete (see below).
  - **Support contacts** (supplied by the Mwakete owner, in `SUPPORT_CONTACTS` in `js/guides.js`): email `admin@mwakete.com`, Messenger `https://m.me/moote.nakau`, phone `+686 73008629` (Kiribati). Shown under "Contact Mwakete Support"; Messenger goes through the leave-the-app confirmation. The Messenger handle looks like a personal profile — confirm it is the intended business channel.
  - **Report a problem:** form on the Help tab (also "Report a problem with this guide"). Reports are saved **on this device only (`helpReports`) and are never sent automatically** — each is labelled "Not sent". Users can Copy a report, or Email it to `SUPPORT_EMAIL` (`admin@mwakete.com`), which opens the user's own email app — nothing is sent until they press send there. Technical details (app version, online status, browser) are opt-in and contain no sales, product or customer data. A server-side report inbox needs the authenticated backend.
  - To change an official guide, edit `OFFICIAL_GUIDES` in `js/guides.js`, and bump `CACHE` in `service-worker.js` so devices refresh.

## Business types (tiers)
One app, three tiers, chosen in **Business setup → Business type** (stored locally under the `tier` setting). Switching never deletes data; it only shows or hides screens.

| Tier | For | Status |
| --- | --- | --- |
| **Counter** | Restaurants, micro-sellers (very limited products) | The original app, unchanged. Default for every existing install. |
| **Retail** | Shops with many products | Barcode scan-to-add (keyboard-style scanner + Enter, exact SKU match), reorder levels and low-stock list, product categories, percent/fixed discounts, receipts (print/copy/reopen from Sales history), customers, and reports (sales by day/category, top products, stock value). |
| **Wholesale** | Trade sellers | **All 4 parts built (trade selling, tax invoices and credit accounts, purchase orders, quotes and delivery notes):** everything in Retail plus named **price lists** (per-product price per list; falls back to the base price), **pack sizes** (e.g. Carton = 24; own barcode; optional fixed pack price, else unit price × units; stock always counted in single units), **trade customers** (price list, credit limit and payment terms as notes), and tax settings (0% until the shop sets its rate, prices before tax, per-product tax-exempt flag). Choosing a trade customer selects their price list at the till and re-prices the cart. **Part 2 (invoices and credit ledger):** every Wholesale sale is a **tax invoice** (prices before tax, 0% until the shop sets its rate, tax computed once on the taxable amount after a pro-rata discount, per-product exempt flag), paid at the till or **on account** (needs a trade customer). Invoice numbers are `INV-<device code>-<n>`. Over a customer's credit limit you get a warning and can continue (offline, the balance can be stale). The **Accounts** tab shows each trade customer's *confirmed* balance (from the ledger) plus *pending on this device*, lets you record cash payments against the account balance (not matched to invoices), and lists invoices. A rejected record is kept, shows its reason, and can be retried. **The credit ledger is NOT production-ready** (see Ledger below). **Also built (see "What the app does" below):** purchase orders and suppliers, quotes that become invoices once, delivery notes, credit notes (refunds), customer statements with oldest-first payment allocation. **Not built:** per-invoice payment allocation stored as a record (it is worked out from the records instead), voiding an invoice other than by a credit note, tax-law review of invoice wording. See `docs/ROADMAP.md`. |

Important limits:
- The tier is a **UI setting, not an authorization boundary**. Real enforcement needs the authenticated backend.
- Customers, reports, stock counts and discounts are **local to the device** (IndexedDB). Reports are not the cloud ledger. Customer names/phones are never synchronised; a sale carries only an opaque `customerId`.
- Not included: thermal-printer drivers, cross-device customer sync.
- Wholesale part 2 adds IndexedDB version 4 (a `payments` store). An invoice is stored **on the sale** (`sale.invoice`, `sale.tax`), so a sale and its invoice are saved in one atomic write; for an invoice `sale.total` is the **gross** amount owed and reports subtract `sale.tax`. Counter and Retail sales are unchanged.
- Wholesale part 1 adds IndexedDB version 3 (a `priceLists` store). Products gain optional `prices` (per list), `packs` and `taxExempt`; customers gain optional `type:"trade"`, `priceListId`, `creditLimit`, `terms`, `taxNumber`; a sale line for a pack carries `packId`/`packUnits` and its `productId` still points at the product. Counter and Retail sales are saved exactly as before. Price lists, trade customers and credit limits are **local to the device**; a credit limit is only a note until the PR 2 ledger exists.
- Data model is additive only: IndexedDB version 2 adds a `customers` store; products gain optional `category`/`reorderLevel`; Retail sales gain optional `tier`, `subtotal`, `discount`, `customerId`. Counter sales are saved exactly as before.
- The sample Apps Script (`google-apps-script/Code.gs`) now recomputes every sale in integer cents and **rejects** a total that does not equal items minus discount, a discount above the subtotal, or malformed line items. It also stores Discount / Customer ID / Tier columns and upgrades an old 6-column sheet header. Re-deploy your Apps Script after updating.

## Credit ledger (Wholesale invoices) — NOT production-ready
> **Update:** with a **cloud account** (Firebase) the invoices, payments and credit notes go to Firestore instead, with a verified sign-in, owner/cashier roles and append-only rules. That removes the "no verified sign-in" problem described below. It does **not** make the ledger production-ready on its own: the server still cannot recompute a sale's total (no Cloud Functions), so the owner's and cashiers' devices are trusted for prices and arithmetic. The Google Sheet ledger below is the older optional backend.

Invoices, payments and balances are kept in the **business's own Google Sheet** through `google-apps-script/Code.gs` (schema v2). Read this before enabling it:
- **No verified sign-in.** The Apps Script cannot yet verify who is calling it (secrets may not live in the browser). Do **not** use the ledger with real customer or payment data until authenticated Google sign-in and owner-authorised provisioning exist.
- **Off until the owner switches it on.** Invoices and payments are rejected with "Ledger not enabled" unless the owner sets the script property `LEDGER_ENABLED=true`. Optional `TAX_RATE` (for example `12.5`) rejects invoices at any other rate. Plain sales (Counter, Retail and cash sales without an invoice) never need the ledger.
- **The server does not trust the browser's money.** It recomputes subtotal, discount, taxable amount, tax and total in integer cents, rejects any mismatch, and computes each customer's **balance itself** (invoices on account minus payments). The app never sends a balance.
- **Idempotent and per-record.** Re-sending a record is safe (stored once). The server answers for each record: accepted or rejected with a reason; one bad record never blocks the rest. The app marks a record **synced only when the server returns its id**. A reused invoice number with a different sale id is rejected.
- **The credit limit lives in the owner's Sheet.** The app seeds a trade customer's limit into the `Customers` tab the first time; after that only the owner edits it there. Invoices over the limit are flagged in the `Invoices` tab.
- Sheets created: `Invoices`, `Payments`, `Customers` (plus new columns on `Sales`). **After updating, re-deploy `Code.gs`.** Customer names and trade details on invoices are written to that Sheet.
- Prices are chosen by the browser, so the server can verify arithmetic only; stock stays local; balances shown offline can be out of date.

## Tests
No build step or dependencies. Requires Node 20+:

```powershell
npm test
```

`npm test` runs the unit tests in `tests/*.test.js` (455 at the last run): guides/reports/support contacts, tier rules, discount/receipt/report/customer logic, sync and roles, backups, scanning, receipt sharing, App Check wiring, the Phase A `FirestoreBackend` adapter, vendored-file hashes, and the real `Code.gs` loaded with stubbed Google services (validation, idempotency, header upgrade). Besides these there are 25 browser suites (`npm run test:e2e`), an accessibility scan (`tests/a11y`), 66 Firestore rules tests (`tests/rules`, emulator — the `businesses/**` model plus the Phase A `stores/**` model) and a cloud emulator flow (`tests/e2e/firebase-cloud.e2e.js`).

Browser test (optional, needs Playwright + Chromium; not part of `npm test`):

```powershell
npm run test:e2e
```

`tests/e2e/tiers.e2e.js` seeds a v1 database like an existing install, upgrades it, and checks Counter is unchanged, Retail features work, offline reload keeps data, and switching tiers keeps data. `tests/e2e/invoices.e2e.js` seeds a v3 database, upgrades it to v4, and runs invoices, over-limit warnings, payments and rejected/retried records against the **real `Code.gs`** (served to the browser through a stub), including a poison record, reports excluding tax, and offline reload. `tests/e2e/wholesale.e2e.js` seeds a v2 (Retail) database, upgrades it to v3, and checks price lists, pack sales (stock in single units), trade-customer pricing, re-pricing, barcode scan of a pack, tier switching and offline reload.

### Full test inventory
Run everything with these (each prints its own pass/fail count):

| What | Command | Needs |
| --- | --- | --- |
| Unit tests (455) | `npm test` | Node 20+ |
| Browser suites (19: tiers, wholesale, invoices, refunds, register, stock, trade, CSV, resilience, backup, checkout, catalogue, transactions, delivery, analytics, security, scan, PWA, onboarding) | `NODE_PATH=$(npm root -g) npm run test:e2e` | Playwright + Chromium |
| Firestore rules, emulator (78: `businesses/**`, staff roles, and the Phase A `stores/**` model) | `cd tests/rules && npm install && npm test` | Java 25+ for `firebase-tools@latest`; on an older JDK pin an older CLI, e.g. `npx firebase-tools@13.35.1 emulators:exec --only firestore --project demo-mwakete-pos "node --test *.test.js"` (verified on Java 21) |
| Cloud flows, owner + cashier, emulators | `NODE_PATH=$(npm root -g) npx -y firebase-tools@latest emulators:exec --only auth,firestore --project mwakete-pos "node tests/e2e/firebase-cloud.e2e.js"` | Playwright, Java 11+ |
| Connection to mwakete.com (56 checks) and a read-only check of the live stores | `npm run test:connection`, `npm run check:stores` | Playwright and a copy of `simple-kiri-shop`; see `docs/INTEGRATION_TEST.md` |
| Accessibility scan (axe, WCAG 2.1 A/AA, every screen and business type, plus keyboard checks on dialogs) | `cd tests/a11y && npm install && NODE_PATH=$(npm root -g) node a11y.e2e.js` | Playwright |

Automated accessibility checks catch only part of what matters. A person using a screen reader, large text and the keyboard alone should still try each screen before a shop depends on it.

## What the app does
| Area | What is built | Where |
| --- | --- | --- |
| Link to mwakete.com | Paste the Connection ID and Secret once; store name and logo are kept in step with the Mwakete store (newest change wins, about a minute). Nothing else is shared | Business setup |
| Store logo | Owner adds a logo (PNG/JPG/WebP, shrunk to 256 px, kept on the device) and name; shown in the header, on receipts and on the sign-in panel; store initials in a circle when there is no logo | Business setup |
| Selling | Counter, Retail and Wholesale tills; discounts; barcode Enter-to-add; receipts; pack sizes; price lists | Quick sale |
| Refunds | Partial or full refund of any sale as an append-only **credit note**; the sale is never changed; refunds can never add up to more than the sale; stock can be put back; an invoice on account is credited to the customer's account | Sales history → open a sale → Refund… |
| Cash Box | Open with a float, close with a count; expected cash = float + cash sales + cash payments − cash refunds; shift report; short/over shown | Cash Box |
| Stock | Every hand change (receive, damage, count, correction) recorded with a reason; stock never below 0 | Stock |
| Purchasing | Suppliers and purchase orders (draft → ordered → received or cancelled); receiving adds stock; a received or cancelled order is frozen | Purchasing (Wholesale, owner) |
| Quotes | Quote with exact tax and an expiry date; **Make invoice** loads it into the till at the quoted prices; a quote can become one invoice only | Quotes (Wholesale) |
| Delivery notes | Goods and a signature box, no prices, from any invoice | Receipt of an invoice |
| Statements | A customer's invoices, payments and credit notes with a running balance; payments are matched to the **oldest invoices first** | Accounts → Statement |
| CSV | Import with a preview, per-row problems, duplicate detection (barcode, then name) and stock kept unless you choose otherwise; export with spreadsheet-formula protection | Products |
| Cloud (optional) | Email/password sign-in, verified email, owner and cashier roles, sync of sales, payments, credit notes, shifts, stock changes, products, purchase orders and quotes, owner's whole-business report | Business setup |
| Offline | Everything above works offline; an unfinished sale survives a reload; failed syncs retry by themselves (30 s, then longer, at most every 15 min); long lists stay fast on a slow phone | Always |
| Your data | Download and restore a backup file; erase this till (owner only, after a backup file); diagnostics summary for support (no business content) | Business setup |
| Payments | Cash with change due; EFTPOS, internet banking, M-PAiSA and Teremo with one tap and a reminder to check the money (**recorded**, never verified by the app); references; split payment between two methods, chosen in the payment method list; the shop picks which methods it accepts; hold and resume sales | Quick sale |
| Products | Edit, archive, description, unit, cost price and picture (device only), bulk edits, filters, stock value, out-of-stock alerts, price history | Products |
| Sales history | Receipt numbers, search, filters, details with record checks, CSV export | Sales |
| Receipts | Send through your own email, SMS or WhatsApp app with a queue and statuses you confirm | Sales -> Details |
| Reports | Today / week / month / custom period; filters; profit estimate with stated assumptions; print and CSV | Reports |
| Staff and security | Cashier, manager, inventory, auditor roles; screen-lock PIN and idle lock; tamper-evident activity log; device name | Business setup |
| Barcodes | Keyboard scanners anywhere on the till; camera scanning on Quick sale, Add and Edit product, the product search and the stock take; every new product needs its barcode or gets an internal SKU (`MW-` and five characters); no barcode twice; unknown barcode -> new product; Wholesale: printed labels, on A4 sheets or a label printer | Quick sale, Products, Stock |
| App | Installable (PNG icons), install button, update banner, sync backlog count, first-run set-up card | Always |

More: `docs/ARCHITECTURE.md`, `OFFLINE_SYNC.md`, `DATA_MODEL.md`, `TESTING.md`, `TROUBLESHOOTING.md`, `DEPLOYMENT.md`, `FIREBASE_SETUP.md`, `API_DOCUMENTATION.md`, `MWAKETE_INTEGRATION.md`, `CHANGELOG.md` and the line-by-line `CAPABILITY_REGISTER.md`.

Stock is counted **per device**, unless the tills are linked to a mwakete.com store: then the online count is the true one and every till shares it (`docs/MWAKETE_INTEGRATION.md`). Credit notes, shifts, stock changes, suppliers, purchase orders and quotes sync only through a cloud account.

## Important status
This is a **complete, tested application for a supervised pilot**, not yet a product to rely on without supervision. Do **not** use it for live business transactions until the items in `SECURITY.md` → "Production blockers" are done: an independent security review, a tax-law review of the invoice wording, and a trial on the real phones, barcode scanners and printers in a pilot shop. What it still does **not** do: verify digital payments (a recorded card/mobile payment is only a record), check on the server that a sale's total equals its lines (this needs Cloud Functions on Firebase's paid plan, which this project deliberately does not use), share stock between devices, connect to the Mwakete Marketplace (the API contract is not available), or drive barcode cameras and thermal printers.

The Apps Script sample is the older optional backend. Its endpoint accepts requests without production-grade identity verification. Do not use it with real customer or financial data; use a cloud account instead.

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

### Marketplace category tags (single source of truth)
The product add/edit form's **Category** box suggests the Mwakete marketplace categories, so a POS item tags onto the same list shoppers browse on mwakete.com and the Integration Hub can match it cleanly. The list is **one source**: mwakete.com publishes it at `https://mwakete.com/assets/data/marketplace-categories.json` (generated there from a single array). `js/marketplace-categories.js` fetches and caches it (refreshed at most once a day), falling back to a bundled snapshot so the picker works fully offline and on first run — a category added on the marketplace reaches the POS with no POS release. The box still accepts the shop's own wording; `MwaketeIntegration.marketplaceCategory()` maps a chosen marketplace label to its id for the hub push. This replaced the POS's old hardcoded (and incomplete) category list. `js/category-suggest.js` suggests one of these from the product name: first from how the shop filed similar products, then from a word list keyed by category id. It runs on the device. The suggestion is a button inside the empty box: tapping it fills the box, and saving with the box still empty uses it (owner, 1 January 2027). Typing something else replaces it.

### Shared stock
`js/stock-link.js` keeps one stock count for the store and all linked tills through the marketplace action `posStockSync` (signed connection) or `posStockSyncOwner` (connected store account). The rules are in the file header; the marketplace side is `apps-script/PosStockSync.gs`.

### Online orders on a till
`js/online-orders.js` shows two icons on every screen of a till connected to mwakete.com: how many online orders are open and how many chats have something unread (`posWaiting`, `posWaitingOwner`; two numbers, no switch needed). Messages opens mwakete.com. The bag opens the list of open orders, with the buyer's first name and phone, through the marketplace action `posOpenOrders`. Only for tills linked with a code that the owner switched on (mwakete.com, POS & Integrations). View only, and nothing is saved on the till. Decisions: `docs/ONLINE_ORDERS_PLAN.md`.

### Store account link: catalogue and stock (the way used before the marketplace update)
Setup > "Connect to Mwakete" signs in to the seller's own store (`js/integrations/mwakete-ui.js`). The catalogue is managed online and copied down. Stock is shared by `js/stock-link.js`: the till sends only what changed ("2 fewer"), each change counts once, and the online count is the true one. A whole count is never sent. While this link is on, the hub push below sends nothing.

### Product photos on Quick sale
A photo added on the till is kept at 96 pixels in the product, and at 1000 pixels in the database `mwakete-pos-photos-sharp` until Publish has sent it to mwakete.com (`Photos.keepSharp`, `sendPhoto` in `js/integrations/mwakete-ui.js`).

`js/photos.js` shows each product's photo on its button and on the cart line, or the first letter of its name. A photo that is only an address (from mwakete.com) is downloaded once in a small version and kept in a separate on-device database (`mwakete-pos-photos`), so it shows offline. The copy never enters the product record, the backup or the cloud account. Setting: `productPhotos` (on unless saved as `false`). Tests: `tests/photos.test.js`, `tests/e2e/photos.e2e.js`.

### One-time "Import my Mwakete products" (catalogue sync-down)
A vendor who already lists products on mwakete.com and then adopts the POS can seed an empty till from their existing listings in one step: Setup > Mwakete store > **Import my Mwakete products** (also offered on the first-run set-up card, which opens this section). It is the reverse of Publish and reuses the connected-store link (`MwaketeIntegration.listOwnerProducts`) — no new transport and no new Apps Script deploy. `js/integrations/catalogue-import.js` (pure, unit-tested in `tests/catalogue-import.test.js`) plans the import: it matches each listing to an existing product by **SKU → barcode → marketplace variant id**, **leaves out and names** a listing with the same name as a till product that is not linked (it is never linked or doubled by name; the same rule as automatic adding, `StockLinkCore.plain`), **skips** anything already in the till (non-destructive — a matched product is never overwritten), flags a listing with no code as **need-identifier** instead of importing it by name, and maps each item's category to the shared marketplace taxonomy (`js/marketplace-categories.js`). The screen shows a **preview + count** before writing anything, checks the cloud account and the till again when it is confirmed (products also arrive by themselves), and finishes with an "Imported N, skipped M, P need a code" summary. The written record's id derives from the marketplace id, so the import is **idempotent** — a second run adds nothing. It needs the network to pull; the imported catalogue then works offline. It is owner-authorised: nothing is written until the vendor has connected their own store and confirmed the preview.

### Integration Hub push (server-side signed) — backend ready
The per-business Apps Script backend (`google-apps-script/Code.gs`) can forward a signed sale/refund/stock/ping event to the marketplace's Integration Hub (`action=posPush`), so an in-store sale adjusts the shared marketplace stock. The HMAC secret stays in the backend's Script Properties and never reaches the browser. POST `{ "type":"mwakete_push", "event": { … } }` to the backend; it signs and forwards.

Required Script Properties (all three, or the push fails closed): `MWAKETE_URL` (marketplace web-app `/exec` URL), `MWAKETE_CONN_ID` (the connection id from the marketplace's *Connect a system*, `conn_…`) and `MWAKETE_SECRET` (that connection's secret, shown once). On the marketplace side, the owner must set `POS_HUB=on` and create the connection first. Signature = hex HMAC-SHA256, key = secret, message = `connectionId + "." + timestamp + "." + payload`.

The frontend (`js/integrations/mwakete-push.js`) forwards each newly-synced sale through that backend after a normal sync. It is **opt-in and off by default** — it runs only when the Google Apps Script backend is configured *and* the setting `mwaketeHubPush` is `true`. A sale is pushed once (stamped `mwaketePushedAt`) and the hub also de-dupes by sale id, so retries are safe. Tests: `tests/mwakete-push.test.js` (backend signer) and `tests/mwakete-push.frontend.test.js` (event mapping + push).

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
- `firebase.json`, `firestore.rules`, `firestore.indexes.json`, `.firebaserc`: Firebase project config
- `js/integrations/firebase*.js`, `js/cloud-ui.js`: optional cloud account

## Cloud account (Firebase), optional
- **Settings → Cloud account:** create an account or sign in with email and password (Firebase Authentication, project `mwakete-pos`). While signed in, pending sales, payments and trade customers sync to Cloud Firestore (Standard edition, `australia-southeast1`). Signed out, the app uses the optional Google Apps Script backend or stays local-only.
- **Data layout:** `businesses/{ownerUid}` with `sales`, `payments` and `customers` subcollections. The sale or payment ID is the document ID, so sync is idempotent. See `firestore.rules` (owner-only, append-only ledger, default deny).
- **Balances:** read back from Firestore (account invoices minus payments, integer cents) for the customers in each sync.
- **SDK:** Firebase v11.10.0 loads from Google's CDN on demand, so the app still starts offline.
- **Deploy:** `npx -y firebase-tools@latest deploy --only auth,firestore --project mwakete-pos`
- **IDs:** Web app `1:648701661858:web:e96059c73228e578d43dfb` (used by this PWA). Android app `1:648701661858:android:a415bbcc6cb9df9cd43dfb` is registered in the same project but not used by this PWA.
- **Email verification:** after sign-up Firebase emails a link. Until it is opened (then press **I have verified**), nothing syncs and sales stay safely on the device. The cloud rules refuse unverified accounts too.
- **Roles:** the **owner** is the account whose ID is the business ID (shown as "Your business code"). A **cashier** creates their own account, verifies their email and sends the owner their **staff code**. The owner adds them under *Staff*; the cashier then enters the business code to join. Cashiers can sell and see the product list; they cannot change products, customers or staff, and see only their own sales. The owner can remove access at any time (records are kept). Every sale and payment is stamped with the uid of who recorded it.
- **What a role may do on a till:** one table, `js/staff-rights.js`, the same as in `firestore.rules`. Controls a role may not use are hidden and refused; shop settings are for the owner and managers; an auditor's till changes nothing. Without internet a staff till keeps the role it had last time. Tests: `tests/e2e/staff.e2e.js`.
- **Product sync:** catalogue changes by the owner, a manager or inventory staff (name, price, SKU, category, reorder level, price lists, pack sizes, tax-exempt flag) are pushed; every device pulls. Newest edit wins. **Stock is per device**: it is copied from the cloud only when a product is new on that device, so two tills never overwrite each other's counts. A product the owner deletes is removed from synced devices. Owner-created trade customers are copied to cashier devices (existing local customers are never overwritten).
- **Tests:** see "Full test inventory" above. The app only connects to the Firebase emulators on `http://localhost:<port>/?emulator=1`.
- **Not built yet:** App Check (needs a reCAPTCHA key from the Firebase console), multi-device stock sync, customer sync beyond owner-created trade customers, removing a business or account from the app. See `SECURITY.md`.

## Firebase Phase A: central multi-tenant stores (experimental, default OFF)

A second cloud backend (`js/integrations/firestore.js`, `FirestoreBackend`) implements the
central, multi-tenant model from
[`simple-kiri-shop/docs/firebase-phase-a-onboarding.md`](https://github.com/dsc26support-beep/simple-kiri-shop/blob/main/docs/firebase-phase-a-onboarding.md):
one Firestore project, each vendor a `stores/{id}` document, onboarded by an **invite code** the
Mwakete admin issues. It stays entirely on the **free Spark plan** — no Cloud Functions, no Blaze.
It is **OFF by default and fully reversible**, and it does **not** touch the existing
`businesses/**` backend, the Apps Script hub push, or any existing account.

- **Model:** `stores/{id}` (`name, ownerUid, currency, createdAt, inviteCode`) with `members/{uid}`
  (`role: owner|manager|cashier`), `products/{id}` and an append-only `sales/{id}`. Invite codes
  live at `invites/{code}`. See the `stores/**` and `invites/**` blocks in `firestore.rules`.
- **Isolation is the whole boundary:** a verified user can read/write a store only as an active
  member of it; the Mwakete admin (`admin@mwakete.com` or an `admin` custom claim) can **read**
  every store (central ownership) but has **no blanket write**. Proven by 66 emulator rule tests.
- **Roles:** the owner and managers manage products and prices and read every sale; a cashier can only
  change stock, by selling, and reads only their own sales.
- **Onboarding:** `FirestoreBackend.claimInvite(code)` — an owner invite creates the store and the
  owner membership; a staff invite joins an existing store with the granted role.
- **Stock:** a sale is written in a Firestore **transaction** that also decrements each line's
  stock; a re-sent sale is confirmed without decrementing again (idempotent); stock clamps at 0.
  IndexedDB stays the offline queue — a record is marked synced only when Firestore confirms it.
  For a shop linked to mwakete.com this number must be a copy only: see "The stock rule" in
  `docs/MWAKETE_INTEGRATION.md`. Test that before switching the pilot on for such a shop.
- **Locked since v70:** the pilot cannot be switched on. It counts stock wrongly, can undo a price change and can split sales
  over two places. The findings, the test and the steps are in `docs/STORES_PILOT_TEST_PLAN.md`. Unlocking it is the owner's decision.
- **Deferred to Phase B (needs Blaze):** server-authoritative money/stock (Cloud Functions),
  moving the marketplace hub push off Apps Script, payment verification, and importing existing
  Apps Script vendors. Payments and the `businesses/**` "extra" ledgers are **not** synced by the
  Phase A stores backend; they stay pending until Phase B.
