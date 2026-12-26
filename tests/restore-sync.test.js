// After a restore every record is sent again. What the cloud already has must be confirmed, not refused. [POS-162]
const test = require("node:test");
const assert = require("node:assert/strict");

global.FIREBASE_CONFIG = require("../js/integrations/firebase-config.js");
const { syncWith } = require("../js/integrations/firebase.js")._test;

// A cloud with the real rule for the ledger: a stored record is only accepted again, unchanged, from its own writer.
function cloud(stored = {}, { canRead = true, readError = null } = {}) {
  const docs = new Map(Object.entries(stored));
  const denied = () =>
    Object.assign(new Error("denied"), { code: "permission-denied" });
  const same = (a, b) => {
    try {
      assert.deepEqual(a, b);
      return true;
    } catch {
      return false;
    }
  };
  return {
    docs,
    doc: (_, ...p) => p.join("/"),
    collection: (_, ...p) => p.join("/"),
    where: () => null,
    query: (c) => c,
    getDocs: async () => ({ docs: [] }),
    getDoc: async (k) => {
      if (readError) throw readError;
      if (!canRead) throw denied();
      return { exists: () => docs.has(k), data: () => docs.get(k) };
    },
    setDoc: async (k, v) => {
      if (docs.has(k) && !same(docs.get(k), v)) throw denied();
      docs.set(k, v);
    },
  };
}
const sale = {
  id: "s1",
  createdAt: 1,
  total: 5,
  paymentMethod: "cash",
  syncStatus: "pending",
  items: [{ productId: "p", name: "Tea", unitPrice: 2.5, quantity: 2 }],
};
const KEY = "businesses/OWNER/sales/s1";
const byCashier = {
  // another order of fields, as Firestore may return them
  staffUid: "CASHIER",
  items: [{ quantity: 2, unitPrice: 2.5, name: "Tea", productId: "p" }],
  syncStatus: "pending",
  paymentMethod: "cash",
  total: 5,
  createdAt: 1,
  id: "s1",
};

test("the owner restores a cashier's sale: already there, so confirmed and left as it was", async () => {
  const c = cloud({ [KEY]: byCashier });
  const r = await syncWith(c, {}, "OWNER", { transactions: [sale] });
  assert.deepEqual([r.acceptedIds, r.rejected], [["s1"], []]);
  assert.equal(c.docs.get(KEY).staffUid, "CASHIER");
});

test("a sale already passed on to the store is the same sale", async () => {
  const c = cloud();
  await syncWith(c, {}, "OWNER", { transactions: [sale] });
  const later = { ...sale, mwaketePushedAt: 9, mwaketePushedUnits: true };
  const r = await syncWith(c, {}, "OWNER", { transactions: [later] });
  assert.deepEqual([r.acceptedIds, r.rejected], [["s1"], []]);
  assert.equal("mwaketePushedAt" in c.docs.get(KEY), false);
});

test("a different sale under the same id is still refused", async () => {
  const c = cloud({ [KEY]: byCashier });
  const r = await syncWith(c, {}, "OWNER", {
    transactions: [{ ...sale, total: 500 }],
  });
  assert.deepEqual([r.acceptedIds, r.rejected.length], [[], 1]);
  assert.equal(c.docs.get(KEY).total, 5);
});

test("someone who may not read the stored record is refused, as before", async () => {
  const c = cloud({ [KEY]: byCashier }, { canRead: false });
  const r = await syncWith(c, {}, "OWNER", { transactions: [sale] });
  assert.equal(r.rejected.length, 1);
});

test("a connection lost while looking leaves the record waiting, not refused", async () => {
  const c = cloud({ [KEY]: byCashier }, { readError: new Error("offline") });
  const r = await syncWith(c, {}, "OWNER", {
    transactions: [sale, { ...sale, id: "s2" }],
  });
  assert.deepEqual([r.acceptedIds, r.rejected], [["s2"], []]);
});

test("the same for payments and the other records", async () => {
  const refund = { id: "r1", saleId: "s1", total: 5, createdAt: 2 };
  const pay = { id: "y1", customerId: "c1", amount: 5, createdAt: 2 };
  const c = cloud({
    "businesses/OWNER/refunds/r1": { ...refund, staffUid: "CASHIER" },
    "businesses/OWNER/payments/y1": { ...pay, staffUid: "CASHIER" },
  });
  const r = await syncWith(c, {}, "OWNER", {
    payments: [{ ...pay, syncStatus: "pending" }],
    extra: { refunds: [{ ...refund, syncStatus: "pending", mwaketePushedAt: 3 }] },
  });
  assert.deepEqual(
    [r.acceptedPaymentIds, r.acceptedExtra.refunds, r.rejected],
    [["y1"], ["r1"], []],
  );
});
