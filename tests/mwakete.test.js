const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createFake, URL_OK } = require("./helpers/fake-mwakete.js");

// Any real network call from the code under test would be a bug: only the fake server is allowed.
let realCalls = 0;
global.fetch = () => {
  realCalls++;
  throw new Error("network call");
};
const Core = require("../js/mwakete-core.js");
const M = require("../js/integrations/mwakete.js");

const PRODUCTS = {
  p1: { id: "p1", sku: "TEA-1", barcode: "9300001", stock: 7, name: "Tea" },
  p2: { id: "p2", sku: "RICE-5", stock: 3, name: "Rice" },
  p3: { id: "p3", name: "No code" },
};
const sale = (over = {}) => ({
  id: "sale-1",
  createdAt: Date.parse("2026-12-04T01:00:00Z"),
  currency: "AUD",
  items: [
    { productId: "p1", name: "Tea", sku: "TEA-1", unitPrice: 4.5, quantity: 2 },
  ],
  total: 9,
  paymentMethod: "cash",
  paymentVerified: true,
  customerId: "local-customer",
  staffUid: "u1",
  ...over,
});
const CONN = (f) => ({
  connectionId: f.state.connectionId,
  secret: f.state.secret,
});

/* ---------- the core ---------- */
test("a sale becomes a Mwakete event with whole units and only what Mwakete needs", () => {
  const r = Core.saleEvent(sale(), PRODUCTS);
  assert.equal(r.ok, true);
  const e = r.event;
  assert.equal(e.type, "sale");
  assert.equal(e.id, "sale-1");
  assert.deepEqual(e.lines, [
    { lineId: "1", sku: "TEA-1", qty: 2, unitPrice: 4.5 },
  ]);
  assert.equal(e.total, 9);
  assert.deepEqual(e.payment, { method: "cash", status: "paid" });
  const text = JSON.stringify(e);
  assert.ok(
    !text.includes("local-customer") && !text.includes("u1"),
    "no customer or staff ids leave the device",
  );
});

test("a pack is sent as single units at the per-unit price", () => {
  const r = Core.saleEvent(
    sale({
      items: [
        {
          productId: "p1",
          sku: "TEA-1",
          unitPrice: 24,
          quantity: 2,
          packId: "c",
          packUnits: 24,
        },
      ],
      total: 48,
    }),
    PRODUCTS,
  );
  assert.deepEqual(r.event.lines[0], {
    lineId: "1",
    sku: "TEA-1",
    qty: 48,
    unitPrice: 1,
  });
});

test("a line with no SKU or barcode is refused with a reason, never matched by name", () => {
  const r = Core.saleEvent(
    sale({
      items: [{ productId: "p3", name: "No code", unitPrice: 1, quantity: 1 }],
    }),
    PRODUCTS,
  );
  assert.equal(r.ok, false);
  assert.match(r.error, /no SKU or barcode/i);
  // a barcode is used when the line has no SKU
  const b = Core.saleEvent(
    sale({ items: [{ productId: "p1", unitPrice: 4.5, quantity: 1 }] }),
    { p1: { id: "p1", barcode: "9300001" } },
  );
  assert.deepEqual(b.event.lines[0].barcode, "9300001");
});

test("only cash is reported as paid; a recorded digital payment stays pending (not verified)", () => {
  const e = Core.saleEvent(
    sale({ paymentMethod: "mpaisa", paymentVerified: false }),
    PRODUCTS,
  ).event;
  assert.deepEqual(e.payment, { method: "mpaisa", status: "pending" });
  const a = Core.saleEvent(
    sale({ paymentMethod: "account", paymentVerified: false }),
    PRODUCTS,
  ).event;
  assert.equal(a.payment.status, "pending");
});

test("too many lines and empty sales are refused before anything is sent", () => {
  assert.equal(Core.saleEvent({ id: "x", items: [] }, PRODUCTS).ok, false);
  const many = Array.from({ length: Core.MAX_LINES + 1 }, () => ({
    productId: "p1",
    sku: "TEA-1",
    unitPrice: 1,
    quantity: 1,
  }));
  assert.equal(Core.saleEvent(sale({ items: many }), PRODUCTS).ok, false);
});

test("a refund names its sale, its units and whether to restock", () => {
  const r = Core.refundEvent(
    {
      id: "cn-1",
      saleId: "sale-1",
      createdAt: 1767229200000,
      total: 4.5,
      restock: true,
      reason: "damaged",
      items: [{ productId: "p1", sku: "TEA-1", quantity: 1, unitPrice: 4.5 }],
    },
    PRODUCTS,
  );
  assert.equal(r.ok, true);
  assert.deepEqual(r.event.lines, [
    { lineId: "1", sku: "TEA-1", qty: 1, restock: true },
  ]);
  assert.equal(r.event.saleId, "sale-1");
  assert.equal(Core.refundEvent({ id: "cn", items: [] }, PRODUCTS).ok, false);
});

test("the signature is exactly Mwakete's rule, checked against Node's own HMAC", async () => {
  const ts = 1767229200000;
  const payload = JSON.stringify({ type: "ping" });
  const mine = await Core.sign("k", "conn_1", ts, payload);
  const theirs = crypto
    .createHmac("sha256", "k")
    .update("conn_1." + ts + "." + payload)
    .digest("hex");
  assert.equal(mine, theirs);
  const env = await Core.envelope(
    { connectionId: "conn_1", secret: "k" },
    { type: "ping" },
    ts,
  );
  assert.deepEqual(Object.keys(env).sort(), [
    "action",
    "connectionId",
    "payload",
    "signature",
    "timestamp",
  ]);
  assert.equal(env.action, "posPush");
  assert.ok(
    !JSON.stringify(env).includes('"secret"') &&
      !JSON.stringify(env).includes('"k"'),
    "the secret is never sent",
  );
});

test("answers are read safely: synced only when Mwakete applied it or already had it", () => {
  const c = Core.classify;
  assert.equal(c({ ok: true, status: "applied" }).state, "synced");
  assert.equal(c({ ok: true, duplicate: true }).state, "synced");
  assert.equal(c({ ok: true, pong: true, verified: true }).state, "synced");
  for (const st of ["needs_mapping", "conflict", "pending_parent", "failed"])
    assert.equal(
      c({ ok: true, status: st, message: "look" }).state,
      "attention",
      st,
    );
  assert.equal(c({ ok: true, status: "rejected" }).state, "rejected");
  for (const code of [
    "rate_limited",
    "stale_timestamp",
    "paused",
    "not_enabled",
  ])
    assert.equal(c({ ok: false, code, error: "x" }).state, "retry", code);
  for (const code of ["bad_payload", "invalid_signature", "too_large"])
    assert.equal(c({ ok: false, code, error: "x" }).state, "rejected", code);
  assert.equal(c(null).state, "retry");
  assert.equal(
    c({ ok: true }).state,
    "retry",
    "an answer without a status is never treated as success",
  );
  assert.equal(c({ ok: true, status: "something-new" }).state, "retry");
});

test("products match by exact SKU or barcode only, never by name", () => {
  const mw = [
    {
      productId: "m1",
      name: "Tea",
      variants: [
        {
          variantId: "v1",
          label: "Box",
          price: 4.5,
          sku: "tea-1",
          stockQty: 10,
        },
      ],
    },
    {
      productId: "m2",
      name: "Tea",
      variants: [
        { variantId: "v2", label: "Bag", price: 2, sku: "OTHER", stockQty: 1 },
      ],
    },
    {
      productId: "m3",
      name: "Barcoded",
      variants: [
        { variantId: "v3", label: "", price: 1, sku: "9300001", stockQty: 2 },
      ],
    },
  ];
  const r = Core.matchCatalogue(mw, Object.values(PRODUCTS));
  assert.deepEqual(
    r.matched.map((m) => m.variantId),
    ["v1", "v3"],
  );
  assert.equal(r.matched[0].posProductId, "p1");
  assert.deepEqual(
    r.unmatched.map((m) => m.variantId),
    ["v2"],
  );
});

test("retry delays grow, stop after the limit and never go negative", () => {
  const d = [0, 1, 2, 3, 4, 5, 6, 11].map((n) => Core.nextDelay(n));
  assert.ok(d.every((x) => x > 0));
  assert.ok(d[1] > d[0] && d[3] > d[1]);
  assert.equal(Core.nextDelay(12), null);
});

test("marketplace orders keep no customer name, phone, email or address", () => {
  const o = Core.publicOrder({
    orderId: "O-1",
    status: "Paid",
    total: 20,
    customerName: "Ana",
    customerPhone: "123",
    customerEmail: "a@b",
    deliveryAddress: "X",
    itemsSummary: "1 x Tea",
  });
  assert.deepEqual(Object.keys(o).sort(), [
    "createdAt",
    "deliveryMethod",
    "orderId",
    "status",
    "summary",
    "total",
  ]);
  assert.ok(!JSON.stringify(o).match(/Ana|123|a@b|"X"/));
});

/* ---------- the link, against the fake Mwakete ---------- */
test("nothing is created or sent without a Mwakete script address", () => {
  const before = realCalls;
  for (const bad of [
    undefined,
    {},
    {
      webAppUrl:
        "http://script.google.com/macros/s/" + "A".repeat(30) + "/exec",
    },
    { webAppUrl: "https://evil.example/macros/s/" + "A".repeat(30) + "/exec" },
    {
      webAppUrl:
        "https://script.google.com.evil.test/macros/s/" +
        "A".repeat(30) +
        "/exec",
    },
  ])
    assert.throws(() => M.create(bad), /not configured/i);
  assert.equal(realCalls, before);
});

test("sign in: password, then the store, then (when asked) the emailed code; the password is sent only to Mwakete and never kept", async () => {
  const f = createFake();
  const link = M.create({ webAppUrl: URL_OK, fetchImpl: f.fetchImpl });
  const r = await link.signIn("seller@example.test", "right-password");
  assert.match(r.token, /^owner-token/);
  assert.deepEqual(
    f.state.calls.map((c) => c.action),
    ["customerPasswordLogin", "ownerFromCustomer"],
  );
  assert.ok(
    f.state.calls.every(
      (c) =>
        c.url === URL_OK &&
        c.method === "POST" &&
        /^text\/plain/.test(c.contentType),
    ),
    "text/plain POSTs to the one address",
  );
  assert.ok(
    !JSON.stringify(r).includes("right-password"),
    "the password is not in the result",
  );

  const f2 = createFake({ twoFactor: true });
  const l2 = M.create({ webAppUrl: URL_OK, fetchImpl: f2.fetchImpl });
  const s = await l2.signIn("seller@example.test", "right-password");
  assert.equal(s.twoFactor, true);
  assert.equal(
    (await l2.verifyCode(s.pendingToken, "123456")).token,
    "owner-token-2fa",
  );
  await assert.rejects(
    () => l2.verifyCode(s.pendingToken, "000000"),
    /not right/i,
  );
});

test("a wrong password, or a seller with no store, is a clear refusal", async () => {
  const f = createFake();
  const link = M.create({ webAppUrl: URL_OK, fetchImpl: f.fetchImpl });
  await assert.rejects(
    () => link.signIn("seller@example.test", "nope"),
    /incorrect/i,
  );
  await assert.rejects(
    () => link.signIn("", ""),
    (e) => e.code === "input",
  );
});

test("products and orders are read-only, paged, and need a signed-in session", async () => {
  const many = Array.from({ length: 230 }, (_, i) => ({
    productId: "p" + i,
    name: "P" + i,
    variants: [{ variantId: "v" + i, sku: "S" + i, price: 1, stockQty: 1 }],
  }));
  const f = createFake({ products: many });
  const link = M.create({ webAppUrl: URL_OK, fetchImpl: f.fetchImpl });
  await assert.rejects(
    () => link.listProducts(""),
    (e) => e.code === "auth",
  );
  const { token } = await link.signIn("seller@example.test", "right-password");
  assert.equal((await link.listProducts(token)).length, 230);
  assert.equal(
    f.state.calls.filter((c) => c.action === "listOwnerProducts").length,
    3,
    "three pages of 100",
  );
  const orders = await link.listOrders(token);
  assert.equal(orders[0].orderId, "O-1");
  assert.ok(
    !JSON.stringify(orders).match(/Ana|ana@example|686 7|Betio/),
    "no customer details are kept",
  );
  f.state.sessions.clear();
  await assert.rejects(
    () => link.listOrders(token),
    (e) => e.code === "auth",
  );
  const writes = f.state.calls
    .map((c) => c.action)
    .filter(
      (a) =>
        !/^(customerPasswordLogin|ownerFromCustomer|listOwnerProducts|listOwnerOrders)$/.test(
          a,
        ),
    );
  assert.deepEqual(writes, [], "no write action was ever sent");
});

test("a signed sale is applied once; resending the same id is a duplicate and counts nothing twice", async () => {
  const f = createFake();
  const link = M.create({ webAppUrl: URL_OK, fetchImpl: f.fetchImpl });
  const ev = Core.saleEvent(sale(), PRODUCTS).event;
  const a = await link.push(CONN(f), ev);
  assert.equal(a.state, "synced");
  assert.equal(f.state.stock["TEA-1"], 8);
  const b = await link.push(CONN(f), ev); // a retry after a lost answer
  assert.equal(b.state, "synced");
  assert.equal(f.state.stock["TEA-1"], 8, "stock moved once only");
  const sent = f.state.calls.filter((c) => c.action === "posPush");
  assert.ok(
    sent.every(
      (c) =>
        c.body.secret === undefined &&
        !JSON.stringify(c.body).includes(f.state.secret),
    ),
  );
});

test("an unmatched item needs attention and moves no stock; it is not marked synced", async () => {
  const f = createFake();
  const link = M.create({ webAppUrl: URL_OK, fetchImpl: f.fetchImpl });
  const ev = Core.saleEvent(
    sale({
      items: [{ productId: "p2", sku: "UNKNOWN-9", unitPrice: 1, quantity: 1 }],
    }),
    { p2: { id: "p2", sku: "UNKNOWN-9" } },
  ).event;
  const r = await link.push(CONN(f), ev);
  assert.equal(r.state, "attention");
  assert.match(r.message, /could not be matched/i);
  assert.equal(f.state.stock["TEA-1"], 10);
});

test("bad signature, wrong clock, switched-off hub and an outage are all kept as not-synced with a reason", async () => {
  const f = createFake();
  const link = M.create({ webAppUrl: URL_OK, fetchImpl: f.fetchImpl });
  const ev = Core.saleEvent(sale(), PRODUCTS).event;
  const bad = await link.push(
    { connectionId: f.state.connectionId, secret: "wrong" },
    ev,
  );
  assert.equal(bad.state, "rejected");
  const old = await link.push(CONN(f), ev, Date.now() - 10 * 60 * 1000);
  assert.equal(old.state, "retry");
  f.state.hubOn = false;
  assert.equal((await link.push(CONN(f), ev)).state, "retry");
  f.state.hubOn = true;
  f.state.down = true;
  await assert.rejects(
    () => link.push(CONN(f), ev),
    (e) => e.code === "retry",
  );
  f.state.down = false;
  f.state.offline = true;
  await assert.rejects(
    () => link.push(CONN(f), ev),
    (e) => e.code === "network",
  );
  assert.equal(
    f.state.stock["TEA-1"],
    10,
    "nothing was applied by any failed attempt",
  );
});

test("a refund that arrives before its sale waits; after the sale it is applied", async () => {
  const f = createFake();
  const link = M.create({ webAppUrl: URL_OK, fetchImpl: f.fetchImpl });
  const rf = Core.refundEvent(
    {
      id: "cn-1",
      saleId: "sale-1",
      createdAt: Date.now(),
      total: 4.5,
      restock: true,
      items: [{ productId: "p1", sku: "TEA-1", quantity: 1, unitPrice: 4.5 }],
    },
    PRODUCTS,
  ).event;
  assert.equal((await link.push(CONN(f), rf)).state, "attention");
  await link.push(CONN(f), Core.saleEvent(sale(), PRODUCTS).event);
  assert.equal((await link.push(CONN(f), rf)).state, "synced");
});

test("ping proves the connection ID and secret without sending any sale", async () => {
  const f = createFake();
  const link = M.create({ webAppUrl: URL_OK, fetchImpl: f.fetchImpl });
  assert.equal((await link.ping(CONN(f))).state, "synced");
  assert.equal(
    (await link.ping({ connectionId: f.state.connectionId, secret: "x" }))
      .state,
    "rejected",
  );
  await assert.rejects(
    () => link.ping({}),
    (e) => e.code === "config",
  );
});

test("no real network call was ever made by these tests", () => {
  assert.equal(realCalls, 0);
});

/* ---------- the source ---------- */
const strip = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
test("no key, secret, password or token is written into the source", () => {
  for (const f of ["js/integrations/mwakete.js", "js/mwakete-core.js"]) {
    const src = strip(fs.readFileSync(path.join(__dirname, "..", f), "utf8"));
    assert.ok(
      !/(api_?key|secret|token|password)\s*[:=]\s*["'`][^"'`]{6,}/i.test(src),
      f,
    );
  }
});

test("the only address the adapter will talk to is a Mwakete script address, checked by pattern", () => {
  const src = strip(
    fs.readFileSync(
      path.join(__dirname, "../js/integrations/mwakete.js"),
      "utf8",
    ),
  );
  const urls = src.match(/https?:\/\/[^\s"'`)]+/g) || [];
  assert.deepEqual(
    urls,
    [],
    "no address is hard-coded in the adapter; it only checks the shape of the one it is given",
  );
});
