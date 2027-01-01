const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../js/backup.js");

const data = () => ({
  products: [{ id: "p1", name: "Tea", price: 2.5, stock: 4 }],
  sales: [
    {
      id: "s1",
      createdAt: 5,
      total: 5,
      items: [{ name: "Tea" }],
      syncStatus: "pending",
    },
  ],
  customers: [{ id: "c1", name: "Trade Co", phone: "123" }],
  payments: [{ id: "pay1", customerId: "c1", amount: 5, createdAt: 6 }],
  refunds: [{ id: "r1", saleId: "s1", total: 1, createdAt: 7 }],
  settings: [
    { key: "businessName", value: "Corner Shop" },
    { key: "deviceCode", value: "AB12" },
    { key: "invoiceSeq", value: 9 },
    { key: "cloudBusiness", value: { uid: "u", businessId: "b" } },
    { key: "cartDraft", value: [] },
    { key: "registerOpen", value: { id: "x" } },
    { key: "errorLog", value: [] },
  ],
});

test("a backup holds every record kind and leaves out device-specific settings", () => {
  const b = B.build(data(), 1234);
  assert.deepEqual([b.app, b.format, b.exportedAt], ["mwakete-pos", 1, 1234]);
  assert.deepEqual(b.counts, {
    products: 1,
    sales: 1,
    customers: 1,
    priceLists: 0,
    payments: 1,
    refunds: 1,
    registers: 0,
    stockMoves: 0,
    suppliers: 0,
    purchaseOrders: 0,
    quotes: 0,
    settings: 1,
  });
  assert.deepEqual(
    b.stores.settings.map((s) => s.key),
    ["businessName"],
  );
});

test("a backup survives being written to a file and read back unchanged", () => {
  const original = data();
  const r = B.parse(JSON.stringify(B.build(original)));
  assert.equal(r.ok, true);
  assert.deepEqual(r.stores.products, original.products);
  assert.deepEqual(r.stores.sales, original.sales);
  assert.deepEqual(r.stores.customers, original.customers);
  assert.deepEqual(r.stores.settings, [
    { key: "businessName", value: "Corner Shop" },
  ]);
  assert.deepEqual(r.skipped, []);
  assert.match(
    B.summary(r.counts),
    /1 products, 1 sales, 1 customers, 1 payments, 1 credit notes, 1 settings/,
  );
});

test("device-specific settings are never restored, even if a file contains them", () => {
  const doc = {
    app: "mwakete-pos",
    format: 1,
    exportedAt: 1,
    stores: {
      settings: [
        { key: "deviceCode", value: "ZZZZ" },
        { key: "invoiceSeq", value: 1 },
        { key: "cloudBusiness", value: {} },
        { key: "taxRate", value: 12.5 },
      ],
    },
  };
  const r = B.parse(JSON.stringify(doc));
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.stores.settings.map((s) => s.key),
    ["taxRate"],
  );
});

test("a crafted file cannot redirect syncing, delete cloud products, fake balances or plant unsafe records", () => {
  const doc = {
    app: "mwakete-pos",
    format: 1,
    exportedAt: 1,
    stores: {
      settings: [
        {
          key: "apiUrl",
          value: "https://script.google.com/macros/s/evil/exec",
        },
        { key: "productTombstones", value: [{ id: "p1", at: 1 }] },
        { key: "balances", value: { c1: { amount: -1e6 } } },
        { key: "businessName", value: "Shop\r\nBcc: x@y.com" },
        { key: "currency", value: "AUD" },
      ],
      products: [
        { id: 'x"><a href=//evil>', name: "Bad id", price: 1 },
        { id: "good-1", name: "Good", price: 1 },
      ],
      customers: [{ id: "<img src=x>", name: "Bad customer" }],
      sales: [
        { id: "s1", createdAt: 1, total: 1, items: [], syncStatus: "synced" },
        {
          id: "s2",
          createdAt: 1,
          total: 1,
          items: [],
          syncStatus: "confirmed-by-server",
        },
        { id: "s3", createdAt: 1, total: 1, items: [], syncStatus: { a: 1 } },
      ],
    },
  };
  const r = B.parse(JSON.stringify(doc));
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.stores.settings.map((s) => s.key),
    ["currency"],
  );
  assert.deepEqual(
    r.stores.products.map((p) => p.id),
    ["good-1"],
  );
  assert.deepEqual(r.stores.customers, []);
  assert.deepEqual(
    r.stores.sales.map((s) => s.id),
    ["s1"],
  );
  assert.ok(r.skipped.some((s) => /unsafe characters/.test(s.reason)));
  assert.ok(r.skipped.some((s) => /unknown sync state/.test(s.reason)));
  assert.ok(r.skipped.some((s) => /unsafe value/.test(s.reason)));
});

test("files that are not a backup of this app are refused with a plain message", () => {
  assert.match(B.parse("").error, /empty/);
  assert.match(B.parse("{not json").error, /could not be read/);
  assert.match(B.parse("[1,2]").error, /not a Mwakete POS backup/);
  assert.match(
    B.parse('{"app":"other","format":1,"stores":{}}').error,
    /not a Mwakete POS backup/,
  );
  assert.match(
    B.parse('{"app":"mwakete-pos","format":2,"stores":{}}').error,
    /different version/,
  );
  assert.match(B.parse('{"app":"mwakete-pos","format":1}').error, /no data/);
  assert.match(
    B.parse('{"app":"mwakete-pos","format":1,"stores":{"products":[]}}').error,
    /no records/,
  );
  assert.match(B.parse("x".repeat(60_000_001)).error, /too big/);
  assert.equal(
    B.parse("﻿" + JSON.stringify(B.build(data()))).ok,
    true,
    "a BOM is fine",
  );
});

test("bad records are skipped and listed; good ones in the same file are kept", () => {
  const doc = {
    app: "mwakete-pos",
    format: 1,
    stores: {
      products: [
        { id: "ok", name: "Tea", price: 1 },
        { id: "bad1", name: "x", price: "free" },
        { id: "bad2", name: "x", price: -1 },
        { name: "no id", price: 1 },
        "junk",
        null,
        [],
        { id: "bad3", name: "x", price: 1, stock: "many" },
      ],
      sales: [
        { id: "s", createdAt: 1, total: 1, items: [] },
        { id: "s2", createdAt: "yesterday", total: 1, items: [] },
        { id: "s3", createdAt: 1, total: NaN, items: [] },
      ],
    },
  };
  const r = B.parse(JSON.stringify(doc));
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.stores.products.map((p) => p.id),
    ["ok"],
  );
  assert.deepEqual(
    r.stores.sales.map((p) => p.id),
    ["s"],
  );
  assert.equal(r.skipped.length, 9);
  assert.ok(
    r.skipped.some(
      (s) =>
        s.store === "products" &&
        s.key === "bad1" &&
        /valid product/.test(s.reason),
    ),
  );
  assert.ok(r.skipped.some((s) => /no valid id/.test(s.reason)));
});

test("a key that is too long, or a __proto__ field, is refused", () => {
  const doc =
    '{"app":"mwakete-pos","format":1,"stores":{"customers":[{"id":"' +
    "k".repeat(201) +
    '","name":"x"},{"id":"c","name":"y","__proto__":{"admin":true}},{"id":"ok","name":"z"}]}}';
  const r = B.parse(doc);
  assert.deepEqual(
    r.stores.customers.map((c) => c.id),
    ["ok"],
  );
  assert.equal(r.skipped.length, 2);
});

test("unknown record kinds are ignored, not written", () => {
  const doc = {
    app: "mwakete-pos",
    format: 1,
    stores: {
      products: [{ id: "p", name: "T", price: 1 }],
      passwords: [{ id: "x" }],
      __proto__: [],
    },
  };
  const r = B.parse(JSON.stringify(doc));
  assert.deepEqual(Object.keys(r.stores), ["products"]);
  assert.deepEqual(r.ignoredStores, ["passwords"]);
});

test("the list of skipped records is capped so a huge bad file cannot flood the screen", () => {
  const bad = Array.from({ length: 500 }, (_, i) => ({
    id: "p" + i,
    name: "x",
    price: "bad",
  }));
  const r = B.parse(
    JSON.stringify({
      app: "mwakete-pos",
      format: 1,
      stores: { products: [...bad, { id: "ok", name: "T", price: 1 }] },
    }),
  );
  assert.equal(r.skipped.length, 20);
  assert.equal(r.skipped.skipped, 480);
  assert.equal(r.stores.products.length, 1);
});

test("restoring an old file keeps a newer product or customer already on the device", () => {
  const now = { id: "p1", price: 3, updatedAt: 2000 };
  const old = { id: "p1", price: 2, updatedAt: 1000 };
  assert.equal(B.keepExisting("products", now, old), true);
  assert.equal(B.keepExisting("customers", now, old), true);
  assert.equal(B.keepExisting("products", old, now), false);
  assert.equal(B.keepExisting("products", null, old), false);
  assert.equal(B.keepExisting("products", now, { id: "p1" }), true);
  // Same version: sales since the backup lowered the stock here without making a new version.
  assert.equal(
    B.keepExisting(
      "products",
      { ...now, stock: 3 },
      { ...now, stock: 8 },
    ),
    true,
  );
  for (const s of ["suppliers", "purchaseOrders", "quotes"]) {
    assert.equal(B.keepExisting(s, now, old), true, s);
    assert.equal(B.keepExisting(s, old, now), false, s);
  }
  // A sale never changes: the one here knows whether the cloud has it.
  for (const s of ["sales", "payments", "refunds", "registers", "stockMoves"]) {
    assert.equal(B.keepExisting(s, { id: "x" }, { id: "x" }), true, s);
    assert.equal(B.keepExisting(s, undefined, { id: "x" }), false, s);
  }
  assert.equal(B.keepExisting("settings", now, old), false);
});

test("damaged purchase orders, quotes, suppliers and price lists are left out; good ones are not", () => {
  const good = {
    purchaseOrders: { id: "a", items: [{ name: "Tea" }], createdAt: 5 },
    quotes: { id: "a", items: [], createdAt: 5 },
    suppliers: { id: "a", name: "Supplier" },
    priceLists: { id: "a", name: "Trade" },
  };
  for (const [store, r] of Object.entries(good)) {
    assert.equal(B.problem(store, r), "", store);
    assert.match(B.problem(store, { id: "a" }), /is not a valid/, store);
  }
  for (const items of ["x", [null], [5], undefined])
    assert.match(
      B.problem("quotes", { id: "a", items, createdAt: 5 }),
      /is not a valid quote/,
    );
});
