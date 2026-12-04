# Production acceptance (reference section 20)

**The POS is NOT declared production-ready.** The reference says it must not be until every criterion below is *demonstrated and documented*. This table states what has actually been shown, by whom, and what is missing. Status: **Demonstrated** (a test that was run, or a documented check), **Partial** (some evidence, gap named), **Not demonstrated**.

Test run behind this table (2026-12-03, Linux sandbox, headless Chromium): 443 of 443 unit tests, 31 of 31 browser suites (including the new `till-layout` suite), the Firebase cloud suite (Auth + Firestore emulators, SDK served from a local npm copy because the sandbox blocks the Google CDN; run against both the current rules and the previous rules), 61 of 61 Firestore-rules tests in the emulator, and the automated accessibility scan (all screens, plus the open menu and the payment sheet, pass). The limited first launch is described in `docs/LAUNCH_CHECKLIST.md`; the Mwakete marketplace link (version 1, 2026-12-04) passes 471 of 471 unit tests and its own 36-check browser suite, but only against a **fake** Mwakete: it has never run against the live service (`docs/MWAKETE_INTEGRATION.md`). No real phone, tablet, printer, payment provider or production Firebase project was used. Details of the Partial rows are in `docs/CAPABILITY_REGISTER.md`.

| Requirement | Status | Evidence | What is still missing |
|---|---|---|---|
| Independent access (no Mwakete needed) | Demonstrated | firebase-cloud e2e registers and sells with no Mwakete code path; the Mwakete link is optional and sends nothing until a seller signs in | — |
| Free access | Partial | no paywall or payment code in the app; designed for the Firebase free tier | free-tier quota limits under real load not measured; Cloud Functions (paid plan) not used |
| Authentication | Partial | firebase-cloud e2e (register, verified e-mail, sign in, sign out), screen-lock PIN (e2e security) | App Check is set up but **not enforced**; not tried on a real phone |
| Business isolation | Demonstrated (emulator) | 50 Firestore rules tests (owner/cashier/other business, field validation) | not re-tested against the production project |
| Checkout | Demonstrated | e2e checkout, cart, txn; unit checkout | — |
| Barcode scanning | Partial | keyboard scanner e2e (scan); bundled camera reader e2e (scan-bundled) with a synthetic image | real camera on real phones not tested |
| Inventory | Partial | e2e stock, stocktake; every stock change leaves a movement record; movements sync in firebase-cloud e2e | stock is counted **per device**; no central reconciliation |
| Pricing (retail and wholesale) | Demonstrated | e2e trade, wholesale, tiers; unit trade, retail | customer special prices stay on the device and are not synced (POS-069) |
| Payments (four methods) | Demonstrated (recording only) | unit and e2e checkout record Cash, EFTPOS/card, Internet banking, M-PAiSA with references; labelled "recorded, not verified" | no payment is **verified** with a provider (none is integrated) |
| Offline operation | Demonstrated | e2e resilience, pwa | not tested over a real poor connection |
| Synchronization | Demonstrated (emulator) | unit syncbackoff, sync-extra; firebase-cloud e2e (no duplicates, rejected kept) | not load-tested; not run against production |
| Data integrity | Partial | transactions carry business/device/user; stock movements and credit notes sync; hash-chained local activity log | no cloud audit trail; cloud rules cannot verify prices (needs Cloud Functions) |
| Receipts | Partial | unit receiptshare; e2e share, checkout; 58 mm layout, copy, print, file | no thermal-printer pilot |
| Messaging | Partial | share through the user's own SMS/e-mail/WhatsApp app with a tracked queue (Queued/Opened/Failed/Cancelled) | no provider sending; "Delivered" is never claimed |
| Returns | Demonstrated | unit and e2e refunds (cumulative limit, reasons, restock) | — |
| Refunds | Demonstrated | unit and e2e refunds (method, credit-note numbers, approval above a limit) | — |
| Reports | Demonstrated | e2e analytics; unit reports, cloudreport | profit is an **estimate** (assumptions printed) |
| Staff permissions | Demonstrated (emulator) | 56 rules tests incl. the administrator role; unit firebase-roles; firebase-cloud e2e (deactivated cashier refused, administrator manages staff) | the updated rules must be deployed to the production project; roles are not re-tested there |
| Multi-device | Partial | firebase-cloud e2e: owner and cashier contexts sync to one business | no real devices; stock per device; no cloud device list or remote wipe |
| Installability | Partial | e2e pwa (manifest, service worker, icons, offline shell) | no install on a real Android or desktop |
| Security | Partial | rules tests, e2e security, axe accessibility run, secrets kept out of Git | no independent penetration test; local data not encrypted at rest |
| Backup | Partial | e2e backup (export and validated restore) | no off-device backup drill; no cloud restore |
| Monitoring | Not demonstrated | local diagnostics and sync history only | no error-reporting or uptime service |
| Documentation | Demonstrated | README, SECURITY, ARCHITECTURE, CAPABILITY_REGISTER, OFFLINE_SYNC, DATA_MODEL, API_DOCUMENTATION, DEPLOYMENT, FIREBASE_SETUP, TESTING, TROUBLESHOOTING, CHANGELOG | needs a re-read by a non-developer |
| Testing | Demonstrated | this table; `tests/capability.test.js` fails if a Verified capability cites a test that does not exist | — |
| Deployment | Not demonstrated | another session's notes say hosting and rules were deployed; **not verified here** | a verified production deployment, with an App Check enforcement plan |

## What blocks production
1. Real-phone pilot: camera, install, printer, poor network.
2. A server that can check prices and write the audit trail (Cloud Functions, paid plan) — or a decision to accept the limit.
3. Monitoring and an off-device backup drill.
4. Enforced App Check after a clean observation period.
5. Live test of the Mwakete link (needs `POS_HUB` on, a test seller and connection, network to `script.google.com`); until then it is unproven against the real service.
6. Tax review of invoice wording and rounding (`docs/TAX_REVIEW.md`).
