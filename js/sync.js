/* Sync: IndexedDB is an offline queue, NOT the ledger. A record is marked "synced" ONLY when the server returns its id.
 * The server answers per record: accepted ids, or rejected {id, kind, reason}. A rejected record is kept and flagged
 * (never silently dropped, never retried blindly). Records the server did not mention stay pending.
 * Record kinds: sales (+ the invoice on a Wholesale sale), customer payments, purchase orders, deliveries, close/cancel events.
 */
const POSSynchroniser = {
  running: false,
  async run() {
    if (this.running) return;
    this.running = true;
    try {
      const open = (r) =>
        r.syncStatus !== "synced" && r.syncStatus !== "rejected";
      const sales = (await POSDB.all("sales")).filter(open);
      const payments = (await POSDB.all("payments")).filter(open);
      // Drafts are local only; an order is sent once it has been placed (status "ordered").
      const orders = (await POSDB.all("purchaseOrders")).filter(
        (o) => o.status === "ordered" && open(o),
      );
      const receipts = (await POSDB.all("receipts")).filter(open);
      const events = (await POSDB.all("poEvents")).filter(open);
      if (
        !sales.length &&
        !payments.length &&
        !orders.length &&
        !receipts.length &&
        !events.length
      ) {
        let rejected = 0;
        for (const store of [
          "sales",
          "payments",
          "purchaseOrders",
          "receipts",
          "poEvents",
        ])
          rejected += (await POSDB.all(store)).filter(
            (r) => r.syncStatus === "rejected",
          ).length;
        setSyncUI(
          rejected ? "Sync needs attention" : "All changes saved",
          rejected
            ? rejected +
                " record(s) were rejected by your ledger. See Accounts or Purchasing."
            : "Nothing pending.",
        );
        return;
      }
      // Trade customers referenced by pending invoices/payments seed the owner's Customers sheet (insert-only on the server).
      const ids = new Set([
        ...sales
          .filter((s) => s.invoice && s.customerId)
          .map((s) => s.customerId),
        ...payments.map((p) => p.customerId),
      ]);
      const customers = [];
      for (const id of ids) {
        const c = await POSDB.get("customers", id);
        if (c && c.type === "trade")
          customers.push({
            id: c.id,
            name: c.name,
            creditLimit: c.creditLimit,
            terms: c.terms,
            taxNumber: c.taxNumber,
          });
      }
      const result = await GoogleBackend.sync({
        type: "pos_sync",
        schemaVersion: 3,
        transactions: sales,
        payments,
        customers,
        purchaseOrders: orders,
        receipts,
        poEvents: events,
      });
      if (!result || !Array.isArray(result.acceptedIds))
        throw new Error(
          (result && result.error) ||
            "Backend did not confirm accepted transaction IDs.",
        );
      const changes = InvoiceCore.applySyncResult(sales, payments, result);
      const pch = PurchasingCore.applyPurchasingResult(
        { orders, receipts, events },
        result,
      );
      for (const s of changes.sales) await POSDB.put("sales", s);
      for (const p of changes.payments) await POSDB.put("payments", p);
      for (const o of pch.orders) await POSDB.put("purchaseOrders", o);
      for (const r of pch.receipts) await POSDB.put("receipts", r);
      for (const e of pch.events) await POSDB.put("poEvents", e);
      if (result.balances && typeof result.balances === "object") {
        const cur = (await POSDB.get("settings", "balances"))?.value || {};
        const at = Date.now();
        for (const [id, amount] of Object.entries(result.balances))
          if (Number.isFinite(Number(amount)))
            cur[id] = { amount: Number(amount), at };
        await POSDB.put("settings", { key: "balances", value: cur });
      }
      const all = [
        ...changes.sales,
        ...changes.payments,
        ...pch.orders,
        ...pch.receipts,
        ...pch.events,
      ];
      const synced = all.filter((r) => r.syncStatus === "synced").length;
      const rej = all.length - synced;
      // An older Code.gs ignores purchasing records and never lists them: say so instead of leaving them pending silently.
      const sentPurchasing = orders.length || receipts.length || events.length;
      const staleScript =
        sentPurchasing && !Array.isArray(result.acceptedPurchaseOrderIds);
      if (staleScript)
        setSyncUI(
          "Sync needs attention",
          "Your Apps Script is out of date, so purchasing records were not sent. Re-deploy the latest Code.gs.",
        );
      else if (rej)
        setSyncUI(
          "Sync needs attention",
          synced +
            " synchronised, " +
            rej +
            " rejected by your ledger. See Accounts or Purchasing.",
        );
      else setSyncUI("Sync complete", synced + " record(s) synchronised.");
      if (window.InvoiceUI) await InvoiceUI.render();
      if (window.PurchasingUI) await PurchasingUI.render();
      if (typeof refresh === "function") await refresh();
    } catch (e) {
      setSyncUI("Sync needs attention", e.message);
      throw e;
    } finally {
      this.running = false;
    }
  },
};
function setSyncUI(title, detail) {
  const a = document.getElementById("syncStatus"),
    b = document.getElementById("syncDetail");
  if (a) a.textContent = title;
  if (b) b.textContent = detail;
}
