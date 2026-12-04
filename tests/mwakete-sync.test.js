const test = require("node:test");
const assert = require("node:assert/strict");
const { createFake, URL_OK } = require("./helpers/fake-mwakete.js");
const Core = require("../js/mwakete-core.js");
const M = require("../js/integrations/mwakete.js");
const Sync = require("../js/mwakete-sync.js");

// A tiny in-memory stand-in for POSDB (all/get/put) so the queue can be run in Node.
function memdb(seed = {}) {
  const stores = {};
  const keyOf = (s) => (s === "settings" ? "key" : "id");
  const bucket = (s) => (stores[s] ||= new Map());
  for (const [s, rows] of Object.entries(seed))
    for (const r of rows) bucket(s).set(r[keyOf(s)], r);
  return {
    stores,
    all: async (s) => [...bucket(s).values()].map((r) => ({ ...r })),
    get: async (s, k) =>
      bucket(s).has(k) ? { ...bucket(s).get(k) } : undefined,
    put: async (s, v) => (bucket(s).set(v[keyOf(s)], { ...v }), v),
  };
}
const T0 = Date.parse("2026-12-04T01:00:00Z");
const product = (id, sku, extra = {}) => ({
  id,
  sku,
  name: id,
  stock: 5,
  ...extra,
});
const mkSale = (id, at, sku = "TEA-1", extra = {}) => ({
  id,
  createdAt: at,
  currency: "AUD",
  items: [{ productId: "p1", sku, name: "Tea", unitPrice: 4.5, quantity: 1 }],
  total: 4.5,
  paymentMethod: "cash",
  paymentVerified: true,
  syncStatus: "pending",
  ...extra,
});
function setup(over = {}) {
  const f = createFake();
  const clock = { t: T0 };
  f.state.now = () => clock.t;
  const link = M.create({ webAppUrl: URL_OK, fetchImpl: f.fetchImpl });
  const db = memdb({ products: [product("p1", "TEA-1")], ...over });
  const conn = {
    connectionId: f.state.connectionId,
    secret: f.state.secret,
    connectedAt: T0,
  };
  const run = (now = T0 + 1000, extra = {}) => {
    clock.t = now;
    return Sync.drain({ db, link, core: Core, conn, now: () => now, ...extra });
  };
  return { f, link, db, conn, run };
}

test("only sales made after connecting are queued: old history is never sent", async () => {
  const { db, run, f } = setup({
    sales: [mkSale("old", T0 - 5000), mkSale("new", T0 + 10)],
  });
  const r = await run();
  assert.equal(r.synced, 1);
  const rows = await db.all("mwOutbox");
  assert.deepEqual(
    rows.map((x) => x.id),
    ["sale:new"],
  );
  assert.equal(f.state.stock["TEA-1"], 9);
});

test("a sale becomes synced only after Mwakete applies it, and is never sent twice once synced", async () => {
  const { db, run, f } = setup({ sales: [mkSale("s1", T0 + 10)] });
  await run();
  assert.equal((await db.get("mwOutbox", "sale:s1")).status, "synced");
  await run(T0 + 5000);
  await run(T0 + 9000);
  assert.equal(
    f.state.calls.filter((c) => c.action === "posPush").length,
    1,
    "one request in total",
  );
  assert.equal(f.state.stock["TEA-1"], 9);
});

test("the Firebase sync status of the sale is never changed by Mwakete's queue", async () => {
  const { db, run } = setup({ sales: [mkSale("s1", T0 + 10)] });
  await run();
  assert.equal((await db.get("sales", "s1")).syncStatus, "pending");
});

test("offline: the row stays pending with the same id and a later retry time, then syncs when back", async () => {
  const { db, run, f } = setup({ sales: [mkSale("s1", T0 + 10)] });
  f.state.offline = true;
  const a = await run(T0 + 1000);
  assert.equal(a.retry, 1);
  let r = await db.get("mwOutbox", "sale:s1");
  assert.equal(r.status, "pending");
  assert.ok(r.nextAt > T0 + 1000);
  assert.equal(r.attempts, 1);
  f.state.offline = false;
  await run(T0 + 2000); // not due yet
  assert.equal((await db.get("mwOutbox", "sale:s1")).status, "pending");
  await run(r.nextAt + 1);
  r = await db.get("mwOutbox", "sale:s1");
  assert.equal(r.status, "synced");
  assert.equal(f.state.stock["TEA-1"], 9);
});

test("a lost answer is safe: the retry carries the same id and Mwakete counts it once", async () => {
  const { db, run, f, link } = setup({ sales: [mkSale("s1", T0 + 10)] });
  // Mwakete applied the sale but the answer never arrived: simulate by pushing once behind the queue's back.
  const ev = Core.saleEvent(mkSale("s1", T0 + 10), {
    p1: product("p1", "TEA-1"),
  }).event;
  await link.push(
    { connectionId: f.state.connectionId, secret: f.state.secret },
    ev,
    T0 + 500,
  );
  assert.equal(f.state.stock["TEA-1"], 9);
  await run();
  assert.equal((await db.get("mwOutbox", "sale:s1")).status, "synced");
  assert.equal(f.state.stock["TEA-1"], 9, "still counted once");
});

test("an item Mwakete cannot match waits for a person, is not retried by itself, and is sent again only after Retry", async () => {
  const { db, run, f } = setup({
    sales: [mkSale("s1", T0 + 10, "NOPE-1")],
    products: [product("p1", "NOPE-1")],
  });
  await run();
  let r = await db.get("mwOutbox", "sale:s1");
  assert.equal(r.status, "attention");
  assert.match(r.message, /could not be matched/i);
  const before = f.state.calls.length;
  await run(T0 + 9e6);
  assert.equal(f.state.calls.length, before, "no automatic retry");
  f.state.knownSkus.add("NOPE-1");
  f.state.stock["NOPE-1"] = 3;
  assert.equal(await Sync.retry(db, "sale:s1", T0 + 9e6), true);
  await run(T0 + 9e6 + 1);
  assert.equal((await db.get("mwOutbox", "sale:s1")).status, "synced");
});

test("a line with no SKU never reaches Mwakete and says why", async () => {
  const s = mkSale("s1", T0 + 10);
  s.items[0] = { productId: "p9", name: "Mystery", unitPrice: 1, quantity: 1 };
  const { db, run, f } = setup({ sales: [s] });
  await run();
  const r = await db.get("mwOutbox", "sale:s1");
  assert.equal(r.status, "attention");
  assert.match(r.message, /SKU or barcode/);
  assert.equal(f.state.calls.filter((c) => c.action === "posPush").length, 0);
});

test("wrong secret or a switched-off Mwakete never marks anything synced", async () => {
  const { db, run, f, conn } = setup({ sales: [mkSale("s1", T0 + 10)] });
  conn.secret = "wrong";
  await run();
  assert.equal((await db.get("mwOutbox", "sale:s1")).status, "rejected");
  await Sync.retry(db, "sale:s1", T0);
  conn.secret = f.state.secret;
  f.state.hubOn = false;
  await run(T0 + 5000);
  assert.equal((await db.get("mwOutbox", "sale:s1")).status, "pending");
  assert.equal(f.state.stock["TEA-1"], 10);
});

test("refunds go after sales; a refund waits for its sale and the order of sending is safe", async () => {
  const refund = {
    id: "cn1",
    saleId: "s1",
    createdAt: T0 + 20,
    total: 4.5,
    restock: true,
    items: [{ productId: "p1", sku: "TEA-1", quantity: 1, unitPrice: 4.5 }],
  };
  const { db, run, f } = setup({
    sales: [mkSale("s1", T0 + 10)],
    refunds: [refund],
  });
  await run();
  assert.equal((await db.get("mwOutbox", "sale:s1")).status, "synced");
  assert.equal((await db.get("mwOutbox", "refund:cn1")).status, "synced");
  assert.equal(f.state.stock["TEA-1"], 10, "sold one, restocked one");
});

test("many failures end in attention, not an endless loop", async () => {
  const { db, run, f } = setup({ sales: [mkSale("s1", T0 + 10)] });
  f.state.down = true;
  let now = T0 + 1000;
  for (let i = 0; i < 14; i++) {
    await run(now, { maxAttempts: 4 });
    const r = await db.get("mwOutbox", "sale:s1");
    now = Math.max(now + 1, r.nextAt + 1);
  }
  const r = await db.get("mwOutbox", "sale:s1");
  assert.equal(r.status, "attention");
  assert.match(r.message, /Retry/);
});

test("two drains at once do not both send", async () => {
  const { run, f } = setup({ sales: [mkSale("s1", T0 + 10)] });
  const [a, b] = await Promise.all([run(), run()]);
  assert.ok(a.busy || b.busy);
  assert.equal(f.state.calls.filter((c) => c.action === "posPush").length, 1);
});

test("not connected means nothing is queued or sent", async () => {
  const { db, f, link } = setup({ sales: [mkSale("s1", T0 + 10)] });
  const r = await Sync.drain({
    db,
    link,
    core: Core,
    conn: null,
    now: () => T0 + 1000,
  });
  assert.deepEqual(r, {
    sent: 0,
    synced: 0,
    attention: 0,
    rejected: 0,
    retry: 0,
  });
  assert.equal(f.state.calls.length, 0);
  assert.deepEqual(await db.all("mwOutbox"), []);
});

test("refresh reads products and orders only, matches by exact SKU, and changes nothing in the POS", async () => {
  const { db, f, link } = setup();
  const { token } = await link.signIn("seller@example.test", "right-password");
  const before = JSON.stringify(await db.all("products"));
  const r = await Sync.refresh({ db, link, core: Core, token, now: () => T0 });
  assert.deepEqual(r, { matched: 1, unmatched: 1, orders: 1 });
  assert.equal(
    JSON.stringify(await db.all("products")),
    before,
    "POS products and stock untouched",
  );
  const cat = await db.get("settings", "mwCatalogue");
  assert.equal(cat.matched[0].posProductId, "p1");
  const ord = await db.get("settings", "mwOrders");
  assert.ok(!JSON.stringify(ord).match(/Ana|ana@example|Betio/));
  const writes = f.state.calls
    .map((c) => c.action)
    .filter((a) => /^(create|update|delete|posPush)/.test(a));
  assert.deepEqual(writes, []);
});

test("a backup never carries the Mwakete sign-in, secret, catalogue, orders or outbox", () => {
  const Backup = require("../js/backup.js");
  const data = {
    settings: [
      { key: "mwConnection", value: { token: "t", secret: "s3cret" } },
      { key: "mwCatalogue", matched: [] },
      { key: "mwOrders", orders: [] },
      { key: "businessName", value: "Shop" },
    ],
    mwOutbox: [{ id: "sale:1" }],
  };
  const out = Backup.build(data, 1);
  const text = JSON.stringify(out);
  assert.ok(!text.includes("s3cret") && !text.includes("mwOutbox"));
  assert.deepEqual(
    out.stores.settings.map((r) => r.key),
    ["businessName"],
  );
  assert.ok(!("mwOutbox" in Backup.STORES));
});

test("summary counts each state", () => {
  assert.deepEqual(
    Sync.summary([
      { status: "pending" },
      { status: "synced" },
      { status: "synced" },
      { status: "attention" },
      { status: "rejected" },
    ]),
    { pending: 1, synced: 2, attention: 1, rejected: 1 },
  );
});
