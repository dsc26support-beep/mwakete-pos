// Cloud copy of the activity log: what is sent, in what order, and what happens when the cloud says no. [POS-117, POS-158]
const test = require("node:test");
const assert = require("node:assert/strict");
const { fakeFs } = require("./helpers/fakefs.js");
const A = require("../js/auditsync.js");

global.FIREBASE_CONFIG = require("../js/integrations/firebase-config.js");
const FB = require("../js/integrations/firebase.js");
const { syncWith } = FB._test;

const h = (n) => String(n).padStart(64, "0");
const entry = (n, over = {}) => ({
  id: "e" + n,
  at: 1700000000000 + n,
  action: "product-edit",
  detail: "x",
  actor: "Tina",
  deviceId: "AB12CD",
  prev: h(n - 1),
  hash: h(n),
  ...over,
});
const log = (count) => Array.from({ length: count }, (_, i) => entry(i + 1));

test("everything is pending until something is confirmed, oldest first", () => {
  const p = A.pending(log(5), "");
  assert.deepEqual(
    p.map((e) => e.id),
    ["e1", "e2", "e3", "e4", "e5"],
  );
});

test("only entries after the last confirmed one are pending", () => {
  const p = A.pending(log(5), h(3));
  assert.deepEqual(
    p.map((e) => e.id),
    ["e4", "e5"],
  );
  assert.deepEqual(A.pending(log(5), h(5)), []);
});

test("a batch is limited, and a trimmed-away marker means start from the oldest entry", () => {
  assert.equal(A.pending(log(200), "").length, A.BATCH);
  assert.equal(A.pending(log(10), h(999), 3).length, 3);
  assert.equal(A.remaining(log(200), ""), 200);
});

test("damaged entries are never sent", () => {
  const messy = [
    entry(1),
    { id: "bad", at: 1, action: "x", hash: "short", prev: h(1) },
    null,
    entry(2, { action: "x".repeat(31) }),
    entry(3),
  ];
  assert.deepEqual(
    A.pending(messy, "").map((e) => e.id),
    ["e1", "e3"],
  );
});

test("the marker moves only over an unbroken run of accepted entries", () => {
  const sent = log(5);
  assert.equal(A.advance(sent, ["e1", "e2", "e3"], ""), h(3));
  assert.equal(A.advance(sent, ["e1", "e3", "e4"], ""), h(1), "a gap stops it");
  assert.equal(A.advance(sent, [], h(2)), h(2), "nothing accepted: unchanged");
  assert.equal(A.advance(sent, ["e1", "e2", "e3", "e4", "e5"], h(0)), h(5));
});

test("the status line says what is going on", () => {
  assert.match(A.describe("ok", 0), /up to date/);
  assert.match(A.describe("ok", 1), /1 entry waiting/);
  assert.match(A.describe("ok", 3), /3 entries waiting/);
  assert.match(A.describe("refused", 3), /not enabled yet/);
  assert.match(A.describe("off", 0), /Sign in/);
});

/* ---- the adapter ---- */
test("entries are written under the business with the writer's uid, in order", async () => {
  const f = fakeFs();
  const r = await syncWith(f, {}, "U1", { audit: log(3) }, {});
  assert.deepEqual(r.acceptedAudit, ["e1", "e2", "e3"]);
  assert.equal(r.auditDenied, false);
  const doc = f.store.get("businesses/U1/audit/e2");
  assert.equal(doc.staffUid, "U1");
  assert.equal(doc.createdAt, doc.at);
  assert.equal(doc.hash, h(2));
});

test("a cashier's entries go into the owner's business as themselves", async () => {
  const f = fakeFs();
  await syncWith(
    f,
    {},
    "STAFF1",
    { audit: log(1) },
    { businessId: "OWNER1", role: "cashier" },
  );
  assert.equal(f.store.get("businesses/OWNER1/audit/e1").staffUid, "STAFF1");
});

test("an auditor writes nothing", async () => {
  const f = fakeFs();
  const r = await syncWith(
    f,
    {},
    "AUD1",
    { audit: log(2) },
    { businessId: "OWNER1", role: "cashier", staffRole: "auditor" },
  );
  assert.deepEqual(r.acceptedAudit, []);
  assert.equal(f.store.size, 0);
});

test("a refusal stops the run, keeps the order, and does not fail the sync", async () => {
  const f = fakeFs({ failWith: { e3: "permission-denied" } });
  const r = await syncWith(
    f,
    {},
    "U1",
    {
      audit: log(5),
      transactions: [
        { id: "s1", createdAt: 1, total: 1, paymentMethod: "cash", items: [] },
      ],
    },
    {},
  );
  assert.deepEqual(r.acceptedAudit, ["e1", "e2"]);
  assert.equal(r.auditDenied, true);
  assert.deepEqual(r.acceptedIds, ["s1"], "sales still synced");
  assert.ok(
    !f.store.has("businesses/U1/audit/e4"),
    "nothing after the refusal",
  );
});

test("rules that do not know the collection yet: every entry refused, sales unaffected", async () => {
  const deny = Object.fromEntries(
    log(3).map((e) => [e.id, "permission-denied"]),
  );
  const f = fakeFs({ failWith: deny });
  const r = await syncWith(
    f,
    {},
    "U1",
    {
      audit: log(3),
      transactions: [
        { id: "s1", createdAt: 1, total: 1, paymentMethod: "cash", items: [] },
      ],
    },
    {},
  );
  assert.deepEqual(r.acceptedAudit, []);
  assert.equal(r.auditDenied, true);
  assert.deepEqual(r.acceptedIds, ["s1"]);
});

test("a connection problem stops the run without marking anything refused", async () => {
  const f = fakeFs({ failWith: { e2: "unavailable" } });
  const r = await syncWith(
    f,
    {},
    "U1",
    {
      audit: log(4),
      transactions: [
        { id: "s1", createdAt: 1, total: 1, paymentMethod: "cash", items: [] },
      ],
    },
    {},
  );
  assert.deepEqual(r.acceptedAudit, ["e1"]);
  assert.equal(r.auditDenied, false);
});

test("with no audit entries nothing changes", async () => {
  const f = fakeFs();
  const r = await syncWith(f, {}, "U1", {}, {});
  assert.deepEqual(r.acceptedAudit, []);
  assert.equal(r.auditDenied, false);
});
