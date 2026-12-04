# Limited first launch: go / no-go checklist

**Scope.** A small, supervised launch with a few real shops on the **cloud-account path** (Firebase sign-in and sync). This is a *launch candidate*, **not** a declaration of full production readiness; see `docs/ACCEPTANCE.md` for what is and is not demonstrated. The Google Apps Script ledger is **not** used. The Mwakete marketplace link exists (version 1) but has only been tested against a fake Mwakete, so it is **not** part of this launch until the live test in `docs/MWAKETE_INTEGRATION.md` passes; shops must not connect it yet.

## 1. Gates: every line must be "yes" before shops are invited
| Gate | Who | Yes? |
|---|---|---|
| `npm test`, every browser suite, the cloud-flow suite (new and previous rules), the rules tests and the accessibility scan pass on the commit being deployed | build | |
| The commit being deployed is written here: `________` | build | |
| `firestore.rules` of that commit deployed **before** hosting (the administrator role and the activity-log copy need it) | owner | |
| Tried on the **preview channel** first, with a **test business** only (a preview site shares the live database) | owner | |
| Email verification is on (Authentication → Templates) and a test verification email arrives in an inbox that is not yours | owner | |
| Authorised domains contain `mwakete-pos.web.app` and `mwakete-pos.firebaseapp.com` only | owner | |
| A budget alert is set in Google Cloud (Billing → Budgets), even on the free plan | owner | |
| The support contacts shown in the app are monitored for the launch day (email, phone, Messenger) | owner | |
| The privacy notice and terms drafts (`docs/PRIVACY_AND_TERMS_DRAFT.md`) were read and approved by the owner (and a lawyer, if available) | owner | |
| At least **one** real Android phone and **one** printer or share-to-PDF flow tried end to end (section 4) | owner | |
| A person who can reach the Firebase console is available on launch day | owner | |

If any gate is "no", do not launch. Postponing is cheaper than a failed day.

## 2. Deploy order (the only supported order)
1. `git pull` the candidate commit; confirm the tests (see `docs/TESTING.md`).
2. Preview: `npx -y firebase-tools@latest hosting:channel:deploy launch-check --expires 3d --project mwakete-pos` → open the printed URL on a phone. Use a **test business** (it shares the live database).
3. Rules: `npx -y firebase-tools@latest deploy --only firestore:rules --project mwakete-pos`
4. Hosting: `npx -y firebase-tools@latest deploy --only hosting --project mwakete-pos`
5. Open https://mwakete-pos.web.app, hard-reload once (the new version replaces the old after the first reload), sign in with a test account, make a test sale, sync, and check Settings → Activity log says "Cloud copy: up to date".

**Rollback.** Hosting: Firebase console → Hosting → Release history → roll back to the previous release. Rules: `git show <previous commit>:firestore.rules > firestore.rules` and deploy the rules again. The app keeps selling offline during any of this; nothing is lost on the devices.

## 3. Free-plan capacity (estimates from the code: check Firebase's current limits)
The free (Spark) plan allows roughly 50,000 document reads and 20,000 writes per day for the whole project. In this app:
- A **sale** writes about 4 documents (the sale, its stock movements, and 1–3 activity-log entries).
- **Every sync re-reads the whole product list and the trade-customer list** (so the till stays current). Reads per device per day ≈ *products × syncs*. Example: 200 products × 30 syncs = 6,000 reads per device per day.
- So the **reads** are the first limit: about 8 devices at that rate, or fewer with larger catalogues.
**Trigger to move to the pay-as-you-go plan:** more than 5 shops, or any shop with over 500 products. Until then, ask shops to leave automatic sync as it is (it backs off when idle) and avoid pressing Sync repeatedly. Watch Firestore → Usage each evening during the first week.

## 4. Supervised pilot: do this with the first shop, on their own phone
| # | Test | Expected |
|---|---|---|
| 1 | Open the site, install to the home screen | an app icon appears; it opens full screen |
| 2 | Create an account, verify the email, set the business name and edition | the till opens with the shop's name |
| 3 | Add 5 products (one with a photo and a category) | they show as cards under the right category |
| 4 | Turn on aeroplane mode; make 3 cash sales | each sale saves; "waiting to sync" counts 3 |
| 5 | Turn the connection on; press Sync | the count goes to 0; the sales appear under Sales history as synced |
| 6 | Make an M-PAiSA sale with a reference | receipt says "recorded, NOT verified" |
| 7 | Make a sale and share the receipt (WhatsApp / PDF); print if a printer exists | the receipt reads correctly at 58 mm |
| 8 | Scan a barcode with the phone camera | the product is added (or the new-product prompt appears) |
| 9 | Make a refund and hold/resume a sale | both work; the activity log shows them |
| 10 | Settings → Backup → download the file | a file is saved on the phone |
| 11 | Add a staff member (second phone), make a sale there | the sale appears in the owner's history |
| 12 | Set a lock PIN; lock; unlock; use "Forgot the PIN?" with the account password | works as described |
Write down every surprise. Do not add more shops until all 12 pass on at least one phone model.

## 5. What to tell shops (plain words)
- "Your sales are saved on your phone first and copied to your cloud account when there is internet."
- "Card, bank transfer and M-PAiSA are **recorded only**. The app does not check that the money arrived."
- "Download a backup file once a week and keep it somewhere safe."
- "If you forget your PIN, use 'Forgot the PIN?' while signed in."
- "Report any problem with the Report a problem button; it saves a note you can send us."

## 6. If a shop loses or breaks its phone
1. Sign in with the same account on the new phone (verify the email if asked). **Products and trade customers come back automatically** on the first sync.
2. Past sales and credit notes are **in the cloud** and show in the owner's whole-business report (Reports → cloud report). They are **not** copied back into the new phone's sales history in this release.
3. If a backup file exists, Settings → Backup → Restore adds those records to the new phone.
4. Staff sign in on their own phones and enter the business code again; the owner does not need to add them again (their staff records are in the cloud).
Tell shops this before launch so nobody expects the full sales list to reappear on the new phone.

## 7. Known limits at launch (be honest about them)
No independent security review; no external monitoring or alerts; App Check not enforced; no server-side price checks; local data is not encrypted on the phone (use the phone's own lock); one device's stock is not merged with another's; tax wording and rounding not reviewed by an accountant (`docs/TAX_REVIEW.md`); no direct thermal-printer driver; the Mwakete marketplace link has never run against the live Mwakete.
