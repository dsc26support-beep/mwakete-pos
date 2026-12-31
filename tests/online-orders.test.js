/* Open online orders on a till (js/online-orders.js): the pure rules. The whole way, with the real backend and a
 * browser, is in tests/integration/online-order.integration.js. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../js/online-orders.js");

test("only the agreed fields are kept from a reply", () => {
  const r = C.read({
    ok: true,
    total: 1,
    orders: [
      {
        orderId: "o1",
        createdAt: "2026-12-31T00:00:00Z",
        items: [{ name: "Rice", qty: 2, unitPrice: 5 }],
        collect: true,
        paid: false,
        firstName: "Tia",
        phone: "73000001",
        customerName: "Tia Family",
        email: "a@b.test",
        village: "Koinawa",
      },
    ],
  });
  assert.deepEqual(r, {
    total: 1,
    orders: [
      {
        orderId: "o1",
        createdAt: "2026-12-31T00:00:00Z",
        items: [{ name: "Rice", qty: 2 }],
        collect: true,
        paid: false,
        firstName: "Tia",
        phone: "73000001",
      },
    ],
  });
});

test("a strange reply does not break the list", () => {
  for (const x of [null, {}, { orders: "x" }, { orders: [], total: "x" }])
    assert.deepEqual(C.read(x), { total: 0, orders: [] });
  const [o] = C.read({ orders: [{}] }).orders;
  assert.deepEqual(o.items, []);
  assert.equal(o.paid, false);
  assert.equal(C.read({ orders: [{}, {}], total: 60 }).total, 60);
});

test("a number that can be called, or nothing", () => {
  assert.equal(C.dial("+686 7300 0001"), "+68673000001");
  assert.equal(C.dial("(730) 00-001"), "73000001");
  for (const x of ["", null, "123", "call me", "1".repeat(16)])
    assert.equal(C.dial(x), "");
});

test("it asks when the held number changes or some time has passed, not with every stock check", () => {
  const at = 1e12;
  const s = { askedAt: at, askedMark: "a:1", mark: "a:1", open: false };
  assert.equal(C.due({ ...s, askedAt: 0, now: at }), true, "never asked");
  assert.equal(C.due({ ...s, now: at + 15000 }), false, "just asked");
  assert.equal(C.due({ ...s, mark: "a:2", now: at + 1 }), true, "a new order");
  assert.equal(C.due({ ...s, now: at + C.EVERY_MS }), true);
  assert.equal(C.due({ ...s, open: true, now: at + C.OPEN_MS }), true);
  assert.equal(
    C.heldMark([
      { id: "b", mwaketeHeld: 1 },
      { id: "a", mwaketeHeld: 2 },
      { id: "c" },
    ]),
    "a:2|b:1",
  );
});

test("the words on Quick sale", () => {
  assert.equal(C.waiting(0), "No online orders waiting.");
  assert.equal(C.waiting(1), "1 online order waiting.");
  assert.equal(C.waiting(2), "2 online orders waiting.");
});

test("the file writes nothing down and draws no markup", () => {
  const src = fs
    .readFileSync(path.join(__dirname, "../js/online-orders.js"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  for (const word of [
    "POSDB.put",
    "POSDB.update",
    "localStorage",
    "sessionStorage",
    "Audit",
    "console.",
    "innerHTML",
    "caches",
    "toast(",
  ])
    assert.ok(!src.includes(word), word);
});
