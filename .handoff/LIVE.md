# Handoff — Mwakete POS Wholesale tier
Branch: claude/beautiful-fermi-vdsx4j | Draft PR: dsc26support-beep/Mwakete-POS#5 (docs-only tax brief). PR #1-#4 merged.

## Goal
3 tiers in one app (Counter/Retail/Wholesale). Wholesale in 4 PRs: 1 trade selling (merged), 2 invoices + credit ledger (merged), 3 purchase orders (designed, NOT built), 4 quotes + delivery notes.

## Next steps
1. User decides: merge PR #5 (docs/TAX_REVIEW.md + README pointer).
2. On "start PR 3": build purchase orders (design below). Then PR 4 quotes + delivery notes (quote->invoice conversion idempotent by quote id).
3. USER must re-deploy google-apps-script/Code.gs (new app does NOT work with old server); set LEDGER_ENABLED=true only if accepting risk.
4. Open: Marketplace URL (left out); accountant answers to docs/TAX_REVIEW.md questions.

## State
- main @10235b7 has Counter, Retail, Wholesale parts 1-2. Tests: npm test 135/135; test:e2e tiers 41 + wholesale 54 + invoices 59. Not tested: deployed Apps Script, Android, printers.
- Messenger moote.nakau CONFIRMED correct (keep). Support: admin@mwakete.com, +686 73052765.

## PR 3 design (user-approved)
- Partial receipts; unit costs on PO lines (no supplier balances); Wholesale only; feature purchaseOrders.
- Lifecycle: draft (local, editable) -> ordered (frozen, synced) -> partial/received (DERIVED from receipts) -> closed/cancelled(only if nothing received).
- IndexedDB v4->v5: suppliers, purchaseOrders, receipts, poEvents; PO-<deviceCode>-<n>; base units; cents; product.lastCost.
- POSDB.transact(stores, fn) so receipt + stock + lastCost are atomic; over-receipt = warn+confirm, flagged. Server-rejected receipt does NOT undo local stock (flag it).
- Code.gs: arrays purchaseOrders/receipts/poEvents; per-record outcomes; sheets PurchaseOrders, Receipts, PoEvents, StockMovements (server-written from accepted receipts); gated by LEDGER_ENABLED; caps on cumulative received.

## Decisions (earlier)
- Tax 12.5% prices before tax, per-product exempt, once per invoice half-up, pro-rata discount. Ledger NOT production-ready; credit limit owned by owner's Sheet; over-limit warn+confirm.

## Gotchas
- PostToolUse formatter reformats on Edit/Write: patch minified app.js/db.js/service-worker.js via exact-match python script in scratchpad (ruff clean); check git diff --stat.
- Bash hook: max 500 chars/10 statements; `git push` blocked by sixth-sense, user authorised override -> run scratchpad push.sh.
- e2e needs NODE_PATH=$(npm root -g); sets form.noValidate to test app validation. `const X` in classic scripts is NOT window.X. Bump SW CACHE (+help.js appVersion).
- Stop hooks demand a push each time.

## Open questions
- Merge PR #5? Start PR 3? Marketplace URL?
