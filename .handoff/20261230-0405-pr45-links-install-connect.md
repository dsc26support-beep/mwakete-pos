# handoff: pr45-links-install-connect
project: mwakete-pos
type: code
generated: 2026-12-30 04:05 UTC
goal: Fixes the shop owner asks for from the live till; each through a PR the owner approves in words before merge.

## next-steps  <!-- resume here -->
1. PR 45 (https://github.com/dsc26support-beep/mwakete-pos/pull/45, draft, v60, green): merge ONLY when the owner types it. Then: mark ready, squash at the checked SHA, wait until live service-worker.js says v60, restart the branch from main, refresh LIVE.md.
2. Owner, after the merge, in this order: verify the cloud email (Send Email button) -> tap Connect to Mwakete -> only if red text says "Sign-in failed - please try again", change the Google key (steps in docs/TROUBLESHOOTING.md).
3. Owner: publish firestore.rules by hand in the Firebase console. A merge deploys Hosting only. Until then Teremo sales wait on the device (not lost). Ask first whether they ever edited the rules in Firebase.
4. Ask what the verification page shows if the link still fails: symptom never described; the page itself loads.

## state
- live: v59, PRs 36, 37, 39, 41, 42, 43, 44
- done, not live: PR 45 = Connect linking by emailed code; reason in red under the button; Send Email on the sync card; App Install tab; AUD only; page names as links + Back to guide
- broken: Connect to Mwakete on live; cause not confirmed

## decisions
- Connect: mwakete.com never joins accounts by email alone. POS emails a code and returns it WITH providerLinkToken (verifyCustomerLogin). Old text "sign in on mwakete.com once" never made the link. Admin stores get a second code (2FA).
- Key theory: marketplace repo simple-kiri-shop, apps-script/FirebaseAuth.gs, calls accounts:lookup with Script Property FIREBASE_API_KEY. The POS web key answers 403 without a web address, normally with one. So the server needs its own key (Identity Toolkit only, no website restriction). Not seen which key is set.
- Send Email: checks refresh() first (may be verified on a phone); one email a minute because only the newest link works.
- App Install tab: copy of mwakete.com's, white inside, x hides it for the visit, phones and tablets only; pop-up stays on computers; z-index 29 keeps it under cart, menus, dialogs.
- AUD only: no price conversion; old records keep their code.
- Links (js/page-links.js): rules, not markup, so texts stay plain; "Stock"/"Products" need a lead word; hidden page -> Business type with a message; mwakete.com in a new tab; not in toasts, buttons, labels, dialogs, guide cards.
- Digital payments: one tap + quiet reminder; record keeps paymentVerified false. "Other" retired, old sales keep it. Register totals apart from the drawer.
- Older decisions: see .handoff/LIVE.md.

## verified
- PR 45: unit 582/582, 34 offline browser suites, accessibility scan. Rules emulator 71/71 (PR 44).
- unverified: real mwakete.com connection, real emails, installing on a real phone, firebase-cloud.e2e.js, any real till or printer

## gotchas
- Bash hook blocks >10 separators or >500 chars: use script files. The scratchpad scripts (par2.sh full run, merge44.sh merge template) die with the session: rebuild from this note.
- Full run = npm test + every tests/e2e/*.e2e.js except firebase-cloud (4 at a time) + tests/a11y alone (axe-core on NODE_PATH). Some suites fail under load: rerun alone before blaming the change.
- Each release: bump the cache in service-worker.js AND tests/mwakete-push.frontend.test.js. New js: index.html tag + FILES.
- `const X` in a classic script is not window.X: use typeof.
- Don't test sign-in on the PR preview address: the Google key is locked to the live address.

## open-questions
- Offered, no answer: Tax exempt in Edit product; more Kiribati category words; two possible corrections to mwakete.com's Privacy Policy (see PR 41)
- Credit and loyalty: plan first; owner to try Wholesale "On account" with made-up customers

## user-preferences
- Short plan, plain language, clarifying questions before building. Say plainly what was not tested.
