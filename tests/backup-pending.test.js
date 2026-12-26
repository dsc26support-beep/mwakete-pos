// Restoring a backup must never leave a record looking confirmed by the cloud. [POS-162, rule: synced only when the server confirms]
const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../js/backup.js");

const sale = (id, over = {}) => ({
  id,
  createdAt: 1,
  total: 5,
  items: [],
  ...over,
});
const docOf = (stores) =>
  JSON.stringify({ app: "mwakete-pos", format: B.FORMAT, stores });

test("synced and rejected records come back as pending, with the old error removed", () => {
  const r = B.parse(
    docOf({
      sales: [
        sale("a", { syncStatus: "synced" }),
        sale("b", { syncStatus: "rejected", syncError: "Ledger not enabled" }),
        sale("c", { syncStatus: "pending" }),
      ],
    }),
  );
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.stores.sales.map((s) => [s.id, s.syncStatus, "syncError" in s]),
    [
      ["a", "pending", false],
      ["b", "pending", false],
      ["c", "pending", false],
    ],
  );
});

test("everything else in the record is kept exactly", () => {
  const original = sale("a", {
    syncStatus: "synced",
    receiptNo: "R-ABC123-0001",
    items: [{ productId: "p1", name: "Tea", unitPrice: 2.5, quantity: 2 }],
    paymentMethod: "cash",
  });
  const r = B.parse(docOf({ sales: [original] }));
  const { syncStatus, ...kept } = r.stores.sales[0];
  const { syncStatus: _drop, ...expected } = original;
  assert.equal(syncStatus, "pending");
  assert.deepEqual(kept, expected);
});

test("records with no sync state are left alone, and other stores are unaffected", () => {
  const r = B.parse(
    docOf({
      products: [{ id: "p1", name: "Tea", price: 2.5 }],
      sales: [sale("a")],
    }),
  );
  assert.deepEqual(r.stores.products, [{ id: "p1", name: "Tea", price: 2.5 }]);
  assert.equal("syncStatus" in r.stores.sales[0], false);
});

test("payments and other synced kinds are reset too", () => {
  const r = B.parse(
    docOf({
      payments: [
        {
          id: "p1",
          customerId: "c1",
          amount: 5,
          createdAt: 1,
          syncStatus: "synced",
        },
      ],
    }),
  );
  assert.equal(r.ok, true);
  assert.equal(r.stores.payments[0].syncStatus, "pending");
});

test("an unknown sync state is still refused, not quietly turned into pending", () => {
  const r = B.parse(
    docOf({
      sales: [
        sale("ok", { syncStatus: "synced" }),
        sale("bad", { syncStatus: "confirmed-by-server" }),
      ],
    }),
  );
  assert.deepEqual(
    r.stores.sales.map((s) => s.id),
    ["ok"],
  );
  assert.ok(r.skipped.some((s) => /unknown sync state/.test(s.reason)));
});

test("a restored product is not taken for one the owner deleted", () => {
  global.FIREBASE_CONFIG = require("../js/integrations/firebase-config.js");
  const { mergeProducts, isDirty } =
    require("../js/integrations/firebase.js")._test;
  const p = { id: "p1", name: "Tea", price: 2, updatedAt: 5, cloudSyncedAt: 5 };
  assert.deepEqual(mergeProducts([p], []).removes, ["p1"], "what happened");
  const back = B.parse(docOf({ products: [p] })).stores.products[0];
  assert.deepEqual(mergeProducts([back], []).removes, []);
  assert.equal(isDirty(back), true, "the owner's next sync sends it");
});
