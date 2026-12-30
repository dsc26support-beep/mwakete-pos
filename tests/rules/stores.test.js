// Firestore security-rules tests for the Phase A central multi-tenant stores model
// (stores/** + invites/**). Rules are the WHOLE security boundary in Phase A, so these
// prove: tenant isolation (vendor A cannot touch vendor B), invite-gated onboarding,
// owner-seizure resistance, append-only sales, member-only stock writes, admin read-all
// (no blanket write), and — end to end against the emulator — invite onboarding and a
// transactional stock decrement.
//
// Run from tests/rules with `npm test` (starts the Firestore emulator). Uses its own
// projectId so it never races the /businesses tests in rules.test.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require("@firebase/rules-unit-testing");
const {
  doc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  updateDoc,
  collection,
  query,
  where,
  runTransaction,
} = require("firebase/firestore");

const A = "vendorA"; // owner of store A
const B = "vendorB"; // owner of store B (the other tenant)
const CASHIER = "cashierX"; // joins store A as staff
const MANAGER = "managerM"; // joins store A as a manager
const STRANGER = "strangerZ";
const ADMIN_EMAIL = "admin@mwakete.com";

const STORE_A = "storeA";
const STORE_B = "storeB";
const INV_OWNER_A = "invowner-a-0001";
const INV_OWNER_B = "invowner-b-0001";
const INV_STAFF_A = "invstaff-a-0001";

let env;

// db(uid) → verified user uid@example.com. opts: {verified, email, admin}. db(null) → anonymous.
const db = (uid, opts = {}) =>
  uid
    ? env
        .authenticatedContext(uid, {
          email_verified: opts.verified !== false,
          email: opts.email || uid + "@example.com",
          ...(opts.admin ? { admin: true } : {}),
        })
        .firestore()
    : env.unauthenticatedContext().firestore();
const admin = () => db("adminU", { email: ADMIN_EMAIL });
const adminByClaim = () =>
  db("adminClaimU", { email: "ops@example.com", admin: true });

const ownerInvite = (over = {}) => ({
  kind: "owner",
  storeId: STORE_A,
  role: "owner",
  active: true,
  createdAt: 1700000000000,
  ...over,
});
const staffInvite = (over = {}) => ({
  kind: "staff",
  storeId: STORE_A,
  role: "cashier",
  active: true,
  createdAt: 1700000000000,
  ...over,
});
const store = (over = {}) => ({
  name: "Vendor A",
  ownerUid: A,
  createdAt: 1700000000000,
  inviteCode: INV_OWNER_A,
  currency: "AUD",
  ...over,
});
const member = (uid, over = {}) => ({
  uid,
  role: "owner",
  active: true,
  createdAt: 1700000000000,
  ...over,
});
const product = (id, over = {}) => ({
  id,
  name: "Water",
  price: 2.5,
  stock: 10,
  sku: "W1",
  updatedAt: 1700000000000,
  ...over,
});
const sale = (id, by, over = {}) => ({
  id,
  items: [{ productId: "p1", name: "Water", unitPrice: 2.5, quantity: 2 }],
  total: 5,
  paymentMethod: "cash",
  createdAt: 1700000000000,
  cashierUid: by,
  currency: "AUD",
  ...over,
});

// Seed, bypassing the rules, with whatever the scenario needs.
async function seed(fn) {
  await env.withSecurityRulesDisabled(async (ctx) => fn(ctx.firestore()));
}
// A ready store A: owner invite, the store doc, its owner membership.
async function seedStoreA(extra) {
  await seed(async (d) => {
    await setDoc(doc(d, "invites", INV_OWNER_A), ownerInvite());
    await setDoc(doc(d, "stores", STORE_A), store());
    await setDoc(doc(d, "stores", STORE_A, "members", A), member(A));
    if (extra) await extra(d);
  });
}

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-mwakete-stores",
    firestore: {
      rules: fs.readFileSync(
        path.join(__dirname, "../../firestore.rules"),
        "utf8",
      ),
    },
  });
});
test.after(async () => env.cleanup());
test.beforeEach(async () => env.clearFirestore());

/* ================= onboarding: store creation gated by an owner invite ================= */
test("store create: a valid active owner invite lets the invited user create their own store", async () => {
  await seed((d) => setDoc(doc(d, "invites", INV_OWNER_A), ownerInvite()));
  await assertSucceeds(setDoc(doc(db(A), "stores", STORE_A), store()));
});

test("store create: refused without a valid invite, for the wrong owner, or unverified/anon", async () => {
  await seed((d) => setDoc(doc(d, "invites", INV_OWNER_A), ownerInvite()));
  // no invite code field at all
  const { inviteCode, ...noCode } = store();
  await assertFails(setDoc(doc(db(A), "stores", STORE_A), noCode));
  // an invite code that does not exist
  await assertFails(
    setDoc(doc(db(A), "stores", STORE_A), store({ inviteCode: "nope-9999" })),
  );
  // ownerUid must be the caller
  await assertFails(
    setDoc(doc(db(A), "stores", STORE_A), store({ ownerUid: B })),
  );
  // unverified email and anonymous are refused
  await assertFails(
    setDoc(doc(db(A, { verified: false }), "stores", STORE_A), store()),
  );
  await assertFails(setDoc(doc(db(null), "stores", STORE_A), store()));
});

test("store create: an inactive invite, a mismatched storeId, or a staff invite cannot create a store", async () => {
  await seed(async (d) => {
    await setDoc(
      doc(d, "invites", "inactive-01"),
      ownerInvite({ active: false }),
    );
    await setDoc(
      doc(d, "invites", "forotherstore"),
      ownerInvite({ storeId: "someOther" }),
    );
    await setDoc(doc(d, "invites", INV_STAFF_A), staffInvite());
  });
  await assertFails(
    setDoc(doc(db(A), "stores", STORE_A), store({ inviteCode: "inactive-01" })),
  );
  await assertFails(
    setDoc(
      doc(db(A), "stores", STORE_A),
      store({ inviteCode: "forotherstore" }),
    ),
  );
  // a staff invite is not an owner invite
  await assertFails(
    setDoc(doc(db(A), "stores", STORE_A), store({ inviteCode: INV_STAFF_A })),
  );
  // bad shapes
  await assertFails(setDoc(doc(db(A), "stores", STORE_A), store({ name: "" })));
  await assertFails(setDoc(doc(db(A), "stores", STORE_A), store({ extra: 1 })));
});

/* ================= onboarding: owner membership bootstrap, no ownership seizure ========= */
test("members: the store owner bootstraps their own owner membership; a second user cannot seize it", async () => {
  await seed(async (d) => {
    await setDoc(doc(d, "invites", INV_OWNER_A), ownerInvite());
    await setDoc(doc(d, "stores", STORE_A), store()); // ownerUid = A
  });
  // A bootstraps their owner membership (store exists and its ownerUid is A)
  await assertSucceeds(
    setDoc(doc(db(A), "stores", STORE_A, "members", A), member(A)),
  );
  // B, even knowing the leaked owner invite code, cannot make themselves owner of A's store
  await assertFails(
    setDoc(doc(db(B), "stores", STORE_A, "members", B), member(B)),
  );
  // A cannot create a membership document for someone else
  await assertFails(
    setDoc(doc(db(A), "stores", STORE_A, "members", B), member(B)),
  );
});

/* ================= onboarding: staff join via a staff invite ============================ */
test("members: staff join needs a valid staff invite granting the exact role claimed", async () => {
  await seedStoreA((d) =>
    setDoc(doc(d, "invites", INV_STAFF_A), staffInvite({ role: "cashier" })),
  );
  // the cashier joins with the staff invite, claiming exactly the granted role
  await assertSucceeds(
    setDoc(doc(db(CASHIER), "stores", STORE_A, "members", CASHIER), {
      ...member(CASHIER, { role: "cashier" }),
      inviteCode: INV_STAFF_A,
    }),
  );
  // claiming a higher role than the invite grants is refused
  await assertFails(
    setDoc(doc(db(STRANGER), "stores", STORE_A, "members", STRANGER), {
      ...member(STRANGER, { role: "manager" }),
      inviteCode: INV_STAFF_A,
    }),
  );
  // claiming 'owner' via the staff path is refused
  await assertFails(
    setDoc(doc(db(STRANGER), "stores", STORE_A, "members", STRANGER), {
      ...member(STRANGER, { role: "owner" }),
      inviteCode: INV_STAFF_A,
    }),
  );
  // no invite, or an invite for another store, is refused
  await assertFails(
    setDoc(
      doc(db(STRANGER), "stores", STORE_A, "members", STRANGER),
      member(STRANGER, { role: "cashier" }),
    ),
  );
});

test("members: only the owner manages staff, and the owner membership is immutable", async () => {
  await seedStoreA(async (d) => {
    await setDoc(
      doc(d, "stores", STORE_A, "members", CASHIER),
      member(CASHIER, { role: "cashier" }),
    );
  });
  // owner deactivates / re-roles staff
  await assertSucceeds(
    setDoc(
      doc(db(A), "stores", STORE_A, "members", CASHIER),
      member(CASHIER, { role: "manager", active: true }),
    ),
  );
  await assertSucceeds(
    setDoc(
      doc(db(A), "stores", STORE_A, "members", CASHIER),
      member(CASHIER, { role: "cashier", active: false }),
    ),
  );
  // the owner membership cannot be demoted or rewritten (no lock-out, no privilege games)
  await assertFails(
    setDoc(
      doc(db(A), "stores", STORE_A, "members", A),
      member(A, { role: "cashier" }),
    ),
  );
  // a cashier cannot manage staff or escalate themselves
  await assertFails(
    setDoc(
      doc(db(CASHIER), "stores", STORE_A, "members", CASHIER),
      member(CASHIER, { role: "manager" }),
    ),
  );
  await assertFails(
    deleteDoc(doc(db(A), "stores", STORE_A, "members", CASHIER)),
  );
});

/* ================= isolation: THE critical boundary ===================================== */
test("isolation: a member of store A cannot read or write store B (and vice versa)", async () => {
  await seedStoreA();
  await seed(async (d) => {
    await setDoc(
      doc(d, "invites", INV_OWNER_B),
      ownerInvite({ storeId: STORE_B, inviteCode: INV_OWNER_B }),
    );
    await setDoc(
      doc(d, "stores", STORE_B),
      store({ name: "Vendor B", ownerUid: B, inviteCode: INV_OWNER_B }),
    );
    await setDoc(doc(d, "stores", STORE_B, "members", B), member(B));
    await setDoc(doc(d, "stores", STORE_B, "products", "p1"), product("p1"));
    await setDoc(doc(d, "stores", STORE_B, "sales", "s1"), sale("s1", B));
  });
  const a = db(A);
  await assertFails(getDoc(doc(a, "stores", STORE_B)));
  await assertFails(getDoc(doc(a, "stores", STORE_B, "products", "p1")));
  await assertFails(getDocs(collection(a, "stores", STORE_B, "products")));
  await assertFails(getDoc(doc(a, "stores", STORE_B, "sales", "s1")));
  await assertFails(getDocs(collection(a, "stores", STORE_B, "sales")));
  await assertFails(
    setDoc(doc(a, "stores", STORE_B, "products", "p9"), product("p9")),
  );
  await assertFails(
    setDoc(doc(a, "stores", STORE_B, "sales", "s9"), sale("s9", A)),
  );
  await assertFails(getDocs(collection(a, "stores", STORE_B, "members")));
  // the reverse direction, and an anonymous caller, are equally shut out of store A
  await assertFails(getDoc(doc(db(B), "stores", STORE_A)));
  await assertFails(getDoc(doc(db(null), "stores", STORE_A)));
  await assertFails(
    getDoc(doc(db(STRANGER), "stores", STORE_A, "products", "p1")),
  );
});

/* ================= admin: read-all for central ownership, no blanket write ============== */
test("admin: reads every store (by email allowlist or custom claim) but cannot write", async () => {
  await seedStoreA(async (d) => {
    await setDoc(doc(d, "stores", STORE_A, "products", "p1"), product("p1"));
    await setDoc(doc(d, "stores", STORE_A, "sales", "s1"), sale("s1", A));
  });
  for (const who of [admin(), adminByClaim()]) {
    await assertSucceeds(getDoc(doc(who, "stores", STORE_A)));
    await assertSucceeds(
      getDocs(collection(who, "stores", STORE_A, "products")),
    );
    await assertSucceeds(getDocs(collection(who, "stores", STORE_A, "sales")));
    await assertSucceeds(
      getDocs(collection(who, "stores", STORE_A, "members")),
    );
  }
  // no blanket write: admin cannot alter a vendor's data or structure
  await assertFails(
    setDoc(doc(admin(), "stores", STORE_A, "products", "p2"), product("p2")),
  );
  await assertFails(
    setDoc(
      doc(admin(), "stores", STORE_A, "sales", "s2"),
      sale("s2", "adminU"),
    ),
  );
  await assertFails(
    setDoc(
      doc(admin(), "stores", STORE_A),
      store({ name: "Renamed by admin" }),
    ),
  );
  await assertFails(
    setDoc(
      doc(admin(), "stores", STORE_A, "members", "adminU"),
      member("adminU"),
    ),
  );
});

/* ================= products ============================================================= */
test("products: any member writes the catalogue; stock is never negative; non-members refused", async () => {
  await seedStoreA(async (d) => {
    await setDoc(
      doc(d, "stores", STORE_A, "members", CASHIER),
      member(CASHIER, { role: "cashier" }),
    );
  });
  await assertSucceeds(
    setDoc(doc(db(A), "stores", STORE_A, "products", "p1"), product("p1")),
  );
  // a cashier may lower stock (a sale does this) — write with a newer updatedAt
  await assertSucceeds(
    setDoc(
      doc(db(CASHIER), "stores", STORE_A, "products", "p1"),
      product("p1", { stock: 7, updatedAt: 1700000005000 }),
    ),
  );
  // stock can never be written negative
  await assertFails(
    setDoc(
      doc(db(A), "stores", STORE_A, "products", "p1"),
      product("p1", { stock: -1, updatedAt: 1700000006000 }),
    ),
  );
  // no roll-back to an older version
  await assertFails(
    setDoc(
      doc(db(A), "stores", STORE_A, "products", "p1"),
      product("p1", { updatedAt: 1699999990000 }),
    ),
  );
  // unknown fields and bad ids refused
  await assertFails(
    setDoc(
      doc(db(A), "stores", STORE_A, "products", "p2"),
      product("p2", { secret: 1 }),
    ),
  );
  await assertFails(
    setDoc(
      doc(db(A), "stores", STORE_A, "products", "bad id"),
      product("bad id"),
    ),
  );
  // a non-member cannot write, and only the owner can delete
  await assertFails(
    setDoc(doc(db(B), "stores", STORE_A, "products", "p3"), product("p3")),
  );
  await assertFails(
    deleteDoc(doc(db(CASHIER), "stores", STORE_A, "products", "p1")),
  );
  await assertSucceeds(
    deleteDoc(doc(db(A), "stores", STORE_A, "products", "p1")),
  );
});

/* ===== D4 / S2: catalogue + price writes are owner/manager-only; a cashier is stock-only ===== */
test("products (D4/S2): a cashier cannot create or re-price the catalogue; owner/manager can; stock-only still works", async () => {
  await seedStoreA(async (d) => {
    await setDoc(
      doc(d, "stores", STORE_A, "members", CASHIER),
      member(CASHIER, { role: "cashier" }),
    );
    await setDoc(
      doc(d, "stores", STORE_A, "members", MANAGER),
      member(MANAGER, { role: "manager" }),
    );
    await setDoc(
      doc(d, "stores", STORE_A, "products", "p1"),
      product("p1", { stock: 10, price: 2.5 }),
    );
  });
  // a cashier CANNOT create a catalogue entry (that would let them set a price)
  await assertFails(
    setDoc(
      doc(db(CASHIER), "stores", STORE_A, "products", "pNew"),
      product("pNew"),
    ),
  );
  // a cashier CANNOT change a product's price...
  await assertFails(
    setDoc(
      doc(db(CASHIER), "stores", STORE_A, "products", "p1"),
      product("p1", { price: 0.01, stock: 10, updatedAt: 1700000005000 }),
    ),
  );
  // ...nor any other catalogue field (e.g. the name)
  await assertFails(
    setDoc(
      doc(db(CASHIER), "stores", STORE_A, "products", "p1"),
      product("p1", { name: "Renamed", stock: 10, updatedAt: 1700000005000 }),
    ),
  );
  // but a cashier CAN still lower stock (a sale does this) — only stock + updatedAt change
  await assertSucceeds(
    setDoc(
      doc(db(CASHIER), "stores", STORE_A, "products", "p1"),
      product("p1", { stock: 7, updatedAt: 1700000005000 }),
    ),
  );
  // a manager CAN create a catalogue entry and re-price an existing one
  await assertSucceeds(
    setDoc(
      doc(db(MANAGER), "stores", STORE_A, "products", "pM"),
      product("pM"),
    ),
  );
  await assertSucceeds(
    setDoc(
      doc(db(MANAGER), "stores", STORE_A, "products", "p1"),
      product("p1", { price: 3.0, stock: 7, updatedAt: 1700000006000 }),
    ),
  );
  // the owner CAN create a catalogue entry too
  await assertSucceeds(
    setDoc(doc(db(A), "stores", STORE_A, "products", "pO"), product("pO")),
  );
});

/* ===== D4 / S2: a cashier reads only the sales they rang up; owner/manager read all ===== */
test("sales (D4/S2): a cashier reads only their own sales; owner/manager (and admin) read all", async () => {
  await seedStoreA(async (d) => {
    await setDoc(
      doc(d, "stores", STORE_A, "members", CASHIER),
      member(CASHIER, { role: "cashier" }),
    );
    await setDoc(
      doc(d, "stores", STORE_A, "members", MANAGER),
      member(MANAGER, { role: "manager" }),
    );
    await setDoc(
      doc(d, "stores", STORE_A, "sales", "sOwner"),
      sale("sOwner", A),
    );
    await setDoc(
      doc(d, "stores", STORE_A, "sales", "sCashier"),
      sale("sCashier", CASHIER),
    );
  });
  // the cashier reads their own sale...
  await assertSucceeds(
    getDoc(doc(db(CASHIER), "stores", STORE_A, "sales", "sCashier")),
  );
  // ...but NOT a sale someone else rang up, and NOT an unconstrained list of all sales
  await assertFails(
    getDoc(doc(db(CASHIER), "stores", STORE_A, "sales", "sOwner")),
  );
  await assertFails(
    getDocs(collection(db(CASHIER), "stores", STORE_A, "sales")),
  );
  // a query constrained to their own sales is allowed (matches the read rule)
  const mine = await assertSucceeds(
    getDocs(
      query(
        collection(db(CASHIER), "stores", STORE_A, "sales"),
        where("cashierUid", "==", CASHIER),
      ),
    ),
  );
  assert.equal(mine.size, 1);
  // the owner and a manager read every sale (single get and full list)
  await assertSucceeds(
    getDoc(doc(db(A), "stores", STORE_A, "sales", "sCashier")),
  );
  await assertSucceeds(getDocs(collection(db(A), "stores", STORE_A, "sales")));
  await assertSucceeds(
    getDoc(doc(db(MANAGER), "stores", STORE_A, "sales", "sCashier")),
  );
  await assertSucceeds(
    getDocs(collection(db(MANAGER), "stores", STORE_A, "sales")),
  );
  // the Mwakete admin still reads all sales (central ownership)
  await assertSucceeds(
    getDocs(collection(admin(), "stores", STORE_A, "sales")),
  );
});

/* ================= sales ================================================================ */
test("sales: append-only, idempotent, stamped with the writer's uid; non-members refused", async () => {
  await seedStoreA(async (d) => {
    await setDoc(
      doc(d, "stores", STORE_A, "members", CASHIER),
      member(CASHIER, { role: "cashier" }),
    );
  });
  const r = doc(db(A), "stores", STORE_A, "sales", "s1");
  await assertSucceeds(setDoc(r, sale("s1", A)));
  await assertSucceeds(setDoc(r, sale("s1", A))); // idempotent re-send
  await assertFails(setDoc(r, sale("s1", A, { total: 1 }))); // cannot alter a stored sale
  await assertFails(deleteDoc(r)); // cannot delete
  // the cashierUid must be the writer (no impersonation)
  await assertFails(
    setDoc(doc(db(A), "stores", STORE_A, "sales", "s2"), sale("s2", CASHIER)),
  );
  await assertSucceeds(
    setDoc(
      doc(db(CASHIER), "stores", STORE_A, "sales", "s3"),
      sale("s3", CASHIER),
    ),
  );
  // a non-member cannot write a sale, bad shapes refused
  await assertFails(
    setDoc(doc(db(B), "stores", STORE_A, "sales", "s4"), sale("s4", B)),
  );
  await assertFails(
    setDoc(
      doc(db(A), "stores", STORE_A, "sales", "s5"),
      sale("s5", A, { items: [] }),
    ),
  );
  await assertFails(
    setDoc(
      doc(db(A), "stores", STORE_A, "sales", "s6"),
      sale("s6", A, { total: -1 }),
    ),
  );
});

/* ================= invites ============================================================== */
test("invites: admin issues owner/staff invites; a store owner issues staff invites for their store only", async () => {
  await seedStoreA();
  // admin creates an owner invite for a brand-new vendor
  await assertSucceeds(
    setDoc(
      doc(admin(), "invites", "newvendor-01"),
      ownerInvite({ storeId: "newVendorStore" }),
    ),
  );
  // a non-admin cannot mint an owner invite
  await assertFails(
    setDoc(
      doc(db(A), "invites", "hack-owner-01"),
      ownerInvite({ storeId: STORE_A }),
    ),
  );
  // the store owner can mint a STAFF invite for their own store
  await assertSucceeds(
    setDoc(
      doc(db(A), "invites", INV_STAFF_A),
      staffInvite({ storeId: STORE_A }),
    ),
  );
  // but not a staff invite for a store they do not own
  await assertFails(
    setDoc(
      doc(db(A), "invites", "staff-forB"),
      staffInvite({ storeId: STORE_B }),
    ),
  );
});

test("invites: a capability — any verified user may read by code; only admin may list", async () => {
  await seed((d) => setDoc(doc(d, "invites", INV_OWNER_A), ownerInvite()));
  await assertSucceeds(getDoc(doc(db(STRANGER), "invites", INV_OWNER_A)));
  await assertFails(getDoc(doc(db(null), "invites", INV_OWNER_A)));
  await assertSucceeds(getDocs(collection(admin(), "invites")));
  await assertFails(getDocs(collection(db(STRANGER), "invites")));
});

test("invites: updates may only toggle active/label; kind, storeId, role, createdAt are immutable", async () => {
  await seed((d) => setDoc(doc(d, "invites", INV_OWNER_A), ownerInvite()));
  await assertSucceeds(
    setDoc(
      doc(admin(), "invites", INV_OWNER_A),
      ownerInvite({ active: false }),
    ),
  );
  await assertFails(
    setDoc(
      doc(admin(), "invites", INV_OWNER_A),
      ownerInvite({ storeId: "elsewhere" }),
    ),
  );
  await assertFails(
    setDoc(
      doc(admin(), "invites", INV_OWNER_A),
      ownerInvite({ role: "cashier" }),
    ),
  );
  await assertFails(
    setDoc(doc(admin(), "invites", INV_OWNER_A), ownerInvite({ createdAt: 1 })),
  );
  await assertFails(deleteDoc(doc(db(STRANGER), "invites", INV_OWNER_A)));
  await assertSucceeds(deleteDoc(doc(admin(), "invites", INV_OWNER_A)));
});

/* ================= end-to-end onboarding against the emulator =========================== */
test("onboarding (integration): invite → create store → own membership → can trade", async () => {
  await seed((d) => setDoc(doc(d, "invites", INV_OWNER_A), ownerInvite()));
  const a = db(A);
  // step 1: create the store with the owner invite
  await assertSucceeds(setDoc(doc(a, "stores", STORE_A), store()));
  // step 2: bootstrap the owner membership (store now exists with ownerUid = A)
  await assertSucceeds(
    setDoc(doc(a, "stores", STORE_A, "members", A), member(A)),
  );
  // now membership is active, so the owner can read their store and write the catalogue
  await assertSucceeds(getDoc(doc(a, "stores", STORE_A)));
  await assertSucceeds(
    setDoc(doc(a, "stores", STORE_A, "products", "p1"), product("p1")),
  );
});

/* ================= transactional stock decrement against the emulator (A4) ============== */
test("stock (integration): a sale decrements each line's stock in one transaction", async () => {
  await seedStoreA(async (d) => {
    await setDoc(
      doc(d, "stores", STORE_A, "products", "p1"),
      product("p1", { stock: 10 }),
    );
    await setDoc(
      doc(d, "stores", STORE_A, "products", "p2"),
      product("p2", { stock: 5, sku: "W2" }),
    );
  });
  const a = db(A);
  const now = Date.now();
  // the real adapter does exactly this: read each product, write the sale, lower stock — atomically.
  await assertSucceeds(
    runTransaction(a, async (tx) => {
      const p1Ref = doc(a, "stores", STORE_A, "products", "p1");
      const p2Ref = doc(a, "stores", STORE_A, "products", "p2");
      const p1 = await tx.get(p1Ref);
      const p2 = await tx.get(p2Ref);
      const s1 = p1.data().stock - 3;
      const s2 = p2.data().stock - 2;
      if (s1 < 0 || s2 < 0) throw new Error("insufficient stock"); // client guard
      tx.set(doc(a, "stores", STORE_A, "sales", "sale1"), {
        id: "sale1",
        items: [
          { productId: "p1", name: "Water", unitPrice: 2.5, quantity: 3 },
          { productId: "p2", name: "Juice", unitPrice: 4, quantity: 2 },
        ],
        total: 15.5,
        paymentMethod: "cash",
        createdAt: now,
        cashierUid: A,
      });
      tx.update(p1Ref, { stock: s1, updatedAt: now });
      tx.update(p2Ref, { stock: s2, updatedAt: now });
    }),
  );
  // verify the committed effect
  const [p1, p2, s] = await Promise.all([
    getDoc(doc(a, "stores", STORE_A, "products", "p1")),
    getDoc(doc(a, "stores", STORE_A, "products", "p2")),
    getDoc(doc(a, "stores", STORE_A, "sales", "sale1")),
  ]);
  assert.equal(p1.data().stock, 7);
  assert.equal(p2.data().stock, 3);
  assert.equal(s.exists(), true);
});

test("stock (integration): a non-member's sale+decrement transaction is refused by the rules", async () => {
  await seedStoreA((d) =>
    setDoc(
      doc(d, "stores", STORE_A, "products", "p1"),
      product("p1", { stock: 10 }),
    ),
  );
  const b = db(B); // not a member of store A
  await assertFails(
    runTransaction(b, async (tx) => {
      const p1Ref = doc(b, "stores", STORE_A, "products", "p1");
      const p1 = await tx.get(p1Ref); // already refused here (read denied)
      tx.set(doc(b, "stores", STORE_A, "sales", "x1"), sale("x1", B));
      tx.update(p1Ref, {
        stock: (p1.exists() ? p1.data().stock : 0) - 1,
        updatedAt: Date.now(),
      });
    }),
  );
  // and the stock was not touched
  await seed(async (d) => {
    const snap = await getDoc(doc(d, "stores", STORE_A, "products", "p1"));
    assert.equal(snap.data().stock, 10);
  });
});
