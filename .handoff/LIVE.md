# handoff: till-ux-fixes (LIVE)
project: mwakete-pos
type: code
generated: 2026-12-30 00:10 UTC
goal: Till fixes the owner requests from screenshots of the live site; each via PR, owner approves the merge.

## next-steps  <!-- resume here -->
1. PR 44 (draft, v59, Business setup drop-downs + one-tap EFTPOS/bank/M-PAiSA/Teremo + support section; all pushed and green, asked, awaiting answer): merge ONLY on owner's explicit yes (mark ready, squash, check live serves v59).
2. After it is live: owner presses Connect to Mwakete and sends the reason shown. Root cause unknown. Owner IS signed in (toast only fires after that check). Suspects: unverified email; marketplace refusing tokens of Firebase project mwakete-pos.
   Owner must also publish firestore.rules by hand (merge deploys Hosting only); until then Teremo sales wait on the device, not lost.
3. Verification link: owner skipped the question, symptom unknown; ask what the page says. Page itself loads.
4. Credit: owner to try Wholesale "On account" with made-up customers first. Loyalty/discounts: not built, plan first.

## state
- live: v53 to v58 (PRs 36, 37, 39, 41, 42, 43): split payment, safe Remove, Add form + suggested category, customer box, price lists, 35 guides, shop name in header, packs in Edit
- open: PR 44, branch claude/fervent-keller-xiys7z

## decisions
- Setup: store open, rest closed; one Mwakete section; Google box under Advanced (owner chose all three).
- Owner had pasted mwakete.com's own script URL as private backend: now refused, removed at start, hub-push switch off. Sales would have gone to the wrong place.
- Connect: render() overwrote the failure reason; window.FirebaseBackend always undefined, so silent reconnect never ran. Both fixed.
- Customer box: Walk-in default; hidden select#saleCustomer is the source of truth. Hold clears customer, resume restores.
- Same person = same name AND phone (families share phones).
- Price lists: percent fill then by hand; list price does not follow later base price changes.
- Packs keep their id when edited: held sales refer to it.
- Payments: one tap + quiet reminder; paymentVerified stays false in the record. Teremo = transfer checked at island post offices. Other retired, old sales keep it. Register: separate totals, drawer cash only.
- Support: own section under Business type (email, Messenger, phone; problem count 7 days). mailto did nothing without an email app -> js/support-mail.js asks app / Gmail / copy.
- Category SUGGEST only. Remove needs X + confirm. Split = two methods, second pays the rest.
- Header shows shop name only, no "Mwakete POS" subtitle.
- Working style: clarifying questions before builds, short plan, plain language.

## verified
- PR 44: unit 574/574; 33 offline browser suites; axe scan 7/7 in a row; rules emulator 71/71
- unverified: real mwakete.com connection, real verification email, real email app/Gmail, firebase-cloud.e2e.js, any real phone/till

## gotchas
- Bash hook: <=10 separators, <=500 chars -> script files
- Bump cache in service-worker.js + tests/mwakete-push.frontend.test.js; new js needs index.html tag + FILES
- tests/guides-current.test.js ties guide wording to button labels
- Suites touching setup call tests/helpers/open-setup.js; #saleCustomer needs { force: true }
- a11y needs axe-core on NODE_PATH (refund-row fault fixed in PR 44). Some suites fail under load: rerun alone
- Rules tests: firebase-tools@13.35.1 (Java 21); needs ~90 s
- Merge to main auto-deploys the live site

## open-questions
- mwakete.com Privacy Policy may need 2 corrections (PR 41)
- Tax exempt not in Edit: offered
- Kiribati category words: owner to confirm / add more
- Firebase Phase A pilot (PR 24, OFF): admin must deploy rules + owner invite
