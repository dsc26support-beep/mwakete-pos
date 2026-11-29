# Google-owned backend design

## Intended onboarding
1. Business owner chooses **Connect Google**.
2. Google OAuth consent screen identifies the requested scopes and purpose.
3. Owner authorises the application.
4. A secure provisioning service creates a business folder, spreadsheet and Apps Script project/deployment in the owner's Google account.
5. The owner can open the spreadsheet and revoke access.
6. POS stores a tenant-scoped backend reference, not a Google password or client secret.

## Important implementation requirements
- Provisioning requires a verified Google Cloud OAuth client and appropriate Google APIs/scopes.
- Apps Script API / Drive API permissions and deployment behaviour must be tested with real Google accounts.
- Do not embed OAuth client secrets or refresh tokens in browser JavaScript.
- The production provisioning broker must encrypt refresh tokens in a server-side secret store and support revocation.
- Use one isolated spreadsheet/data environment per independent business.
- A browser must not be allowed to choose another tenant's spreadsheet ID.
- Apps Script quotas and Sheets concurrency limits must be load-tested. Batch writes; avoid one request per cell.
- Consider a signed, authenticated relay for browser-to-Apps-Script requests. Do not use opaque `no-cors` fetch responses to confirm a sale was synced.

The sample in `google-apps-script/Code.gs` is not safe for public production deployment until authentication and tenant validation are added.

## Enabling the Wholesale credit ledger (schema v2) — NOT production-ready
1. Deploy the latest `Code.gs` in the business's **own** Apps Script project, bound to the business's **own** spreadsheet (`CONFIG.SPREADSHEET_ID`).
2. Project Settings → Script properties: add `LEDGER_ENABLED` = `true`. Until then invoices and payments are rejected with "Ledger not enabled" (plain sales still sync). Optional: `TAX_RATE` = `12.5` to reject any other rate.
3. Open the Web App URL in a browser: the JSON shows `schemaVersion: 2` and `ledgerEnabled`.
4. Press **Sync now** in the app. Tabs `Invoices`, `Payments`, `Customers` are created; `Sales` gains Tax / Invoice No / Mode columns (old headers are upgraded in place).
5. Edit a customer's credit limit **in the `Customers` tab**; the app only seeds it the first time and never overwrites it.
6. **Do not use real customer or payment data** until authenticated sign-in exists: the script cannot verify the caller.

Request: `{type:"pos_sync", schemaVersion:3, transactions:[sales…], payments:[…], customers:[…], purchaseOrders:[…], receipts:[…], poEvents:[…]}` (older requests with fewer keys still work; each array is limited to 100 records). Response: `{ok, acceptedIds, acceptedPaymentIds, acceptedPurchaseOrderIds, acceptedReceiptIds, acceptedEventIds, rejected:[{id, kind, reason}], balances:{customerId: amount}, overLimit:[customerId]}` where `kind` is `sale`, `payment`, `purchase_order`, `receipt` or `po_event`. A client must treat a record as synced only if its id is in an accepted list. `doGet` reports `schemaVersion: 3`.

### Purchasing records (same `LEDGER_ENABLED` switch, still NOT production-ready)
- New tabs `PurchaseOrders`, `Receipts`, `PoEvents`, `StockMovements` are created the first time a purchasing record arrives.
- **Order** (`purchaseOrders`): `{id, number "PO-XXXX-n", supplierId?, supplierName, createdAt, orderedAt, currency, total, lines:[{lineId, productId, name, qty, unitCost}], notes}`. Total is recomputed in cents (rejected if it differs or exceeds 1e14 cents). The number must be unused. Re-sending the same order is accepted; the same id with different content is rejected.
- **Delivery** (`receipts`): `{id, poId, poNumber, createdAt, lines:[{lineId, productId, qty}], overReceipt?, note}`. The order must already be recorded; every line must match an order line and product; the cumulative received per line may not exceed the ordered quantity unless `overReceipt` is true; a delivery created after the order was closed or cancelled is rejected. Deliveries are judged **oldest first**. All lines are validated before anything is written. One `StockMovements` row per line is written by the server (`<receiptId>:<lineId>`), each idempotent so a retry completes a partial write.
- **Event** (`poEvents`): `{id, poId, type "closed"|"cancelled", createdAt}`. A cancel is rejected once goods were received; a second event on the same order is rejected.
- Processing order inside one request: orders, then deliveries, then events.
