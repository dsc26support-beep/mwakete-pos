# handoff: mwakete-integration (LIVE)
project: mwakete-pos (+ simple-kiri-shop = marketplace)
type: code
generated: 2026-12-30 ~21:00 UTC
goal: POS + mwakete.com as one dependable system. Owner approves every merge in words; drafts only.

## next-steps  <!-- resume here -->
1. docs/STOCK_PLAN.md (draft PR): plan for P1. Owner to approve step 1 and answer decision A (which count wins when a till is linked). Build nothing before that.
2. Live tests are NOT needed (owner, 30 Dec): Claude's own run is enough. Do not ask for them. Pick & Pay is still off in both test stores: owner's choice.
3. P1 inventory authority = that plan (D1 marketplace owns stock, POS copy = cache; D2 keep the old count sync until all tills are on deltas). Then D3 per-store POS_HUB, item 4, item 5, D6. Confirm each business-logic step with owner first.
4. Hub push setup: suggested to skip. Till codes do more (both ways, no secret). Owner has not said yes in words.

## state
- live: POS v64; marketplace backend aud1-2026-12-30 (script version 119), live check 66/66
- merged today: POS 52 (cashier limits; replaces closed 51); marketplace 288, 293, 294
- not live: firestore.rules changes (owner publishes by hand; stores pilot is OFF, no rush)
- open, not from this session: POS PR 53 (Edit button size), 33, 34, 38, 40

## decisions (why)
- PR 51 alone would have refused every cashier sale: the till reads the sale id before it exists. Fixed in 52, with a test that runs the real adapter per role.
- Test stores = DSC26 and Mote Nakau Fishing (owner's words). Others may be real sellers.
- Live B failed because checkout refused the order, so C had nothing to complete. Likely: pick-up off + island with no route. Exact message never seen. Mote Nakau Fishing shows no products.
- No fault found in stock sharing: 33/33 with real app + real backend code.
- Connection test is run by hand, not CI: needs a copy of the marketplace repo.

## verified
- rules 78/78, unit 615/615, connection 33/33. Live A: DSC26 socks 200 -> 198
- unverified: live B, C, D; real emails; phone; printer

- BUG reproduced, not fixed: a sale made while a CSV preview is open is lost from the count (csv-ui.js puts a whole old record). Step 1 of the plan.

## gotchas
- Backend deploy: GitHub Actions "Deploy Apps Script", check then deploy. invalid_grant = owner renews CLASPRC_JSON (PowerShell: npx @google/clasp@2 login). Login lasts about 16 h. Never in chat.
- Every .gs change needs a new APP_VERSION, or getVersion proves nothing.
- Marketplace tests have /home/user/simple-kiri-shop written in: test only a checkout at that path.
- Its test-compare-appscript.js fails on main too (looks for old wording); the workflow is safe.
- Test nudges to the till ("online" event) restart its 0.6 s wait: send one, not many.
- Allowed hosts now include script.google.com and script.googleusercontent.com. Node fetch needs NODE_USE_ENV_PROXY=1.
- Bash hook: max 10 separators, 500 chars: use script files.

## open-questions
- Skip the hub? Approve STOCK_PLAN step 1 and decision A?
- Connect to Mwakete was failing; owner paused it to 2 Jan 2027
- Is `teremo` in the published firestore.rules? Not confirmed
- Backend answers took 2.5 to 5 s in one check: watch it
