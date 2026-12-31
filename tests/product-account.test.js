/* A till never loses products by signing in to another cloud account (ProductAccount and applyCloud in js/sync.js),
 * and the central stores pilot cannot be switched on. The real sync code on an in-memory till and cloud. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { fakeFs } = require("./helpers/fakefs.js");

global.FIREBASE_CONFIG = require("../js/integrations/firebase-config.js");
global.InvoiceCore = require("../js/invoices.js");
const FB = require("../js/integrations/firebase.js");
const src = fs.readFileSync(path.join(__dirname, "../js/sync.js"), "utf8");

function till() {
  const db = {};
  const at = (s) => (db[s] = db[s] || new Map());
  const key = (s, r) => (s === "settings" ? r.key : r.id);
  const POSDB = {
    all: async (s) => [...at(s).values()],
    get: async (s, k) => at(s).get(k),
    put: async (s, r) => void at(s).set(key(s, r), r),
    remove: async (s, k) => void at(s).delete(k),
    update: async (s, k, fn) => {
      const n = at(s).has(k) ? fn(at(s).get(k)) : null;
      if (n) at(s).set(k, n);
      return n;
    },
    saveProduct: async (_b, a) => void at("products").set(a.id, a),
  };
  const f = fakeFs();
  const acc = { id: "A", role: "owner", during: null };
  const cloud = {
    isSignedIn: () => true,
    role: () => acc.role,
    businessId: () => acc.id,
    isDirty: FB.isDirty,
    mergeProducts: FB.mergeProducts,
    sync: async (payload) => {
      const r = await FB._test.syncWith(f, {}, acc.id, payload, {
        businessId: acc.id,
        role: acc.role,
      });
      if (acc.during) acc.id = acc.during;
      return r;
    },
  };
  const ctx = {
    POSDB,
    FirebaseBackend: cloud,
    InvoiceCore: global.InvoiceCore,
    setTimeout: () => 0,
    clearTimeout: () => {},
    window: {},
    document: { getElementById: () => null },
    navigator: {},
  };
  vm.runInNewContext(
    src + ";this.S = POSSynchroniser; this.P = ProductAccount;",
    ctx,
  );
  const add = (id, over) =>
    POSDB.put("products", { id, name: id, price: 5, stock: 10, updatedAt: 100, costPrice: 3, ...over });
  return {
    POSDB,
    acc,
    f,
    add,
    sync: () => ctx.S.run(),
    choose: (keep) => ctx.P.choose(cloud, keep),
    ids: async () => (await POSDB.all("products")).map((p) => p.id).sort().join(),
    held: async () => (await POSDB.get("settings", "productsHeld"))?.value,
    cloudIds: (a) =>
      [...f.store.keys()]
        .filter((k) => k.startsWith("businesses/" + a + "/products/"))
        .map((k) => k.split("/").pop())
        .sort()
        .join(),
  };
}
const ready = async () => {
  const t = till();
  await t.add("socks");
  await t.add("rice");
  await t.sync();
  assert.equal(t.cloudIds("A"), "rice,socks");
  return t;
};

test("signing in to another, empty account removes nothing and sends nothing", async () => {
  const t = await ready();
  await t.add("rice", { price: 6, updatedAt: 200, cloudSyncedAt: 100 }); // an edit account A has not heard of
  t.acc.id = "B";
  await t.sync();
  await t.sync();
  assert.equal(await t.ids(), "rice,socks");
  assert.equal(t.cloudIds("B"), "");
  assert.deepEqual({ ...(await t.held()) }, { id: "businesses/B", count: 2 });
  assert.equal((await t.POSDB.get("products", "socks")).costPrice, 3);
});

test("the same when the other account has products of its own", async () => {
  const t = await ready();
  await t.f.setDoc("businesses/B/products/tea", { id: "tea", name: "tea", price: 1, stock: 1, updatedAt: 5 });
  t.acc.id = "B";
  await t.sync();
  assert.equal(await t.ids(), "rice,socks");
  assert.equal((await t.held()).count, 2);
});

test("sales go on syncing while the choice is open", async () => {
  const t = await ready();
  t.acc.id = "B";
  await t.POSDB.put("sales", { id: "s1", createdAt: 1, total: 5, paymentMethod: "cash", items: [], syncStatus: "pending" });
  await t.sync();
  assert.equal((await t.POSDB.get("sales", "s1")).syncStatus, "synced");
});

test("back in the first account everything goes on as before", async () => {
  const t = await ready();
  t.acc.id = "B";
  await t.sync();
  t.acc.id = "A";
  await t.add("rice", { price: 7, updatedAt: 300, cloudSyncedAt: 100 });
  await t.sync();
  assert.equal(await t.held(), undefined);
  assert.equal(t.f.store.get("businesses/A/products/rice").price, 7);
  assert.equal(await t.ids(), "rice,socks");
});

test("keep: the products are added to the new account, next to its own", async () => {
  const t = await ready();
  await t.f.setDoc("businesses/B/products/tea", { id: "tea", name: "tea", price: 1, stock: 1, updatedAt: 5 });
  await t.POSDB.put("settings", { key: "productTombstones", value: [{ id: "tea" }] }); // a removal meant for A
  t.acc.id = "B";
  await t.sync();
  assert.equal(await t.choose(true), 2);
  await t.sync();
  assert.equal(await t.ids(), "rice,socks,tea");
  assert.equal(t.cloudIds("B"), "rice,socks,tea");
  assert.equal(await t.held(), undefined);
  assert.equal((await t.POSDB.get("products", "socks")).costPrice, 3);
});

test("remove: only the other account's products go; one never sent stays", async () => {
  const t = await ready();
  await t.f.setDoc("businesses/B/products/tea", { id: "tea", name: "tea", price: 1, stock: 1, updatedAt: 5 });
  await t.add("new");
  t.acc.id = "B";
  await t.sync();
  assert.equal(await t.choose(false), 2);
  await t.sync();
  assert.equal(await t.ids(), "new,tea");
  assert.equal(t.cloudIds("A"), "rice,socks", "account A keeps its list");
});

test("a choice made after signing in elsewhere again does nothing", async () => {
  const t = await ready();
  t.acc.id = "B";
  await t.sync();
  t.acc.id = "C";
  assert.equal(await t.choose(false), 0);
  assert.equal(await t.ids(), "rice,socks");
});

test("a product removed by the owner on another till still goes, also the last one", async () => {
  const t = await ready();
  t.f.store.delete("businesses/A/products/rice");
  await t.sync();
  assert.equal(await t.ids(), "socks");
  t.f.store.delete("businesses/A/products/socks");
  await t.sync();
  assert.equal(await t.ids(), "");
});

test("a till from before v70: its own account is recognised, and waiting edits are sent", async () => {
  const t = await ready();
  await t.POSDB.remove("settings", "productsAccount");
  await t.add("rice", { price: 8, updatedAt: 200, cloudSyncedAt: 100 });
  await t.sync();
  await t.sync();
  assert.equal(await t.held(), undefined);
  assert.equal(t.f.store.get("businesses/A/products/rice").price, 8);
});

test("a till from before v70 that is already in another account: held, nothing sent", async () => {
  const t = await ready();
  await t.POSDB.remove("settings", "productsAccount");
  await t.add("rice", { price: 8, updatedAt: 200, cloudSyncedAt: 100 });
  t.acc.id = "B";
  await t.sync();
  assert.equal(await t.ids(), "rice,socks");
  assert.equal(t.cloudIds("B"), "");
  assert.equal((await t.held()).count, 2);
});

test("a staff till that joins another business keeps its products too", async () => {
  const t = await ready();
  Object.assign(t.acc, { id: "B", role: "cashier" });
  await t.sync();
  assert.equal(await t.ids(), "rice,socks");
});

test("signed in to another account while the sync was running: that answer changes no products", async () => {
  const t = await ready();
  t.f.store.delete("businesses/A/products/rice");
  t.acc.during = "B";
  await t.sync();
  assert.equal(await t.ids(), "rice,socks");
});

test("the central stores pilot is locked, also on a till where it was switched on", async () => {
  global.POSDB = {
    get: async (_s, k) => ({ value: k === "firestoreBackend" ? true : "shop1" }),
    put: async () => assert.fail("nothing is saved"),
  };
  const P = require("../js/integrations/firestore.js");
  await assert.rejects(P.enablePilot("shop1"), /pilot is locked/);
  await assert.rejects(P.claimInvite("invite-code-1"), /pilot is locked/);
  assert.equal(await P.isActive(), false);
  assert.deepEqual(await P.sync({}), { configured: false });
  delete global.POSDB;
});
