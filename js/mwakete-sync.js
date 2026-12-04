/* MwaketeSync: the outbox that carries POS sales and credit notes to Mwakete, and the read-only refresh of Mwakete's
 * products and orders. It is separate from the cloud-account sync: a sale's `syncStatus` (Firebase) is never touched here;
 * Mwakete has its own row per sale/refund in the `mwOutbox` store.
 *
 *  - Only sales and credit notes made AFTER the seller connected are sent, so old history can never be counted twice.
 *  - A row is "synced" only when Mwakete says it applied the event (or already had it). Anything else stays visible.
 *  - The same event id is used on every retry, so a lost answer can never record a sale twice.
 *  - Rows Mwakete says need a person ("attention") or refuses ("rejected") are not retried by themselves.
 * Pure of the page: the database, the link, the clock and the core are passed in, so Node tests can run it. */
const MwaketeSync = (() => {
  const OUTBOX = "mwOutbox";
  let running = false;

  const saleKey = (id) => "sale:" + id;
  const refundKey = (id) => "refund:" + id;

  // Rows to add: every sale / credit note made since `connectedAt` that has no row yet. Pure.
  function plan(sales, refunds, outbox, connectedAt, now) {
    const have = new Set((outbox || []).map((r) => r.id));
    const out = [];
    const since = Number(connectedAt) || Infinity; // never connected -> nothing is queued
    for (const s of sales || []) {
      if (!s || !s.id || Number(s.createdAt) < since) continue;
      if (!have.has(saleKey(s.id)))
        out.push(row("sale", s.id, s.createdAt, now));
    }
    for (const r of refunds || []) {
      if (!r || !r.id || Number(r.createdAt) < since) continue;
      if (!have.has(refundKey(r.id)))
        out.push(row("refund", r.id, r.createdAt, now));
    }
    return out;
  }
  function row(kind, refId, createdAt, now) {
    return {
      id: (kind === "sale" ? saleKey : refundKey)(refId),
      kind,
      refId,
      createdAt: Number(createdAt) || now,
      status: "pending", // pending | synced | attention | rejected
      attempts: 0,
      nextAt: 0,
      message: "",
      updatedAt: now,
    };
  }

  async function enqueue(db, connectedAt, now) {
    const [sales, refunds, outbox] = await Promise.all([
      db.all("sales"),
      db.all("refunds"),
      db.all(OUTBOX),
    ]);
    const add = plan(sales, refunds, outbox, connectedAt, now);
    for (const r of add) await db.put(OUTBOX, r);
    return add.length;
  }

  // Rows due now, sales before credit notes (a refund must not overtake its sale), oldest first.
  function due(outbox, now) {
    return (outbox || [])
      .filter((r) => r.status === "pending" && (r.nextAt || 0) <= now)
      .sort(
        (a, b) =>
          (a.kind === b.kind ? 0 : a.kind === "sale" ? -1 : 1) ||
          a.createdAt - b.createdAt,
      );
  }

  /* opts: {db, link, core, conn:{connectionId, secret, connectedAt}, now, maxPerRun, maxAttempts}
   * Returns {sent, synced, attention, rejected, retry, skipped} counts. Never throws for a single bad row. */
  async function drain(opts) {
    if (running) return { busy: true };
    running = true;
    const out = { sent: 0, synced: 0, attention: 0, rejected: 0, retry: 0 };
    try {
      const { db, link, core, conn } = opts;
      const now = (opts.now || Date.now)();
      if (!conn || !conn.connectionId || !conn.secret || !conn.connectedAt)
        return out;
      await enqueue(db, conn.connectedAt, now);
      const products = Object.fromEntries(
        (await db.all("products")).map((p) => [p.id, p]),
      );
      const list = due(await db.all(OUTBOX), now).slice(
        0,
        opts.maxPerRun || 25,
      );
      for (const r of list) {
        const src = await db.get(
          r.kind === "sale" ? "sales" : "refunds",
          r.refId,
        );
        if (!src) {
          await db.put(OUTBOX, {
            ...r,
            status: "attention",
            message: "The record is no longer on this device.",
            updatedAt: now,
          });
          out.attention++;
          continue;
        }
        const built =
          r.kind === "sale"
            ? core.saleEvent(src, products)
            : core.refundEvent(src, products);
        if (!built.ok) {
          // Not sent: this record can never be matched as it is. It waits for a person (add the SKU, then Retry).
          await db.put(OUTBOX, {
            ...r,
            status: "attention",
            message: built.error,
            updatedAt: now,
          });
          out.attention++;
          continue;
        }
        let result;
        try {
          out.sent++;
          result = await link.push(conn, built.event, now);
        } catch (e) {
          // Offline, busy, or the web app is down: try again later with the SAME event id.
          if (e && e.code === "config") {
            await db.put(OUTBOX, {
              ...r,
              status: "attention",
              message: e.message,
              updatedAt: now,
            });
            out.attention++;
            continue;
          }
          const attempts = (r.attempts || 0) + 1;
          const delay = core.nextDelay(attempts, opts.maxAttempts);
          await db.put(OUTBOX, {
            ...r,
            attempts,
            status: delay === null ? "attention" : "pending",
            nextAt: delay === null ? 0 : now + delay,
            message:
              delay === null
                ? "Mwakete could not be reached after many tries. Press Retry when the connection is back."
                : String((e && e.message) || "Could not reach Mwakete."),
            updatedAt: now,
          });
          out.retry++;
          if (e && (e.code === "network" || e.code === "retry")) break; // no point trying the rest now
          continue;
        }
        if (result.state === "synced") {
          await db.put(OUTBOX, {
            ...r,
            status: "synced",
            message: result.message || "",
            attempts: (r.attempts || 0) + 1,
            nextAt: 0,
            updatedAt: now,
          });
          out.synced++;
        } else if (result.state === "retry") {
          const attempts = (r.attempts || 0) + 1;
          const delay = core.nextDelay(attempts, opts.maxAttempts);
          await db.put(OUTBOX, {
            ...r,
            attempts,
            status: delay === null ? "attention" : "pending",
            nextAt: delay === null ? 0 : now + delay,
            message: result.message,
            updatedAt: now,
          });
          out.retry++;
        } else {
          await db.put(OUTBOX, {
            ...r,
            status: result.state === "rejected" ? "rejected" : "attention",
            message: result.message,
            attempts: (r.attempts || 0) + 1,
            updatedAt: now,
          });
          out[result.state === "rejected" ? "rejected" : "attention"]++;
        }
      }
      return out;
    } finally {
      running = false;
    }
  }

  // The seller asks to try a stuck row again (after fixing a SKU or Mwakete's mapping).
  async function retry(db, id, now) {
    const r = await db.get(OUTBOX, id);
    if (!r || r.status === "synced") return false;
    await db.put(OUTBOX, {
      ...r,
      status: "pending",
      attempts: 0,
      nextAt: 0,
      message: "",
      updatedAt: now || Date.now(),
    });
    return true;
  }

  function summary(outbox) {
    const s = { pending: 0, synced: 0, attention: 0, rejected: 0 };
    for (const r of outbox || []) if (s[r.status] !== undefined) s[r.status]++;
    return s;
  }

  // Read-only refresh of Mwakete's catalogue (matched to POS products by exact SKU/barcode) and orders.
  async function refresh(opts) {
    const { db, link, core, token } = opts;
    const now = (opts.now || Date.now)();
    const [mw, pos] = await Promise.all([
      link.listProducts(token),
      db.all("products"),
    ]);
    const cat = core.matchCatalogue(mw, pos);
    await db.put("settings", { key: "mwCatalogue", at: now, ...cat });
    const orders = await link.listOrders(token);
    await db.put("settings", { key: "mwOrders", at: now, orders });
    return {
      matched: cat.matched.length,
      unmatched: cat.unmatched.length,
      orders: orders.length,
    };
  }

  const api = { plan, enqueue, due, drain, retry, summary, refresh, OUTBOX };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
