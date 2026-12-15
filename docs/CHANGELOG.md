# Changelog

## 2026-12-15
- Store logo and name: in Business setup the owner can add a logo (PNG, JPG or WebP; shrunk to 256 px and kept on the device). It replaces the "M" in the header, shows above receipts and invoices on screen, and shows on the sign-in panel. With no logo the store's initials show in a circle; with no name the usual "M" stays. The header shows the store name with "Mwakete POS" beneath. A copy of the name and logo is kept in the browser so the first screen can show it before the database opens. SVG files are refused. Backups include the logo and refuse an unsafe one on restore. Nothing is sent to any server (automatic sync with mwakete.com is a separate, later step).

## 2026-12-14
- Install pop-up: when the POS is opened in a browser and is not installed, a pop-up in the middle of the screen asks "Install Mwakete POS?" with Install and Not now. Install starts the browser's own install prompt. Not now closes it for that visit and it asks again next visit. iPhone/iPad and Android browsers that have no one-tap install see the steps (Share, then Add to Home Screen) with a Got it button instead. Never shown inside the installed app, and not shown on desktop browsers that cannot install apps. Cache v37.
- Help & guides: two new official guides under Security, "Privacy: what the POS keeps" and "Using Mwakete POS: the rules" (plain language, matching mwakete.com/privacy.html and terms.html, section Mwakete POS). Operator MainKT Enterprise; sales and customer records kept indefinitely; wording flagged for legal review. No behaviour change. Service worker cache v36.

## 2026-12-03
- Camera scanning now works on every phone with a camera (bundled MIT reader in `vendor/`, torch button); receipts can be shared as a picture or PDF through the phone's share sheet (WhatsApp, email) and sent from the receipt pop-up.
- Stock take, stock history, cash rounding, per-customer purchase history, cancel/correct a sale, stock report CSV, second barcode, sync history, conflict notes, quantity-break prices.
- Held sales resume at the current shelf price and say what changed.
- Security: changing or removing approval limits/PIN needs the current approval PIN; refunds are re-checked after approval and cannot be double-submitted; backup restore keeps newer products/customers; removed staff lose their saved business on the next start; markup escaping, backup file checks, product id / updatedAt guards in the rules; mail subjects cannot carry line breaks; `*.md` / `*.log` no longer published; vendored files have recorded SHA-256 hashes.
- App Check: public reCAPTCHA v3 site key set, skipped automatically when Google's script cannot be reached; not enforced (owner registers the secret in the Firebase console).
- Mwakete adapter: draft `create()` with fake-server tests; still never called by the app.
- Tests: unit 385, 25 browser suites, accessibility scan, 50 rules tests, cloud emulator flow.

## 2026-11-25 (capability work)
- Checkout: cash change due, EFTPOS / internet banking / M-PAiSA recording (never "verified"), split payments, hold and resume sales, payment methods the shop accepts.
- Products: edit, archive, description, cost price (device only), unit, picture (device only), bulk edits, filters, stock value, price history, out-of-stock alerts, quantity cap, stock warning.
- Sales history: receipt numbers, search, filters, details, record checks, CSV export.
- Receipts: delivery queue through the user's own email / SMS / WhatsApp app with confirm / fail / retry.
- Customers: email, address, group.
- Reports: today, yesterday, week, month, custom range; filters; profit estimate with its assumptions; print and CSV.
- Staff roles: cashier, manager, inventory, auditor, enforced by Firestore rules.
- Security: screen-lock PIN, idle lock, lock-out, tamper-evident activity log, device name and device id on sales.
- Barcode: keyboard scanners anywhere on the till, camera scanning where supported, unknown barcode -> new product.
- App: PNG icons, install button, update banner, sync backlog count, first-run set-up card.
- Housekeeping: Auth smoke-test account and its data deleted; web API key limited to the two Hosting origins; optional App Check wiring; Mwakete adapter clearly "not connected".
- Fixed: a saved cart could be wiped on a slow start (draft restore race).

## Earlier
Firebase Auth + Firestore sync, roles, refunds, register, stock, purchase orders, quotes, delivery notes, statements, CSV, owner report, backup, diagnostics, accessibility. See `.handoff` notes and PR history.
