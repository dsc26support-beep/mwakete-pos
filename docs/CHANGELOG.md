# Changelog

## 2026-12-04 (Help guide: barcodes, SKUs and categories)
- New Help guide **Barcodes, SKUs and categories** (Inventory): what a Barcode / SKU is, how to make your own code, adding a product by scanning, choosing one of the 16 Mwakete categories, the name-based suggestion, the one-time category move and its undo, bulk "Set category". The Add products guide links to it. No text was added to the product screens.
- Fixed the Scan barcodes guide: it said phone-camera scanning was not available; it now says the Scan button opens the camera if the browser supports it and that only a test camera has been tried. Service-worker cache v51.
- Tests: unit and browser suites re-run (see below in the final report).

## 2026-12-04 (product categories now match Mwakete's)
- **Preloaded categories:** the product forms, the bulk "Set category" and the CSV import now use Mwakete Marketplace's 16 seller categories (Food & Groceries, Fashion & Beauty, Electronics & Phones, Home & Living, Building & Hardware, Vehicles & Transport, Fishing & Marine, Agriculture & Local Products, Handicrafts & Souvenirs, Property & Accommodation, Services, Education & Jobs, Events & Travel, Everything Solar, Hire, Rental), copied from Mwakete's `CATEGORIES` and `docs/categories.md`. Fixed list, no free text. Top level only: Mwakete's subcategories are not copied. The product still stores the category name, so the till, reports and sync work as before; the Mwakete id is found from the name for a later link.
- **Suggestion:** typing a product name pre-selects a category by keyword matching on the device (for example "Rice 5kg" gives Food & Groceries). It never overwrites a category the shop chose and gives nothing when two categories tie. Nothing is sent anywhere.
- **One-time move (as you chose):** on the first start after the update, products whose typed category matches a Mwakete category (exact name, a well-known alias, or a clear keyword match with the product name) are moved to it. Typed categories that match nothing clearly stay exactly as typed and show as "(not on Mwakete list)" in the edit form. The old text is kept on the device only, with an **Undo category move** button in Products (it skips products whose category was changed since).
- The till category row still lists only categories that have products, now in Mwakete's order (typed ones after, A to Z). CSV import: a category that matches nothing is left blank and counted in the preview; a blank cell is never filled from the name. Service-worker cache v50.
- Tests: unit 480/480 (new `tests/categories.test.js`, csv expectations updated); browser `categories.e2e.js` 26 checks; all other browser suites in the package list and the accessibility scan pass; the emulator suite (`firebase-cloud`) was not run. The keyword list is my own, not Mwakete's category register, and nothing was tested against the live mwakete.com. The live site shows this only after hosting is deployed.

## 2026-12-04 (set-up form: aligned checkboxes, "Business type")
- The set-up form's payment checkboxes were pushed to the right of their words; each box now sits on the left of its label on one line (also fixes the same row style elsewhere). The word "Edition" is now "Business type" on the set-up form, the welcome sentence and the report filter ("All business types"). Service-worker cache v49.

## 2026-12-04 (phone home screen and scan screen)
- **Phones (screens up to 699 px wide) now open on a home screen of big buttons** under the unchanged header: Scan, Quick sale, Held sales, Products, Sales history, Customers, Reports, Stock, Set up shop, Settings, Help. A button appears only when its screen is available for the edition and role (Scan needs the barcode feature and a browser that can scan). Quick sale opens the same till as before, with a Home button to go back. Tablets and desktops are unchanged. No new features: each button clicks an existing menu screen, Held sales, set-up or the camera.
- **Scan screen (phones):** the Scan button opens the camera as a full-width strip at the top, the cart list underneath (the camera stays on for the next scan), and a bottom bar with the total and **Next** (opens the existing payment sheet). Done closes the camera and returns to the home screen.
- On phones the welcome card is replaced by the "Set up shop" button. The out-of-stock product card no longer fades its text (it failed the contrast check); only the picture fades.
- New: `js/phone-home-ui.js`, browser suite `tests/e2e/phone-home.e2e.js` (42 checks); `till-layout` and the accessibility scan updated (home buttons and scan screen are scanned). Service-worker cache v48.
- Tests: unit 471/471; all browser suites in the package list pass; accessibility scan passes. Camera is faked; **not tried on a real phone camera**. The live site shows this only after hosting is deployed.

## 2026-12-04 (Mwakete link, version 1: tested against a fake only)
- **Added** the optional Mwakete Marketplace link, written from Mwakete's own backend (`docs/MWAKETE_INTEGRATION.md`): sign in with the Mwakete account (`customerPasswordLogin` then `ownerFromCustomer`, 2FA supported; the retired `loginOwner` is not used), Connection ID and Secret checked with a signed ping, sales and credit notes made after connecting sent as signed `posPush` events with the record id as event id, read-only matching of Mwakete products by exact SKU/barcode, read-only marketplace orders without customer details.
- A record is marked sent only when Mwakete answers `applied` / `duplicate` / `echo`; anything else stays visible with Mwakete's reason and a Retry button; busy/offline answers retry with backoff using the same event id.
- New files: `js/mwakete-core.js`, `js/mwakete-sync.js`, `js/integrations/mwakete-config.js` (Mwakete's public web-app address, no secret). Rewritten: `js/integrations/mwakete.js`, `mwakete-ui.js`. Database version 6 adds the separate `mwOutbox` store. Backups never carry the token, secret, catalogue or orders. Service-worker cache v47.
- **Tests:** unit 471 pass (23 adapter/core, 15 queue and backup); browser `tests/e2e/mwakete-link.e2e.js` 36 checks pass; all other browser suites in the package list and the accessibility scan pass. All Mwakete tests use a fake server written from the contract; **nothing was run against the live Mwakete**.
- **Known gaps:** the Connection secret is held on the device (documented in `SECURITY.md`); no signing relay; stock is not pulled from Mwakete into POS stock; live test not done.

## 2026-12-04 (Business setup page: descriptions removed)
- All explanatory paragraphs, hints and notices were removed from the Business setup page at your request: titles, fields, buttons and live status lines remain. The Mwakete panel shows only its title, "Status: Not connected" and the buttons. The on-screen Google-connection and Mwakete notices, the "never use your email password" line, the staff-role explanations and the backup/diagnostics explanations are no longer shown in the app; the safety advice is kept in `SECURITY.md` ("Warnings that used to be on the Business setup screen"). Service-worker cache v46.

## 2026-12-03 (compact till and launch preparation)
- **New till layout** (from the picture you sent): a slim top bar (☰ menu, business name, Held sales, Sync, connection), a category rail, photo-first product cards (picture, or a coloured tile with the first letter) with price and stock on one line, and a short cart (items, total, Save, Pay). Each pane scrolls on its own, so the sale screen no longer scrolls as a page at 1280×720, 800×1280 or 390×844. Payment method, cash received, split payment and reference moved into a **payment sheet** opened by Pay. On phones the cart is a bottom sheet opened from a bar ("2 items · 45.00 · View cart"). All element ids are unchanged; the money logic is untouched.
- The 13 screens open from the ☰ menu (a dialog with focus handling); the welcome banner and the footer on phones are gone.
- Keyboard focus now follows the topmost open dialog (manager approval can open over the payment sheet).
- Tests: shared helpers for the menu and payment sheet; every browser suite updated; new `till-layout` suite (57 checks); the accessibility scan now also covers the open menu and the payment sheet. Unit `till` tests.
- Backup reminder after a week (was a month). App version 2026.12.03.
- Docs: `docs/LAUNCH_CHECKLIST.md` (go/no-go, deploy order, capacity, pilot script, recovery), `docs/PRIVACY_AND_TERMS_DRAFT.md` (draft for review), `docs/MWAKETE_API_SPEC.md` (the contract a Mwakete link needs; a proposal, not Mwakete's API). The Mwakete connection is **not** built: mwakete.com could not be read and no API documentation was supplied.

## 2026-11-30 (remaining-list work)
- Activity log copy in the cloud: each device's tamper-evident log is now copied, oldest first, to `businesses/{id}/audit` (create-only, stamped with the writer's uid; readable by the owner, managers, administrators and auditors; auditors write nothing). The app remembers the last confirmed entry and sends the rest in batches of 50. If the cloud rules do not have the collection yet, selling and syncing carry on and Settings says "Cloud copy: not enabled yet". **Deploy `firestore.rules` to turn it on.** Tests: 5 rules tests (61 in all), unit audit-sync, cloud flow against both the new and the previous rules.
- Google Apps Script backend: the owner must confirm each web-app address once (a notice says the script cannot check who is calling it) before anything is sent to it. An address saved earlier, or never confirmed, now **pauses** that sync with a clear message; sales stay safe on the device and the cloud-account path is unaffected. **Existing users of the Apps Script backend must save their address once in Settings to confirm it.** Tests: unit google-backend, e2e backend-confirm.
- Docs: `docs/SECURITY_REVIEW.md` now records why the CSP is not narrowed and the vendored scanner is not precached, and states the administrator rule (56 rules tests).
- Fixed: after a reload, a staff account kept its business but fell back to the Cashier role, so a manager or administrator lost their screens and their product and customer edits stopped syncing. The role is now remembered with the business (works offline) and re-checked against the cloud; if the owner removed the account's access, the device stops using that business and says so. Tests: cloud flow (administrator reload, removed access). Also checked and unchanged: a second account on the same device receives none of the first account's data.
- Backup restore: restored sales, payments and other synced records are always set to pending (old "synced"/"rejected" state and error dropped), so nothing looks confirmed that this account's cloud has not confirmed. Tests: unit backup-pending, e2e backup.
- Screen-lock and approval PINs now use PBKDF2-SHA-256 with an iteration count measured on the device. Old PINs still unlock and are upgraded only after the new record is saved, read back and verified; if saving fails the old record stays. Tests: unit pin-hash, e2e pin-upgrade.

- Approval PIN and limits: once an approval PIN exists, changing or removing the PIN or the limits needs the current approval PIN (signed-in owners, managers and administrators are exempt). Shares the wrong-PIN lock-out. Test: e2e approval-guard (fails if the guard is switched off).
- Lock screen: "Forgot the PIN?" removes the PIN after the signed-in account password is re-entered (tested against the auth emulator); without an account there is no bypass.

- Device code (in invoice, credit note, receipt, purchase-order and quote numbers): a new device now gets 6 characters from the browser's secure random generator instead of 4 from `Math.random` (32^6 is about a billion, so two devices are very unlikely to share a code). Codes already in use are kept, so old numbers stay valid; the server accepts 3 to 8 characters. Tests: unit device-code (all four numberings, old code kept, no `Math.random`).

## 2026-11-29 (verification pass)
- Re-ran everything: 386/386 unit, 26 browser suites, 50/50 rules (emulator), cloud flow (emulator), accessibility scan.
- New `tests/capability.test.js`: a Verified capability must cite a test that exists. 55 rows had empty or vague evidence; each now cites a checked test file, and 3 (POS-003 cart remove, POS-010 clear cart, POS-150 sign-out) were first downgraded to Partial, then re-verified by new tests (`e2e/cart`, a sign-out step in `e2e/firebase-cloud`).
- `docs/ACCEPTANCE.md`: honest production-acceptance table (section 20). Not production-ready.
- POS-069: a trade customer can have their own price per product (text field "SKU = price" on the customer form); it beats the price list at the till. Kept on the device with the customer; not synced.
- POS-156: new `administrator` role (manager-level work plus managing staff of the other roles). Cannot appoint or change administrators, itself, or the business record. **Deploy `firestore.rules` to use it.** 6 new rules tests, a cloud-flow step and a unit check.
- Cloud-flow test can serve the Firebase SDK locally (`FIREBASE_SDK_DIR`) when the CDN is blocked.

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
