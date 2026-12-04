/* MwaketeCore: pure rules for the optional Mwakete Marketplace link (no page, no storage, no network).
 * Contract: docs/MWAKETE_INTEGRATION.md (read from Mwakete's own backend). Nothing here talks to Mwakete.
 *  - saleEvent / refundEvent: a POS sale or credit note as a Mwakete "posPush" event (whole units, exact SKU or barcode only)
 *  - envelope: the signed body Mwakete's posPush expects  { action, connectionId, timestamp, payload, signature }
 *  - classify: what Mwakete's answer means for the outbox (synced / needs attention / retry later)
 *  - matchCatalogue: which Mwakete products match which POS products (exact SKU or barcode, never by name)
 * Only the sale id, time, lines, totals and payment method leave the device. Independent-business customer ids, staff ids,
 * names and phone numbers are never sent. */
const MwaketeCore = (() => {
  const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const text = (v, max) =>
    String(v == null ? "" : v)
      .trim()
      .slice(0, max || 80);
  const MAX_LINES = 200; // Mwakete refuses a sale with more lines
  const MAX_PAYLOAD = 60000; // and a payload longer than this many characters

  // Mwakete matches by exact id, SKU or unique barcode, never by name. Prefer the SKU the sale line carries.
  function lineRef(item, productsById) {
    const p = (productsById && productsById[item.productId]) || {};
    const sku = text(item.sku || p.sku, 80);
    const barcode = text(p.barcode, 80);
    if (sku) return { sku };
    if (barcode) return { barcode };
    return null;
  }

  // One POS line becomes whole units: a "carton of 24" sold once is 24 units at the per-unit price.
  function unitsOf(item) {
    const per = Math.max(1, Math.floor(Number(item.packUnits) || 1));
    const qty = Math.floor(Number(item.quantity));
    return { qty: qty * per, per };
  }

  function paymentOf(sale) {
    const m = text(sale.paymentMethod, 30).toLowerCase() || "unknown";
    // "recorded, not verified": only cash is ever reported as paid; anything else is pending for Mwakete's purposes.
    const status = sale.paymentVerified === true ? "paid" : "pending";
    return { method: m, status: m === "account" ? "pending" : status };
  }

  function saleEvent(sale, productsById) {
    if (!sale || !sale.id) return { ok: false, error: "A sale needs an id." };
    const items = Array.isArray(sale.items) ? sale.items : [];
    if (!items.length) return { ok: false, error: "The sale has no lines." };
    if (items.length > MAX_LINES)
      return { ok: false, error: "The sale has too many lines for Mwakete." };
    const lines = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const ref = lineRef(it, productsById);
      if (!ref)
        return {
          ok: false,
          error:
            "Line " +
            (i + 1) +
            " (" +
            text(it && it.name, 40) +
            ") has no SKU or barcode, so Mwakete cannot match it.",
        };
      const { qty, per } = unitsOf(it);
      if (!(qty >= 1))
        return { ok: false, error: "Line " + (i + 1) + " has no quantity." };
      // Per-unit price: the line's own price spread over its units, to the cent.
      const unitPrice = money(Number(it.unitPrice) / per);
      lines.push({ lineId: String(i + 1), ...ref, qty, unitPrice });
    }
    const event = {
      type: "sale",
      id: text(sale.id, 80),
      occurredAt: new Date(Number(sale.createdAt) || Date.now()).toISOString(),
      currency: text(sale.currency, 8).toUpperCase() || "AUD",
      lines,
      total: money(sale.total),
      payment: paymentOf(sale),
      origin: "mwakete-pos",
    };
    const body = JSON.stringify(event);
    if (body.length > MAX_PAYLOAD)
      return { ok: false, error: "The sale is too large for Mwakete." };
    return { ok: true, event };
  }

  function refundEvent(refund, productsById) {
    if (!refund || !refund.id)
      return { ok: false, error: "A refund needs an id." };
    if (!refund.saleId)
      return { ok: false, error: "The refund needs the sale it refunds." };
    const items = Array.isArray(refund.items) ? refund.items : [];
    const lines = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const ref = lineRef(it, productsById);
      if (!ref)
        return {
          ok: false,
          error: "Refund line " + (i + 1) + " has no SKU or barcode.",
        };
      const { qty } = unitsOf(it);
      if (!(qty >= 1))
        return {
          ok: false,
          error: "Refund line " + (i + 1) + " has no quantity.",
        };
      lines.push({
        lineId: String(i + 1),
        ...ref,
        qty,
        restock: !!refund.restock,
      });
    }
    if (!lines.length && !(Number(refund.total) > 0))
      return { ok: false, error: "The refund has no lines or amount." };
    const event = {
      type: "refund",
      id: text(refund.id, 80),
      saleId: text(refund.saleId, 80),
      occurredAt: new Date(
        Number(refund.createdAt) || Date.now(),
      ).toISOString(),
      lines,
      amount: money(refund.total),
      reason: text(refund.reason, 120),
      origin: "mwakete-pos",
    };
    if (JSON.stringify(event).length > MAX_PAYLOAD)
      return { ok: false, error: "The refund is too large for Mwakete." };
    return { ok: true, event };
  }

  const hex = (buf) =>
    Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

  // hex HMAC-SHA256(secret, connectionId + "." + timestamp + "." + payload), the exact rule Mwakete checks.
  async function sign(secret, connectionId, timestamp, payload, subtle) {
    const s = subtle || globalThis.crypto.subtle;
    const enc = new TextEncoder();
    const key = await s.importKey(
      "raw",
      enc.encode(String(secret)),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = await s.sign(
      "HMAC",
      key,
      enc.encode(connectionId + "." + timestamp + "." + payload),
    );
    return hex(sig);
  }

  // The body posted to Mwakete. `payload` is the exact JSON text that was signed.
  async function envelope(conn, event, now, subtle) {
    const timestamp = now || Date.now();
    const payload = JSON.stringify(event);
    const signature = await sign(
      conn.secret,
      conn.connectionId,
      timestamp,
      payload,
      subtle,
    );
    return {
      action: "posPush",
      connectionId: conn.connectionId,
      timestamp,
      payload,
      signature,
    };
  }

  // What an answer from posPush means for one outbox row.
  //  synced   - Mwakete applied it (or already had it): safe to stop
  //  attention- Mwakete needs a person (unmatched item, conflict, refund before its sale ...); stays visible, retryable
  //  retry    - try again later (busy, offline, clock off); nothing is wrong with the sale
  //  rejected - Mwakete will never accept this as sent (bad payload, bad signature); shows the reason
  function classify(answer) {
    if (!answer || typeof answer !== "object")
      return { state: "retry", message: "No answer from Mwakete." };
    if (answer.ok === true) {
      if (answer.pong === true && answer.verified === true)
        return { state: "synced", message: "" };
      if (answer.duplicate === true)
        return { state: "synced", message: "Mwakete already had this." };
      const st = String(answer.status || "").toLowerCase();
      if (st === "applied") return { state: "synced", message: "" };
      if (st === "echo")
        return {
          state: "synced",
          message: "Mwakete ignored a copy of its own change.",
        };
      if (
        [
          "needs_mapping",
          "conflict",
          "pending_parent",
          "failed",
          "dead",
          "stale",
        ].includes(st)
      )
        return {
          state: "attention",
          message:
            text(answer.message, 300) || "Mwakete needs you to look at this.",
        };
      if (st === "rejected")
        return {
          state: "rejected",
          message: text(answer.message, 300) || "Mwakete rejected this.",
        };
      return {
        state: "retry",
        message: "Mwakete gave an answer this POS does not understand.",
      };
    }
    const code = String(answer.code || "");
    const msg = text(answer.error, 300);
    if (
      ["rate_limited", "stale_timestamp", "paused", "not_enabled"].includes(
        code,
      )
    )
      return { state: "retry", message: msg || code };
    if (
      ["bad_payload", "too_large", "bad_request", "invalid_signature"].includes(
        code,
      )
    )
      return { state: "rejected", message: msg || code };
    return {
      state: "retry",
      message: msg || "Mwakete did not accept the request.",
    };
  }

  const norm = (s) => text(s, 80).toLowerCase();

  // Which Mwakete variants line up with which POS products. Exact SKU, else exact barcode. Never by name.
  function matchCatalogue(products, posProducts) {
    const bySku = new Map(),
      byBarcode = new Map();
    for (const p of posProducts || []) {
      if (!p || p.archived) continue;
      if (norm(p.sku)) bySku.set(norm(p.sku), p);
      if (norm(p.barcode)) byBarcode.set(norm(p.barcode), p);
    }
    const matched = [],
      unmatched = [];
    for (const mp of products || []) {
      for (const v of (mp && mp.variants) || []) {
        const sku = norm(v.sku);
        const hit = (sku && (bySku.get(sku) || byBarcode.get(sku))) || null;
        const row = {
          productId: mp.productId,
          variantId: v.variantId,
          name: text(mp.name, 80),
          label: text(v.label, 60),
          sku: text(v.sku, 80),
          price: money(v.price),
          stockQty: Number(v.stockQty) || 0,
        };
        if (hit)
          matched.push({
            ...row,
            posProductId: hit.id,
            posStock: Number(hit.stock) || 0,
          });
        else unmatched.push(row);
      }
    }
    return { matched, unmatched };
  }

  // Delay before the next try, in ms: 5 s, 15 s, 1 min, 5 min, 15 min, then every 30 min. Stops after `max` tries.
  const STEPS = [5000, 15000, 60000, 300000, 900000, 1800000];
  function nextDelay(attempts, max) {
    if (attempts >= (max || 12)) return null;
    return STEPS[Math.min(STEPS.length - 1, Math.max(0, attempts))];
  }

  // Order rows for display: no customer name, phone, email or address is kept.
  function publicOrder(o) {
    return {
      orderId: text(o && o.orderId, 60),
      status: text(o && o.status, 30),
      total: money(o && o.total),
      createdAt: text(o && o.createdAt, 40),
      deliveryMethod: text(o && o.deliveryMethod, 30),
      summary: text(o && o.itemsSummary, 160),
    };
  }

  const api = {
    saleEvent,
    refundEvent,
    sign,
    envelope,
    classify,
    matchCatalogue,
    nextDelay,
    publicOrder,
    lineRef,
    unitsOf,
    MAX_LINES,
    MAX_PAYLOAD,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
