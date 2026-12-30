# handoff: till-ux-fixes (LIVE)
project: mwakete-pos
type: code
generated: 2026-12-30 06:50 UTC
goal: Till fixes the owner requests from screenshots of the live site; each via PR, owner approves the merge.

## next-steps  <!-- resume here -->
1. PR 48 (draft, v62, tested): TAX section title, helper sentence, number label. Asked owner: merge as is, or first start new shops at 0%? Why: a never-set rate is 12.5% (WholesaleCore.DEFAULT_TAX_RATE), but the owner's sentence says "leave it at 0%"; VAT-inclusive shops would overcharge. Merge ONLY on owner's yes. PR 47 live (v61). Connect to Mwakete paused until 2 Jan 2027 (reminder set); red text was missing from owner's message. Auto-publish needs Connect to work.
2. Order for owner: verify email FIRST (sync card said it is unverified; Mwakete refuses that too), retry Connect, change key only if red text says "Sign-in failed - please try again". Key theory (from marketplace repo simple-kiri-shop, FirebaseAuth.gs): its server calls accounts:lookup with FIREBASE_API_KEY = POS web key, which is referrer-locked. Probed: 403 without referer, normal answer with it. OWNER must make a 2nd key (Identity Toolkit only, no website restriction) and set that Script Property. Not confirmed which key is set there.
   firestore.rules: owner said published + Teremo syncing, then pasted the OLD text (no 'teremo' in validPayLine, else identical) asking if it is new. Unknown: their Step 3 backup, or what is live. Asked them to search 'teremo' on the Firebase page; fix = that one line, Publish. Merge deploys Hosting only.
3. Verification link: owner skipped the question, symptom unknown; ask what the page says. Page itself loads.
4. Credit: owner to try Wholesale "On account" with made-up customers first. Loyalty/discounts: not built, plan first.

## state
- live: v53 to v61 (PRs 36, 37, 39, 41, 42, 43, 44, 45, 47): split payment, safe Remove, Add form + suggested category, customer box, price lists, 35 guides, shop name in header, packs in Edit, setup drop-downs, support section, one-tap EFTPOS/bank/M-PAiSA/Teremo, Connect linking by code, Send Email, App Install tab, AUD only, page links, staff code messages, Activity log section, VAT, auto products, loading dots
- open: PR 48; branch claude/fervent-keller-xiys7z

## decisions
- Setup: store open, rest closed; one Mwakete section; Google box under Advanced (owner chose all three).
- Owner had pasted mwakete.com's own script URL as private backend: now refused, removed at start, hub-push switch off. Sales would have gone to the wrong place.
- Connect: same email as an existing account needs emailed code + providerLinkToken (verifyCustomerLogin); signing in on mwakete.com alone never links. Store admins get a 2nd code (2FA).
- Sync card: button follows account state; tap calls refresh() first (may be verified on phone), 60 s between emails because only the newest link works.
- Customer box: Walk-in default; hidden select#saleCustomer is the source of truth. Hold clears customer, resume restores.
- VAT not tax everywhere, except the setup section title TAX and "Your Tax registration number..." (owner); heading TAX INVOICE kept (owner), may be the legal name. Code names (taxRate...) and Sheet headers unchanged. Currency: AUD only (owner). No conversion; old records keep their code. Same person = same name AND phone (families share phones).
- Packs keep their id when edited: held sales refer to it.
- Auto products (owner): mwakete.com's details win; auto-publish only products added on a connected till from now on (mwaketeNew), never the old catalogue; cloud read first so two tills do not double; removed ones remembered (mwaketeRemoved). Dots: js/busy.js times handlers that RETURN a promise, so return it.
- Payments: one tap + quiet reminder; paymentVerified stays false in the record. Teremo = transfer checked at island post offices. Other retired, old sales keep it. Register: separate totals, drawer cash only.
- Support: own section under Business type (email, Messenger, phone; problem count 7 days). mailto did nothing without an email app -> js/support-mail.js asks app / Gmail / copy.
- js/page-links.js: page names in helper texts/guides become links by rule, so texts stay plain; ambiguous words (Stock, Products) need a lead word like in/open; toasts, buttons, labels, dialogs not linked on purpose; new wording: run its test. Hidden page -> Business type + message (owner). Category SUGGEST only. Remove needs X + confirm. Split = two methods, second pays the rest.
- App Install tab (<=1024px) = mwakete.com's register-sw.js one, white inside, x hides for the visit; replaces pop-up there; z-index 29 keeps it under cart/menus/dialogs. Header shows shop name only, no "Mwakete POS" subtitle.
- Working style: clarifying questions before builds, short plan, plain language.

## verified
- PR 48: unit 589/589; 35 browser suites; axe scan. Rules emulator 71/71 (PR 44)
- unverified: real mwakete.com connection, real verification email, real email app/Gmail, firebase-cloud.e2e.js, any real phone/till

## gotchas
- Bash hook: <=10 separators, <=500 chars -> script files
- Bump cache in service-worker.js + tests/mwakete-push.frontend.test.js; new js needs index.html tag + FILES
- tests/guides-current.test.js ties guide wording to button labels
- Suites touching setup call tests/helpers/open-setup.js; #saleCustomer needs { force: true }
- a11y needs axe-core on NODE_PATH (refund-row fault fixed in PR 44). Some suites fail under load: rerun alone. brandsync raced with the app's own check (skipped while busy): test waits now, app was right. csv: same kind of early read, fixed in PR 48
- Rules tests: firebase-tools@13.35.1 (Java 21); needs ~90 s
- Merge to main auto-deploys the live site. 20261230-0109 auto-snapshot is outdated: all of it is committed

## open-questions
- mwakete.com Privacy Policy may need 2 corrections (PR 41)
- Tax exempt not in Edit: offered
- Kiribati category words: owner to confirm / add more
- Firebase Phase A pilot (PR 24, OFF): admin must deploy rules + owner invite
