/* The real Phase A adapter (js/integrations/firestore.js) writing to the emulator under the real
 * rules, as each role. A rules-only test can pass while the adapter's own reads are refused: a sale
 * is written in a transaction that first READS the sale, which does not exist yet. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  initializeTestEnvironment,
  assertFails,
} = require("@firebase/rules-unit-testing");
const fsMod = require("firebase/firestore");
const FirestoreBackend = require("../../js/integrations/firestore.js");
const { syncSalesWith } = FirestoreBackend._test;
const { doc, getDoc, setDoc } = fsMod;

const BASE = ["stores", "storeA"];
let env;
const db = (uid) =>
  env
    .authenticatedContext(uid, {
      email_verified: true,
      email: uid + "@example.com",
    })
    .firestore();
const sale = (id, quantity = 2) => ({
  id,
  items: [{ productId: "p1", name: "Water", unitPrice: 2.5, quantity }],
  total: 2.5 * quantity,
  paymentMethod: "cash",
  createdAt: 1700000000000,
  currency: "AUD",
});
const push = (uid, sales) => syncSalesWith(fsMod, db(uid), BASE, sales, uid);
const stock = async () =>
  (await getDoc(doc(db("ownerA"), ...BASE, "products", "p1"))).data().stock;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-mwakete-stores-adapter",
    firestore: {
      rules: fs.readFileSync(
        path.join(__dirname, "../../firestore.rules"),
        "utf8",
      ),
    },
  });
});
test.after(async () => env.cleanup());
test.beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, ...BASE), {
      name: "Vendor A",
      ownerUid: "ownerA",
      createdAt: 1700000000000,
      inviteCode: "invowner-a-0001",
    });
    for (const [uid, role] of [
      ["ownerA", "owner"],
      ["managerA", "manager"],
      ["cashierA", "cashier"],
      ["cashierB", "cashier"],
    ])
      await setDoc(doc(d, ...BASE, "members", uid), {
        uid,
        role,
        active: true,
        createdAt: 1700000000000,
      });
    await setDoc(doc(d, ...BASE, "products", "p1"), {
      id: "p1",
      name: "Water",
      price: 2.5,
      stock: 10,
      updatedAt: 1700000000000,
    });
  });
});

for (const uid of ["ownerA", "managerA", "cashierA"])
  test(`adapter: ${uid} syncs a new sale, stock drops once, and a re-send is confirmed without dropping it again`, async () => {
    const first = await push(uid, [sale("s1")]);
    assert.deepEqual(first.rejected, []);
    assert.deepEqual(first.accepted, ["s1"]);
    assert.equal(await stock(), 8);
    const again = await push(uid, [sale("s1")]);
    assert.deepEqual(again.accepted, ["s1"]);
    assert.equal(await stock(), 8);
  });

test("adapter: a non-member cannot sync a sale, nor look up whether a sale id exists", async () => {
  const res = await push("stranger", [sale("s1")]);
  assert.deepEqual(res.accepted, []);
  assert.equal(res.rejected.length, 1);
  await assertFails(getDoc(doc(db("stranger"), ...BASE, "sales", "nope")));
  assert.equal(await stock(), 10);
});

test("adapter: a cashier cannot read or take over a sale another cashier rang up", async () => {
  await env.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), ...BASE, "sales", "s1"), {
      ...sale("s1"),
      cashierUid: "cashierA",
    }),
  );
  await assertFails(getDoc(doc(db("cashierB"), ...BASE, "sales", "s1")));
  const res = await push("cashierB", [sale("s1", 5)]);
  assert.deepEqual(res.accepted, []);
  assert.equal(await stock(), 10);
});
