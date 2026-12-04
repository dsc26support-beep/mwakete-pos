/* A stand-in for Mwakete's Apps Script web app, written from its real backend (docs/MWAKETE_INTEGRATION.md).
 * It checks what the real one checks: the HMAC rule (Node's own crypto, independent of the POS code), the 5-minute clock
 * window, duplicate event ids, exact SKU/barcode matching, all-or-nothing sales, session tokens and the answer shapes.
 * It is NOT Mwakete: nothing proves the live service behaves the same until a live test is run. */
const crypto = require("node:crypto");

const URL_OK =
  "https://script.google.com/macros/s/AKfycbyFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE/exec";

function createFake(opts = {}) {
  const state = {
    calls: [], // every body received, passwords/secrets blanked, for assertions about what was sent
    hubOn: opts.hubOn !== false,
    twoFactor: !!opts.twoFactor,
    secret: opts.secret || "s3cret-from-mwakete",
    connectionId: opts.connectionId || "conn_test1",
    sessions: new Set(),
    events: new Map(), // idempotency key -> stored answer
    stock: { "TEA-1": 10, "RICE-5": 4 },
    knownSkus: new Set(["TEA-1", "RICE-5"]),
    barcodes: { 9300001: "TEA-1" },
    products: opts.products || [
      {
        productId: "p1",
        name: "Tea",
        variants: [
          {
            variantId: "v1",
            label: "Box",
            price: 4.5,
            sku: "TEA-1",
            stockQty: 10,
          },
        ],
      },
      {
        productId: "p2",
        name: "Rice",
        variants: [
          {
            variantId: "v2",
            label: "5kg",
            price: 12,
            sku: "RICE-5",
            stockQty: 4,
          },
        ],
      },
    ],
    orders: opts.orders || [
      {
        orderId: "O-1",
        status: "Pending Payment",
        total: 20,
        createdAt: "2026-12-01T00:00:00Z",
        deliveryMethod: "pickPay",
        itemsSummary: "1 x Tea",
        customerName: "Ana Buyer",
        customerPhone: "+686 70000000",
        customerEmail: "ana@example.test",
        deliveryAddress: "Betio",
      },
    ],
    now: () => Date.now(),
    down: false, // simulate an outage
    offline: false, // simulate no network
  };
  const hex = (secret, text) =>
    crypto.createHmac("sha256", secret).update(text).digest("hex");

  function owner() {
    return { OwnerId: "o1", StoreName: "Test Store" };
  }

  function handle(body) {
    const a = body.action;
    if (a === "customerPasswordLogin") {
      if (
        body.email === "seller@example.test" &&
        body.password === "right-password"
      )
        return { ok: true, token: "cust-token", customer: { name: "Seller" } };
      return { ok: false, error: "Email or password is incorrect" };
    }
    if (a === "ownerFromCustomer") {
      if (body.customerToken !== "cust-token")
        return { ok: false, error: "Please sign in again" };
      if (state.twoFactor)
        return { ok: true, twoFactorRequired: true, pendingToken: "pend-1" };
      const t = "owner-token-" + (state.sessions.size + 1);
      state.sessions.add(t);
      return { ok: true, token: t, owner: owner() };
    }
    if (a === "verifyLoginCode") {
      if (body.pendingToken === "pend-1" && body.code === "123456") {
        const t = "owner-token-2fa";
        state.sessions.add(t);
        return { ok: true, token: t, owner: owner() };
      }
      return { ok: false, error: "That code is not right" };
    }
    if (a === "logoutOwner") {
      state.sessions.delete(body.token);
      return { ok: true };
    }
    if (a === "listOwnerProducts" || a === "listOwnerOrders") {
      if (!state.sessions.has(body.token))
        return {
          ok: false,
          error: "Your session has expired. Please sign in again.",
        };
      if (a === "listOwnerOrders")
        return { ok: true, orders: state.orders, total: state.orders.length };
      const off = Number(body.offset) || 0,
        lim = Number(body.limit) || 20;
      const page = state.products.slice(off, off + lim);
      return {
        ok: true,
        products: page,
        total: state.products.length,
        hasMore: off + lim < state.products.length,
      };
    }
    if (a === "posPush") return posPush(body);
    return { ok: false, error: "Unknown action" };
  }

  function posPush(body) {
    const fail = (code, error) => ({ ok: false, code, error });
    if (!state.hubOn)
      return fail("not_enabled", "This feature is not switched on.");
    if (!body.connectionId || !body.payload || !body.signature)
      return fail(
        "bad_request",
        "connectionId, timestamp, payload and signature are required.",
      );
    if (typeof body.payload !== "string")
      return fail("bad_request", "payload must be text");
    const expected = hex(
      state.secret,
      body.connectionId + "." + body.timestamp + "." + body.payload,
    );
    const good =
      body.connectionId === state.connectionId &&
      expected.length === String(body.signature).length &&
      crypto.timingSafeEqual(
        Buffer.from(expected),
        Buffer.from(String(body.signature).toLowerCase()),
      );
    if (!good) return fail("invalid_signature", "The signature is not valid.");
    let ts = Number(body.timestamp);
    if (ts < 1e12) ts *= 1000;
    if (Math.abs(state.now() - ts) > 5 * 60 * 1000)
      return fail(
        "stale_timestamp",
        "The timestamp is more than 5 minutes from now.",
      );
    let p;
    try {
      p = JSON.parse(body.payload);
    } catch {
      return fail("bad_payload", "The payload must be a JSON object.");
    }
    if (p.type === "ping")
      return {
        ok: true,
        pong: true,
        verified: true,
        connectionId: body.connectionId,
      };
    if (!["sale", "refund", "stock"].includes(p.type))
      return fail(
        "bad_payload",
        "type must be one of ping, sale, refund, stock.",
      );
    if (!p.id) return fail("bad_payload", "The sale needs an id.");
    const key = body.connectionId + "|" + p.type + "|" + p.id;
    if (state.events.has(key))
      return {
        ok: true,
        duplicate: true,
        status: state.events.get(key).status,
      };
    let res;
    if (p.type === "sale") {
      const lines = Array.isArray(p.lines) ? p.lines : [];
      if (!lines.length) return fail("bad_payload", "The sale has no lines.");
      const resolved = [];
      for (const l of lines) {
        if (!Number.isInteger(l.qty) || l.qty < 1)
          return fail(
            "bad_payload",
            "Each line needs a whole quantity of 1 or more.",
          );
        const sku = l.sku || state.barcodes[l.barcode];
        if (!sku || !state.knownSkus.has(sku)) {
          res = {
            status: "needs_mapping",
            message: "1 item(s) could not be matched. Nothing was changed.",
          };
          break;
        }
        resolved.push({ sku, qty: l.qty });
      }
      if (!res) {
        for (const r of resolved)
          state.stock[r.sku] = Math.max(0, state.stock[r.sku] - r.qty);
        res = { status: "applied", message: "" };
      }
    } else if (p.type === "refund") {
      const sale = [...state.events.keys()].find((k) =>
        k.endsWith("|sale|" + p.saleId),
      );
      res = sale
        ? { status: "applied", message: "" }
        : {
            status: "pending_parent",
            message: "Waiting for the sale this refunds.",
          };
      if (sale) {
        for (const l of p.lines || [])
          if (l.restock) state.stock[l.sku] = (state.stock[l.sku] || 0) + l.qty;
      }
    } else res = { status: "conflict", message: "Counts differ." };
    // Mwakete records an event even when it needs attention; a later retry of the same id is a duplicate there too.
    if (res.status === "applied" || res.status === "conflict")
      state.events.set(key, res);
    return {
      ok: true,
      status: res.status,
      message: res.message,
      reference: "ref-" + state.events.size,
    };
  }

  // The fetch the POS code under test is given. It records a redacted copy of every body.
  async function fetchImpl(url, init) {
    if (state.offline) throw new TypeError("network down");
    const body = JSON.parse(init.body);
    state.calls.push({
      url,
      method: init.method,
      contentType: init.headers && init.headers["Content-Type"],
      action: body.action,
      body: {
        ...body,
        password: body.password ? "<pw>" : undefined,
        signature: body.signature ? "<sig>" : undefined,
      },
    });
    if (state.down) return { status: 503, json: async () => ({}) };
    const out = handle(body);
    return { status: 200, ok: true, json: async () => out };
  }
  return { state, fetchImpl, url: URL_OK };
}

module.exports = { createFake, URL_OK };
