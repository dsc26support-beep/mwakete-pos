/* Wholesale purchasing (PR 3): suppliers, purchase orders, partial deliveries, stock-in. Pure functions + HTML/text builders.
 * Quantities are in BASE units (single units). Costs are in major units but totalled in integer cents.
 * A purchase order is DRAFT (local, editable) or ORDERED (frozen, synced). Its progress status (ordered / partial / received /
 * closed / cancelled) is DERIVED from its receipts and events, never stored twice.
 * Receipts add to local stock atomically (see POSDB.transact). Everything is local until the owner's ledger confirms it; the ledger
 * is NOT production-ready until authenticated Google sign-in exists. Supplier balances / payments are NOT tracked.
 */
const PurchasingCore = (() => {
  // maxTotalMinor: largest order total (in cents) still exact in floating point; the server enforces the same limit.
  const LIMITS = {
    maxTotalMinor: 1e14,
    name: 80,
    phone: 20,
    notes: 200,
    lines: 200,
    qty: 1e6,
    cost: 1e9,
    suppliers: 500,
    lineName: 120,
  };
  const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const toMinor = (n) => Math.round(Number(n) * 100);
  const fromMinor = (m) => m / 100;
  const money = (n) => Number(n || 0).toFixed(2);
  const blank = (v) => v === "" || v === null || v === undefined;

  /* ---------- suppliers ---------- */
  function validateSupplier(input, existing = []) {
    const name = String(input?.name ?? "").trim();
    if (!name) return { ok: false, error: "Enter the supplier's name." };
    if (name.length > LIMITS.name)
      return { ok: false, error: "Supplier name is too long." };
    if (
      existing.some((s) => String(s.name).toLowerCase() === name.toLowerCase())
    )
      return { ok: false, error: "A supplier with that name already exists." };
    if (existing.length >= LIMITS.suppliers)
      return { ok: false, error: "Supplier limit reached." };
    const phone = String(input?.phone ?? "").trim();
    if (phone && !/^\+?[0-9 ()-]{5,20}$/.test(phone))
      return {
        ok: false,
        error: "Enter a valid phone number or leave it empty.",
      };
    const notes = String(input?.notes ?? "").trim();
    if (notes.length > LIMITS.notes)
      return {
        ok: false,
        error: "Note is too long (max " + LIMITS.notes + " characters).",
      };
    return { ok: true, value: { name, phone, notes } };
  }
  async function addSupplier(store, input, id, now = Date.now()) {
    const v = validateSupplier(input, await store.all("suppliers"));
    if (!v.ok) return v;
    const item = Object.assign({ id, createdAt: now }, v.value);
    await store.put("suppliers", item);
    return { ok: true, item };
  }
  const listSuppliers = async (store) =>
    (await store.all("suppliers")).sort((a, b) => a.name.localeCompare(b.name));
  // Removing a supplier never changes existing orders: each order keeps a snapshot of the supplier's name.
  const removeSupplier = (store, id) => store.remove("suppliers", id);

  /* ---------- lines and totals ---------- */
  function parseCost(raw) {
    if (blank(raw)) return { ok: false };
    const n = Number(raw);
    if (
      !Number.isFinite(n) ||
      n < 0 ||
      n > LIMITS.cost ||
      Math.abs(n * 100 - Math.round(n * 100)) > 1e-6
    )
      return { ok: false };
    return { ok: true, value: Math.round(n * 100) / 100 };
  }
  function parseQty(raw, min = 1) {
    if (blank(raw)) return { ok: false };
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > LIMITS.qty) return { ok: false };
    return { ok: true, value: n };
  }
  // input: {productId, qty, unitCost, packId?}. A pack multiplies the quantity into base units; the cost stays PER UNIT.
  function validateLine(input, products) {
    const p = (products || []).find((x) => x.id === input?.productId);
    if (!p) return { ok: false, error: "Choose a product." };
    let q = parseQty(input.qty);
    if (!q.ok)
      return {
        ok: false,
        error: "Quantity must be a whole number, 1 or more.",
      };
    let units = q.value,
      label = "";
    if (input.packId) {
      const pack = (p.packs || []).find((k) => k.id === input.packId);
      if (!pack)
        return { ok: false, error: "That pack size no longer exists." };
      units = q.value * pack.units;
      label = " (" + q.value + " x " + pack.name + " of " + pack.units + ")";
      if (units > LIMITS.qty)
        return { ok: false, error: "That quantity is too large." };
    }
    const c = parseCost(input.unitCost);
    if (!c.ok)
      return {
        ok: false,
        error:
          "Enter the cost per single unit (0 or more, at most 2 decimals).",
      };
    const line = {
      lineId: input.lineId || "l" + Math.random().toString(36).slice(2, 10),
      productId: p.id,
      name: String(p.name).slice(0, LIMITS.lineName) + label,
      qty: units,
      unitCost: c.value,
    };
    if (p.sku) line.sku = String(p.sku).slice(0, 80);
    return { ok: true, line };
  }
  function poTotal(lines) {
    return fromMinor(
      (lines || []).reduce((m, l) => m + toMinor(l.unitCost) * l.qty, 0),
    );
  }

  /* ---------- drafts and ordering ---------- */
  // supplier: {id, name}. lines: validated lines. Drafts have no number and are never synced.
  function buildDraft({
    id,
    supplier,
    lines,
    notes,
    currency,
    now = Date.now(),
    existing,
  }) {
    if (!supplier?.id) return { ok: false, error: "Choose a supplier." };
    if (!lines || !lines.length)
      return { ok: false, error: "Add at least one product." };
    if (lines.length > LIMITS.lines)
      return { ok: false, error: "Too many lines (max " + LIMITS.lines + ")." };
    if (new Set(lines.map((l) => l.lineId)).size !== lines.length)
      return { ok: false, error: "Duplicate line ids." };
    const minor = lines.reduce((s, l) => s + toMinor(l.unitCost) * l.qty, 0);
    if (!Number.isSafeInteger(minor) || minor > LIMITS.maxTotalMinor)
      return { ok: false, error: "The order total is too large." };
    const n = String(notes ?? "").trim();
    if (n.length > LIMITS.notes)
      return {
        ok: false,
        error: "Note is too long (max " + LIMITS.notes + " characters).",
      };
    const po = {
      id,
      status: "draft",
      supplierId: supplier.id,
      supplierName: String(supplier.name).slice(0, LIMITS.name),
      createdAt: existing?.createdAt ?? now,
      currency: currency || "",
      lines: lines.map((l) => ({ ...l })),
      notes: n,
      total: poTotal(lines),
    };
    return { ok: true, po };
  }
  // Freezes a draft. The caller supplies the allocated number.
  function markOrdered(po, number, now = Date.now()) {
    if (po.status !== "draft")
      return { ok: false, error: "Only a draft can be ordered." };
    if (!isValidNumber(number))
      return { ok: false, error: "Invalid purchase order number." };
    return {
      ok: true,
      po: {
        ...po,
        status: "ordered",
        number,
        orderedAt: now,
        syncStatus: "pending",
      },
    };
  }

  /* ---------- numbering: PO-<device code>-<n> (device code shared with invoices) ---------- */
  const isValidNumber = (n) => /^PO-[A-Z0-9]{3,8}-\d{1,9}$/.test(String(n));
  let chain = Promise.resolve();
  function nextNumber(store, rand = Math.random) {
    const run = async () => {
      let code = (await store.get("settings", "deviceCode"))?.value;
      if (!/^[A-Z0-9]{3,8}$/.test(String(code))) {
        code = Array.from(
          { length: 4 },
          () => CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)],
        ).join("");
        await store.put("settings", { key: "deviceCode", value: code });
      }
      const next =
        (Number((await store.get("settings", "poSeq"))?.value) || 0) + 1;
      await store.put("settings", { key: "poSeq", value: next });
      return "PO-" + code + "-" + String(next).padStart(4, "0");
    };
    const p = chain.then(run, run);
    chain = p.catch(() => {});
    return p;
  }

  /* ---------- derived state ---------- */
  const receiptsOf = (receipts, poId) =>
    (receipts || []).filter((r) => r.poId === poId);
  function receivedByLine(receipts, poId) {
    const m = {};
    for (const r of receiptsOf(receipts, poId))
      for (const l of r.lines || []) m[l.lineId] = (m[l.lineId] || 0) + l.qty;
    return m;
  }
  // events: poEvents records {poId, type:"closed"|"cancelled", createdAt}. The latest event decides.
  function poState(po, receipts, events) {
    const received = receivedByLine(receipts, po.id);
    const outstanding = {};
    let ordered = 0,
      got = 0,
      over = false;
    for (const l of po.lines || []) {
      const r = received[l.lineId] || 0;
      outstanding[l.lineId] = Math.max(0, l.qty - r);
      if (r > l.qty) over = true;
      ordered += l.qty;
      got += r;
    }
    const ev = (events || [])
      .filter((e) => e.poId === po.id)
      .sort((a, b) => a.createdAt - b.createdAt)
      .pop();
    const closed = ev?.type === "closed",
      cancelled = ev?.type === "cancelled";
    let status = "draft";
    if (po.status !== "draft") {
      if (cancelled) status = "cancelled";
      else if (closed) status = "closed";
      else if (got === 0) status = "ordered";
      else if (Object.values(outstanding).every((v) => v === 0))
        status = "received";
      else status = "partial";
    }
    return {
      status,
      received,
      outstanding,
      orderedUnits: ordered,
      receivedUnits: got,
      over,
      closed,
      cancelled,
      open: po.status !== "draft" && !closed && !cancelled,
    };
  }
  const canClose = (po, st) =>
    po.status === "ordered" && st.open && st.status !== "received";
  const canCancel = (po, st) =>
    po.status === "ordered" && st.open && st.receivedUnits === 0;
  const canReceive = (po, st) => po.status === "ordered" && st.open;

  /* ---------- receiving ---------- */
  // input: {lines:[{lineId, qty}], note}. Returns {ok, value:{lines, overReceipt, over:[{lineId,name,by}], note}}.
  // Receiving MORE than outstanding is allowed but flagged: the caller must get the user's confirmation.
  function validateReceipt(po, receipts, events, input) {
    const st = poState(po, receipts, events);
    if (!canReceive(po, st))
      return {
        ok: false,
        error:
          po.status === "draft"
            ? "Mark the order as ordered before receiving goods."
            : "This purchase order is " +
              st.status +
              " and cannot receive goods.",
      };
    const lines = [],
      over = [];
    for (const raw of input?.lines || []) {
      if (blank(raw.qty) || Number(raw.qty) === 0) continue;
      const line = (po.lines || []).find((l) => l.lineId === raw.lineId);
      if (!line)
        return { ok: false, error: "That line is not on this purchase order." };
      const q = parseQty(raw.qty);
      if (!q.ok)
        return {
          ok: false,
          error:
            "Quantities must be whole numbers, 1 or more (" + line.name + ").",
        };
      const outstanding = st.outstanding[line.lineId];
      if (q.value > outstanding)
        over.push({
          lineId: line.lineId,
          name: line.name,
          by: q.value - outstanding,
        });
      lines.push({
        lineId: line.lineId,
        productId: line.productId,
        qty: q.value,
      });
    }
    if (!lines.length)
      return {
        ok: false,
        error: "Enter how many of at least one product arrived.",
      };
    const note = String(input?.note ?? "").trim();
    if (note.length > LIMITS.notes)
      return {
        ok: false,
        error: "Note is too long (max " + LIMITS.notes + " characters).",
      };
    return {
      ok: true,
      value: { lines, overReceipt: over.length > 0, over, note },
    };
  }
  function buildReceipt(po, value, id, now = Date.now()) {
    return {
      id,
      poId: po.id,
      poNumber: po.number,
      createdAt: now,
      lines: value.lines,
      overReceipt: value.overReceipt,
      note: value.note,
      syncStatus: "pending",
    };
  }
  // Pure: returns products with stock increased and lastCost set; products no longer in the catalogue are reported, not invented.
  function applyReceiptToProducts(products, po, receipt) {
    const updates = [],
      missing = [];
    for (const rl of receipt.lines) {
      const p = products.find((x) => x.id === rl.productId);
      const poLine = (po.lines || []).find((l) => l.lineId === rl.lineId);
      if (!p) {
        missing.push(poLine ? poLine.name : rl.productId);
        continue;
      }
      const cur = updates.find((u) => u.id === p.id) || { ...p };
      cur.stock = (Number(cur.stock) || 0) + rl.qty;
      if (poLine) cur.lastCost = poLine.unitCost;
      cur.updatedAt = receipt.createdAt;
      if (!updates.some((u) => u.id === p.id)) updates.push(cur);
    }
    return { updates, missing };
  }

  /* ---------- applying the server's per-record answer ---------- */
  // records: {orders, receipts, events}. Returns ONLY records that changed. Synced only when the server returns the id.
  function applyPurchasingResult(records, result) {
    const accO = new Set((result && result.acceptedPurchaseOrderIds) || []);
    const accR = new Set((result && result.acceptedReceiptIds) || []);
    const accE = new Set((result && result.acceptedEventIds) || []);
    const rej = new Map(
      ((result && result.rejected) || []).map((r) => [
        String(r.kind) + ":" + String(r.id),
        String(r.reason || "Rejected by the ledger").slice(0, 200),
      ]),
    );
    const upd = (r, acc, kind) => {
      if (acc.has(r.id)) {
        const { syncError, ...rest } = r;
        return { ...rest, syncStatus: "synced" };
      }
      if (rej.has(kind + ":" + r.id))
        return {
          ...r,
          syncStatus: "rejected",
          syncError: rej.get(kind + ":" + r.id),
        };
      return null;
    };
    return {
      orders: ((records && records.orders) || [])
        .map((r) => upd(r, accO, "purchase_order"))
        .filter(Boolean),
      receipts: ((records && records.receipts) || [])
        .map((r) => upd(r, accR, "receipt"))
        .filter(Boolean),
      events: ((records && records.events) || [])
        .map((r) => upd(r, accE, "po_event"))
        .filter(Boolean),
    };
  }
  const isOpenRecord = (r) =>
    r.syncStatus !== "synced" && r.syncStatus !== "rejected";

  /* ---------- document text (32 columns) ---------- */
  const WIDTH = 32;
  const row = (left, right) => {
    const l = String(left),
      r = String(right),
      room = WIDTH - r.length - 1;
    return (
      (l.length > room ? l.slice(0, Math.max(0, room)) : l.padEnd(room)) +
      " " +
      r
    );
  };
  const pad2 = (n) => String(n).padStart(2, "0");
  const fmtDate = (ms) => {
    const d = new Date(ms);
    return (
      d.getFullYear() +
      "-" +
      pad2(d.getMonth() + 1) +
      "-" +
      pad2(d.getDate()) +
      " " +
      pad2(d.getHours()) +
      ":" +
      pad2(d.getMinutes())
    );
  };
  const STATUS_TEXT = {
    draft: "Draft (not sent anywhere)",
    ordered: "Ordered",
    partial: "Part received",
    received: "Fully received",
    closed: "Closed (short delivery accepted)",
    cancelled: "Cancelled",
  };
  const SYNC_TEXT = {
    synced: "Confirmed by your ledger",
    rejected: "REJECTED by your ledger",
    pending: "Pending: not yet confirmed by your ledger",
  };
  function buildPoText(po, st, business = {}) {
    const L = [
      String(business.name || "Mwakete POS"),
      po.status === "draft"
        ? "PURCHASE ORDER (DRAFT)"
        : "PURCHASE ORDER " + po.number,
    ];
    L.push(
      "Date: " + fmtDate(po.orderedAt || po.createdAt),
      "Supplier: " + po.supplierName,
      "-".repeat(WIDTH),
    );
    for (const l of po.lines) {
      const got = st && st.received ? st.received[l.lineId] || 0 : 0;
      L.push(row(l.qty + " x " + l.name, money(l.qty * l.unitCost)));
      L.push(
        "  @ " +
          money(l.unitCost) +
          " each" +
          (po.status !== "draft" ? " · received " + got + " of " + l.qty : ""),
      );
    }
    L.push(
      "-".repeat(WIDTH),
      row("TOTAL " + (po.currency || ""), money(po.total)),
    );
    if (po.notes) L.push("Note: " + po.notes);
    L.push("Status: " + (STATUS_TEXT[st ? st.status : po.status] || po.status));
    if (po.status !== "draft")
      L.push("Sync: " + (SYNC_TEXT[po.syncStatus] || SYNC_TEXT.pending));
    if (po.syncStatus === "rejected" && po.syncError)
      L.push("Reason: " + po.syncError);
    return L.join("\n");
  }

  /* ---------- HTML builders (all text escaped) ---------- */
  function supplierRow(s) {
    return `<div class="resource-row"><div><strong>${esc(s.name)}</strong>${s.phone ? `<small>${esc(s.phone)}</small>` : ""}${s.notes ? `<p class="note-text">${esc(s.notes)}</p>` : ""}</div><button class="text-button" data-remove-supplier="${esc(s.id)}">Remove</button></div>`;
  }
  function poRow(po, st) {
    const bad = po.syncStatus === "rejected";
    const progress =
      po.status === "draft"
        ? ""
        : " · " +
          st.receivedUnits +
          " of " +
          st.orderedUnits +
          " units received";
    return `<div class="resource-row sale-row" data-po-id="${esc(po.id)}"><div><strong>${esc(po.number || "Draft")} · ${esc(po.supplierName)}</strong><small>${esc(fmtDate(po.orderedAt || po.createdAt))} · ${esc(STATUS_TEXT[st.status] || st.status)}${esc(progress)}${po.status !== "draft" ? " · " + esc(po.syncStatus || "pending") : ""}${bad && po.syncError ? " — " + esc(po.syncError) : ""}</small></div><strong>${money(po.total)}</strong></div>`;
  }
  function draftLineRow(l, i) {
    return `<div class="resource-row"><div><strong>${esc(l.qty)} x ${esc(l.name)}</strong><small>${money(l.unitCost)} each · ${money(l.qty * l.unitCost)}</small></div><button class="text-button" type="button" data-remove-line="${esc(i)}">Remove</button></div>`;
  }
  function receiveRows(po, st) {
    return po.lines
      .map(
        (l) =>
          `<label class="recv-row"><span>${esc(l.name)}<small>${esc(st.received[l.lineId] || 0)} of ${esc(l.qty)} received · ${esc(st.outstanding[l.lineId])} outstanding</small></span><input type="number" min="0" step="1" data-recv-line="${esc(l.lineId)}" value="${esc(st.outstanding[l.lineId])}" aria-label="Received: ${esc(l.name)}"></label>`,
      )
      .join("");
  }

  return {
    LIMITS,
    esc,
    money,
    toMinor,
    fromMinor,
    parseCost,
    parseQty,
    validateSupplier,
    addSupplier,
    listSuppliers,
    removeSupplier,
    validateLine,
    poTotal,
    buildDraft,
    markOrdered,
    isValidNumber,
    nextNumber,
    receiptsOf,
    receivedByLine,
    poState,
    canClose,
    canCancel,
    canReceive,
    validateReceipt,
    buildReceipt,
    applyReceiptToProducts,
    applyPurchasingResult,
    isOpenRecord,
    buildPoText,
    supplierRow,
    poRow,
    draftLineRow,
    receiveRows,
    STATUS_TEXT,
  };
})();
if (typeof module !== "undefined") module.exports = PurchasingCore;
