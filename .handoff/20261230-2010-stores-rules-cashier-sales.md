# handoff: stores-rules-cashier-sales
project: mwakete-pos
type: code
generated: 2026-12-30 UTC
goal: Mwakete marketplace x POS integration. Continues simple-kiri-shop .handoff/20261230-1935-mwakete-integration.md (on branch claude/kiribati-shoppers-landing-bpvk5q), step P0/D4.

## next-steps  <!-- resume here -->
1. PR from branch claude/mwakete-integration-handoff-75bho3 REPLACES PR 51 (it holds its commits plus the fix). Merge ONLY on the owner's word. Do not merge PR 51 by itself: it refuses every sale by a cashier.
2. Owner, marketplace side: deploy simple-kiri-shop #286 and #287 (Apps Script), provision the hub (docs/MWAKETE_HUB_PUSH_SETUP.md), make a test store.
   APP_VERSION was not changed by #286 or #287 (still cleanup2-2026-12-27), so ?action=getVersion cannot show whether they are live. Change it before the deploy.
3. Then verify integration items 1, 2, 3 on the test store, then P1 (D1 + D2). Confirm each business-logic step with the owner first.

## state
- live: v64. Phase A stores backend is OFF; a merge does not publish firestore.rules.

## decisions
- Any active member may GET a sale id that does not exist: the till reads it in the transaction that writes the sale. Listing stays limited to own sales for a cashier.

## verified
- rules emulator 78/78, unit 615/615
- PR 51's rules with the app's own sale code: cashier refused. main's rules: cashier accepted.
- unverified: live backend version, real till, published rules

## gotchas
- The rules suite needs firebase-tools@13.35.1 on Java 21.
- A sale stored by one cashier and sent again under another cashier's login is refused, as in businesses/**.
