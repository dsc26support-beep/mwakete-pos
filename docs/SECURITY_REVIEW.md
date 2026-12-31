# Security review (2026-11-25)

It describes the app of that day. The link to mwakete.com came later (December 2026) and is not covered here: see `SECURITY.md`.

Done by the development team using the Firebase rules red-team checklist plus a code and configuration pass. **This is not an independent review.** An outside review is still a production blocker.

## Result in one line
No way was found for a person to read another business's data, give themselves a role, or change a stored sale, payment, refund, shift or stock movement. Remaining risks are known design limits, listed below.

## Rules checklist (firestore.rules, 50 emulator tests)
| Check | Finding |
|---|---|
| Update bypass | Ledger kinds (sales, payments, refunds, registers, stock moves) accept only an identical re-send by the same writer. Products, customers, quotes, orders and staff are re-validated on every update. No create-then-corrupt path found. |
| Authority source | A role comes only from `staff/{uid}.role`, writable only by the owner. A staff member cannot create, edit or reactivate their own staff record. Deactivation removes every right immediately (tested). |
| Business logic | Each role can do its job (tested per role); the auditor can read but not write; inventory staff cannot sell. |
| Storage abuse | Strings and lists have size limits (items 200, payments 4, price history 20, quantity discounts 5, etc.). |
| Type safety | Money, ids, times and flags are type-checked. |
| Identity vs field checks | Every write also checks the writer's role; field checks never stand alone. |

## Findings
| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | Moderate | **A sale's total is not checked against its lines** (rules cannot loop; Cloud Functions would be needed, which are paid). A dishonest cashier's device could store a wrong price. | Accepted, documented, mitigated by append-only records, the staff stamp, the record checks screen and the owner's report. |
| 2 | Moderate | **Records can be back-dated** (only an upper time limit exists, because devices may be offline for weeks). | Accepted; the staff stamp and append-only rule keep it traceable. |
| 3 | Minor | The contents of some lists (price history entries, quantity discount entries, sale items) are not checked item by item; they are size-capped and limited by the 1 MB document size, and only affect the writer's own business. | Open, low risk. |
| 4 | Minor | No Content-Security-Policy, frame, or Permissions-Policy headers. | **Fixed:** added to `firebase.json` (script, style, font, connect and frame sources limited to this site, Firebase and Google Fonts; `frame-ancestors 'none'`; camera only for this site). Tested on the hosting emulator and on the live site: no violations, sign-in works. |
| 5 | Minor | Web API key had no referrer restriction. | **Fixed:** limited to the two Hosting origins; foreign origins now get HTTP 403. Rollback in TROUBLESHOOTING.md. |
| 6 | Minor | A throwaway test account and its data existed. | **Fixed:** deleted and verified. |
| 7 | Minor | App Check is off. | Site key (public) is set and the app skips App Check when the reCAPTCHA script is unreachable; **not enforced**. The owner registers the secret key in the Firebase console and turns on enforcement after a clean test on real phones. |
| 8 | Info | A manager can change prices and customers; this is by design. All product edits are written to the device's activity log; price changes are kept as price history. | By design. |
| 9 | Info | The screen-lock PIN, approval PIN and activity log live in the browser. Someone with control of the device (developer tools, clearing site data) can bypass or erase them. | Documented; they stop casual misuse and make log edits detectable. |
| 10 | Info | Local data (customers, sales, pictures, cost prices) is not encrypted at rest. | Documented blocker; use a device lock. |

## Second pass (2026-12-03, run by me with two reviewer agents; NOT independent)
Fixed: unescaped ids/stock in till markup; backup files could carry odd settings, ids, statuses or control characters (checked now); rules reject unsafe product ids, rolled-back or far-future `updatedAt`, and bad `rounding`/`deviceId`/`barcode` values; only the owner can send product deletions; cloud product ids that are not safe are ignored; mail subjects cannot carry line breaks; a second tap on Charge cannot make a second sale; a second tap on Refund cannot make a second refund, and a refund is re-checked after the approval prompt; changing or removing approval limits/PIN needs the current approval PIN; a held sale resumes at the current shelf price; restoring an old backup keeps newer products/customers; removed staff lose their saved business on the next start and a changed role is picked up; `*.md` and `*.log` files are not published; vendored reader files have recorded SHA-256 hashes and a test.
Accepted / not changed (with reasons):
- The device code (used in invoice, credit-note and stock numbers) is a label, not a secret; collisions are unlikely for a small shop.
- PINs use a salted 10,000-round SHA-256 stored on the device; stronger hashing would need a migration of stored PINs and does not stop someone who controls the device.
- A restore sets records back to "pending". When the append-only rules refuse a re-send, the app reads the stored record: the same record counts as confirmed, a different one is refused. A cashier cannot read other people's records, so after a restore the owner should sync first.
- Rules do not check that a payment's customer exists, and customers carry no `updatedAt` (cashiers can create customers locally that cannot sync); changing this needs client changes and would refuse some offline records.
- CSP `script-src` still allows `www.gstatic.com` (Firebase and reCAPTCHA scripts) rather than only two paths; the narrower form could not be tested against reCAPTCHA from the build environment.
- The reader in `vendor/` is cached on first use, not at install, to avoid adding megabytes to every install on slow links.
- Real-device behaviour (camera, share sheet, App Check with reCAPTCHA reachable) is untested here and is on the pilot list.

## Code and configuration pass
- Cross-site scripting: every value drawn into a page from stored data goes through an HTML-escape helper (checked in all new screens); picture sources must be a short `data:image/(jpeg|png|webp)` URL; the CSP blocks inline and third-party scripts.
- Injection: CSV and activity-log exports neutralise leading `= + - @`; receipt links percent-encode every part (a test checks that a line break in a subject cannot add a mail header).
- Secrets: no key, token or password in the repository (searched). The Firebase web config is public by design. The App Check **secret** key is never used.
- Dependencies: the app has no runtime dependencies (the Firebase SDK is loaded from Google's CDN, version-pinned 11.10.0). Test tools are dev-only.
- Network: the Mwakete adapter makes no network calls (tested). Receipt delivery opens the user's own apps; nothing is sent by the app.
- Privacy: cost prices, margins and pictures never leave the device; the diagnostics summary contains no business content.

## Still to do before real money
1. Independent security review. 2. Tax-law review of invoice wording. 3. Pilot on real phones, scanners and a printer. 4. Screen-reader test. 5. Decide on App Check enforcement. 6. Consider Cloud Functions (paid) for server-side total checks if the risk of a dishonest cashier matters more than the cost.
