// Unit tests for the Phase A FirestoreBackend adapter (js/integrations/firestore.js).
// Dependency-free: the SDK-touching paths are exercised through an injected fake `fs`, the same
// technique tests/firebase.test.js uses. The real rules + real transaction are proven separately
// against the Firestore emulator in tests/rules/stores.test.js.
const test = require("node:test");
const assert = require("node:assert/strict");

const FB = require("../js/integrations/firestore.js");
const {
  toRecord,
  validStoreId,
  validCode,
  storeProductRecord,
  storeSaleRecord,
  unitsByProduct,
  stockAfter,
  syncProductsWith,
  syncSalesWith,
} = FB._test;

// A tiny fake of the Firestore functions the adapter uses, including runTransaction.
//  - failWith: { [docId]: code } makes setDoc / the transaction throw that code.
//  - existing: { [path]: data } seeds documents (path like "stores/s/products/p1").
function fakeFs({ failWith = {}, existing = {} } = {}) {
  const store = new Map(Object.entries(existing));
  const api = {
    store,
    doc: (_db, ...p) => p.join("/"),
    collection: (_db, ...p) => ({ __col: p.join("/") }),
    setDoc: async (ref, data) => {
      const id = ref.split("/").pop();
      if (failWith[id])
        throw Object.assign(new Error("x"), { code: failWith[id] });
      store.set(ref, data);
    },
    getDocs: async (col) => {
      const prefix = col.__col + "/";
      const docs = [];
      for (const [k, v] of store)
        if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/"))
          docs.push({ id: k.split("/").pop(), data: () => v });
      return { docs };
    },
    runTransaction: async (_db, fn) => {
      const writes = [];
      const tx = {
        get: async (ref) => ({
          exists: () => store.has(ref),
          data: () => store.get(ref),
        }),
        set: (ref, data) => writes.push(["set", ref, data]),
        update: (ref, patch) => writes.push(["update", ref, patch]),
      };
      await fn(tx);
      // simulate the rules refusing the whole transaction (e.g. a non-member)
      for (const [, ref] of writes) {
        const id = ref.split("/").pop();
        if (failWith[id])
          throw Object.assign(new Error("x"), { code: failWith[id] });
      }
      for (const [op, ref, data] of writes)
        store.set(
          ref,
          op === "set" ? data : { ...(store.get(ref) || {}), ...data },
        );
    },
  };
  return api;
}
const BASE = ["stores", "shopA"];
const pkey = (id) => "stores/shopA/products/" + id;

/* ---------- pure helpers ---------- */
test("validStoreId / validCode accept sane values and reject junk", () => {
  assert.equal(validStoreId("shop_A-1"), true);
  assert.equal(validStoreId("has space"), false);
  assert.equal(validStoreId(""), false);
  assert.equal(validStoreId("x".repeat(129)), false);
  assert.equal(validCode("invite-code-123"), true);
  assert.equal(validCode("short"), false); // < 6 chars
  assert.equal(validCode("bad code!"), false);
});

test("storeProductRecord keeps only allowed fields, clamps stock, drops margins/images", () => {
  const rec = storeProductRecord({
    id: "p1",
    name: "Water",
    price: 2.5,
    stock: -4,
    sku: "W1",
    barcode: "9310000000012",
    category: "Drinks",
    archived: true,
    updatedAt: 1700000000000,
    costPrice: 1, // must never leave the device
    image: "data:...", // must never leave the device
    prices: { retail: 3 }, // not part of the stores schema
  });
  assert.deepEqual(Object.keys(rec).sort(), [
    "archived",
    "barcode",
    "category",
    "id",
    "name",
    "price",
    "sku",
    "stock",
    "updatedAt",
  ]);
  assert.equal(rec.stock, 0); // clamped, never negative
  assert.equal("costPrice" in rec, false);
  assert.equal("image" in rec, false);
  assert.equal("prices" in rec, false);
});

test("storeSaleRecord picks only the allowed sale fields and stamps the writer's uid", () => {
  const rec = storeSaleRecord(
    {
      id: "s1",
      items: [{ productId: "p1", quantity: 2 }],
      total: 5,
      paymentMethod: "cash",
      createdAt: 1700000000000,
      currency: "AUD",
      cashierUid: "SOMEONE_ELSE", // must be ignored; the real writer is stamped
      paymentVerified: true, // not part of the stores schema
      invoice: { total: 5 }, // not part of the stores schema
      syncStatus: "pending",
    },
    "realUid",
  );
  assert.deepEqual(Object.keys(rec).sort(), [
    "cashierUid",
    "createdAt",
    "currency",
    "id",
    "items",
    "paymentMethod",
    "total",
  ]);
  assert.equal(rec.cashierUid, "realUid");
});

test("unitsByProduct sums quantities per product and ignores bad lines", () => {
  const m = unitsByProduct([
    { productId: "p1", quantity: 2 },
    { productId: "p1", quantity: 3 },
    { productId: "p2", quantity: 1 },
    { productId: "p3", quantity: 0 },
    { quantity: 5 },
    null,
  ]);
  assert.equal(m.get("p1"), 5);
  assert.equal(m.get("p2"), 1);
  assert.equal(m.has("p3"), false);
});

test("stockAfter never returns negative stock", () => {
  assert.equal(stockAfter(10, 3), 7);
  assert.equal(stockAfter(2, 5), 0);
  assert.equal(stockAfter(undefined, 1), 0);
});

/* ---------- product push ---------- */
test("syncProductsWith writes products; a permission-denied one is rejected, a transient one retried", async () => {
  const fs = fakeFs({
    failWith: { pDenied: "permission-denied", pDown: "unavailable" },
  });
  const r = await syncProductsWith(fs, {}, BASE, [
    { id: "pOk", name: "A", price: 1, stock: 5, updatedAt: 1 },
    { id: "pDenied", name: "B", price: 1, stock: 5, updatedAt: 1 },
    { id: "pDown", name: "C", price: 1, stock: 5, updatedAt: 1 },
  ]);
  assert.deepEqual(
    r.accepted.map((x) => x.id),
    ["pOk"],
  );
  assert.deepEqual(
    r.rejected.map((x) => x.id),
    ["pDenied"],
  );
  assert.equal(r.transient, 1);
  assert.equal(fs.store.has(pkey("pOk")), true);
  assert.equal(fs.store.has(pkey("pDown")), false);
});

/* ---------- transactional sale + stock decrement ---------- */
const sale = (id, items, over = {}) => ({
  id,
  items,
  total: 5,
  paymentMethod: "cash",
  createdAt: 1700000000000,
  ...over,
});

test("syncSalesWith records a sale and decrements each line's stock in the transaction", async () => {
  const fs = fakeFs({
    existing: {
      [pkey("p1")]: { id: "p1", stock: 10 },
      [pkey("p2")]: { id: "p2", stock: 5 },
    },
  });
  const r = await syncSalesWith(
    fs,
    {},
    BASE,
    [
      sale("s1", [
        { productId: "p1", quantity: 3 },
        { productId: "p2", quantity: 2 },
      ]),
    ],
    "uidA",
  );
  assert.deepEqual(r.accepted, ["s1"]);
  assert.equal(fs.store.get(pkey("p1")).stock, 7);
  assert.equal(fs.store.get(pkey("p2")).stock, 3);
  assert.equal(fs.store.get("stores/shopA/sales/s1").cashierUid, "uidA");
});

test("syncSalesWith is idempotent: a re-sent sale is confirmed but stock is not decremented twice", async () => {
  const fs = fakeFs({
    existing: {
      [pkey("p1")]: { id: "p1", stock: 10 },
      "stores/shopA/sales/s1": { id: "s1", cashierUid: "uidA" }, // already stored
    },
  });
  const r = await syncSalesWith(
    fs,
    {},
    BASE,
    [sale("s1", [{ productId: "p1", quantity: 3 }])],
    "uidA",
  );
  assert.deepEqual(r.accepted, ["s1"]);
  assert.equal(fs.store.get(pkey("p1")).stock, 10); // untouched
});

test("syncSalesWith clamps stock at zero on an oversell, and still records the sale", async () => {
  const fs = fakeFs({ existing: { [pkey("p1")]: { id: "p1", stock: 2 } } });
  const r = await syncSalesWith(
    fs,
    {},
    BASE,
    [sale("s1", [{ productId: "p1", quantity: 5 }])],
    "uidA",
  );
  assert.deepEqual(r.accepted, ["s1"]);
  assert.equal(fs.store.get(pkey("p1")).stock, 0);
  assert.equal(fs.store.has("stores/shopA/sales/s1"), true);
});

test("syncSalesWith records a sale even when a product is not yet in the cloud", async () => {
  const fs = fakeFs();
  const r = await syncSalesWith(
    fs,
    {},
    BASE,
    [sale("s1", [{ productId: "ghost", quantity: 1 }])],
    "uidA",
  );
  assert.deepEqual(r.accepted, ["s1"]);
  assert.equal(fs.store.has("stores/shopA/sales/s1"), true);
});

test("syncSalesWith reports a rules-refused sale as rejected and leaves stock untouched", async () => {
  const fs = fakeFs({
    failWith: { sBad: "permission-denied" },
    existing: { [pkey("p1")]: { id: "p1", stock: 10 } },
  });
  const r = await syncSalesWith(
    fs,
    {},
    BASE,
    [sale("sBad", [{ productId: "p1", quantity: 3 }])],
    "uidA",
  );
  assert.deepEqual(r.accepted, []);
  assert.deepEqual(
    r.rejected.map((x) => x.id),
    ["sBad"],
  );
  assert.equal(fs.store.get(pkey("p1")).stock, 10);
  assert.equal(fs.store.has("stores/shopA/sales/sBad"), false);
});
