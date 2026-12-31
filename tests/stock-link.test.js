/* One stock count for the store and every till (js/stock-link.js): the pure rules, and many random days of
 * sales on several tills and online, with answers lost on the way. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../js/stock-link.js");
const M = require("../js/integrations/mwakete.js");
const P = require("../js/printer.js");

const item = (over) => ({
  variantId: "v1",
  productId: "p1",
  name: "Rice",
  label: "Standard",
  price: 5,
  sku: "R1",
  barcode: "",
  category: "food",
  imageUrl: "",
  stock: 10,
  held: 0,
  ...over,
});
const one = (over) => C.listings([item(over)])[0];
let n = 0;
const id = () => "change-" + ++n;

/* The store, by the same rules as PosStockSync.gs. */
function store(stock) {
  const s = { stock, seen: new Set() };
  s.answer = (send) => {
    if (send && !s.seen.has(send.id)) {
      s.seen.add(send.id);
      s.stock = Math.max(0, s.stock + send.delta);
    }
    return one({ stock: s.stock });
  };
  return s;
}
function till(s) {
  const t = { p: M.posImportRecord(one({ stock: s.stock }), null) };
  t.sell = (q) => (t.p = { ...t.p, stock: Math.max(0, t.p.stock - q) });
  // lost: "" | "before" (never arrived) | "after" (applied, answer lost). meanwhile: runs while waiting.
  t.round = (lost, meanwhile) => {
    t.p = C.prepare(t.p, id) || t.p;
    const send = t.p.mwaketeSend;
    const m = lost === "before" ? null : s.answer(send);
    if (meanwhile) meanwhile();
    if (!lost) t.p = C.settle(t.p, m, new Set(send ? [send.id] : [])) || t.p;
  };
  return t;
}

test("sales on two tills and online all count, once", () => {
  const s = store(20);
  const [a, b] = [till(s), till(s)];
  a.sell(2);
  b.sell(3);
  s.stock -= 4; // an online order fulfilled
  a.round();
  b.round();
  a.round();
  assert.deepEqual([a.p.stock, b.p.stock, s.stock], [11, 11, 11]);
});

test("a sale made while waiting for the answer is kept and sent next", () => {
  const s = store(10);
  const a = till(s);
  a.sell(1);
  a.round("", () => a.sell(2));
  assert.equal(a.p.stock, 7);
  assert.equal(s.stock, 9);
  a.round();
  assert.deepEqual([a.p.stock, s.stock], [7, 7]);
});

test("an online restock or a cancelled order raises the till's count", () => {
  const s = store(10);
  const a = till(s);
  a.sell(1);
  s.stock += 4;
  a.round();
  assert.deepEqual([a.p.stock, s.stock], [13, 13]);
});

test("more sold than there was: both stop at zero, and a restock counts from there", () => {
  const s = store(5);
  const a = till(s);
  a.sell(4);
  s.stock -= 3;
  a.round();
  a.round();
  assert.deepEqual([a.p.stock, s.stock], [0, 0]);
  s.stock += 6;
  a.round();
  assert.deepEqual([a.p.stock, s.stock], [6, 6]);
});

test("a till that does not share stock is told, and nobody else", () => {
  const mw = [{ id: "mw_p1" }];
  const say = (o) => C.alone({ products: mw, online: true, waited: 1e6, ...o });
  assert.equal(say({}), "off");
  assert.equal(say({ products: [{ id: "a", mwaketeProductId: "p1" }] }), "off");
  assert.equal(say({ products: [{ id: "a" }] }), "", "no products from online");
  assert.equal(say({ products: [{ id: "mw_p1", archived: true }] }), "");
  assert.equal(say({ sharing: true }), "");
  assert.equal(say({ pushing: true }), "", "it sends its sales the other way");
  assert.equal(say({ wanted: true }), "paused", "it was connected before");
  assert.equal(say({ wanted: true, waited: 5000 }), "", "still connecting");
  assert.equal(say({ wanted: true, online: false }), "", "only no internet");
});

test("a linked till that mwakete.com refuses is told why", () => {
  const say = (o) =>
    C.alone({ products: [{ id: "mw_p1" }], sharing: true, online: true, waited: 0, ...o });
  assert.equal(say({ refused: "removed" }), "removed", "at once, no waiting");
  assert.equal(say({ refused: "removed", pushing: true }), "removed", "a linked till does not push");
  assert.equal(say({ refused: "" }), "");
  assert.equal(say({ refused: "removed", products: [{ id: "a" }] }), "", "nothing from online");
  assert.equal(say({ refused: "removed", sharing: false }), "off", "unlinked since");

  const why = (code, link = "code", error = "") => C.refusal({ ok: false, code, error }, link);
  assert.equal(why("invalid_signature"), "removed");
  assert.equal(why("invalid_signature", "secret"), "key");
  assert.equal(why("paused"), "stopped");
  assert.equal(why("not_enabled"), "closed");
  assert.equal(C.refusal({ ok: false, code: "not_enabled", scope: "store" }, "code"), "store");
  assert.equal(why("stale_timestamp"), "clock");
  assert.equal(why(undefined, "", "Not authenticated"), "paused");
  for (const x of ["rate_limited", "bad_payload", undefined])
    assert.equal(why(x), "", "passes by itself: " + x);
  assert.equal(C.refusal(null, "code"), "");
});

test("the app never sends a whole stock count to the store", () => {
  const dir = path.join(__dirname, "../js");
  for (const f of fs.readdirSync(dir, { recursive: true }))
    if (f.endsWith(".js"))
      assert.doesNotMatch(
        fs.readFileSync(path.join(dir, f), "utf8"),
        /["'`]adjustStock["'`]/,
        f,
      );
});

test("random days: every till ends on the true count, whatever gets lost", () => {
  let seed = 7;
  const rnd = (k) => (seed = (seed * 48271) % 2147483647) % k;
  for (let day = 0; day < 300; day++) {
    const s = store(100000);
    const tills = [till(s), till(s), till(s)];
    let sold = 0;
    const sell = (t) => {
      const q = 1 + rnd(4);
      t.sell(q);
      sold += q;
    };
    for (let i = 0; i < 40; i++) {
      const t = tills[rnd(3)];
      const what = rnd(10);
      if (what < 4) sell(t);
      else if (what < 5) {
        s.stock -= 2;
        sold += 2;
      } else
        t.round(
          ["", "", "", "before", "after"][rnd(5)],
          rnd(3) ? null : () => sell(t),
        );
    }
    for (let k = 0; k < 3; k++) tills.forEach((t) => t.round());
    assert.deepEqual(
      tills.map((t) => t.p.stock).concat(s.stock),
      Array(4).fill(100000 - sold),
      "day " + day,
    );
  }
});

test("an answer that may not include a change on its way is not used", () => {
  const p = {
    ...M.posImportRecord(one(), null),
    stock: 8,
    mwaketeSend: { id: "x", delta: -2 },
  };
  assert.equal(C.settle(p, one({ stock: 10 }), new Set()), null);
});

test("moving from the earlier sync: a count it was still sending is not applied twice", () => {
  const p = {
    ...M.posImportRecord(one(), null),
    stock: 8,
    mwaketeStockPending: { from: 10, count: 8 },
  };
  assert.equal(
    C.prepare(p, id),
    null,
    "nothing is sent before the store has answered",
  );
  for (const online of [8, 10]) {
    const next = C.settle(p, one({ stock: online }), new Set());
    const sent = C.prepare(next, id);
    assert.equal(online + (sent ? sent.mwaketeSend.delta : 0), 8);
    assert.equal(next.stock, 8);
  }
});

test("no count agreed with the store yet: the online count is used and nothing is sent up", () => {
  for (const p of [
    { id: "a", stock: 6, mwaketeProductId: "p1" },
    { id: "a", stock: 16 },
    { id: "a", stock: 6, mwaketeStockAdopt: true }, // marked by an earlier version
  ]) {
    const next = C.settle(p, one(), new Set());
    assert.equal(next.stock, 10);
    assert.equal(next.mwaketeStockBase, 10);
    assert.equal("mwaketeStockAdopt" in next, false);
    assert.equal(C.prepare(next, id), null);
  }
});
test("linked again with a count agreed before: what both sides did since is added up", () => {
  const p = { id: "a", mwaketeProductId: "p1", mwaketeStockBase: 12 };
  const next = C.settle({ ...p, stock: 9 }, one({ stock: 10 }), new Set());
  assert.equal(next.stock, 7, "3 sold here and 2 online, from 12");
  assert.equal(C.prepare(next, id).mwaketeSend.delta, -3);
});
test("a product without an agreed count is looked at even when nothing changed online", () => {
  const p = { id: "a", mwaketeProductId: "p1", stock: 3 };
  const i = [{ productId: "p1", variantId: "v1", stock: 10 }];
  assert.equal(C.unsettled([p], i), true);
  assert.equal(C.unsettled([{ ...p, mwaketeStockBase: 3 }], i), false);
  assert.equal(C.unsettled([p], [{ ...i[0], stock: null }]), false);
  assert.equal(C.unsettled([{ id: "b", stock: 3 }], i), false);
});
test("which replaced counts a person is told about", () => {
  const told = (p, m) => C.replaced(p, m);
  const p = { id: "a", name: "Tea", stock: 12, mwaketeProductId: "p1" };
  assert.deepEqual(told(p, one()), { name: "Tea", here: 12, online: 10 });
  assert.equal(told({ ...p, stock: 10 }, one()), null, "the same count");
  assert.equal(told({ ...p, mwaketeStockBase: 12 }, one()), null, "agreed");
  assert.equal(told(p, one({ stock: null })), null, "not counted online");
  assert.equal(
    told({ id: one().recordId, name: "Tea", stock: 12 }, one()),
    null,
    "a copy from the cloud account never had a count of its own",
  );
});

test("not counted online: the POS count stays and nothing is sent; counting later uses that count", () => {
  const p = C.settle(
    { ...M.posImportRecord(one(), null), stock: 8 },
    one({ stock: null }),
    new Set(),
  );
  assert.equal(p.stock, 8);
  assert.equal(C.prepare(p, id), null);
  assert.equal(C.settle(p, one({ stock: 30 }), new Set()).stock, 30);
});

test("part units stay in the POS; the store hears whole ones", () => {
  let p = { ...M.posImportRecord(one(), null), stock: 7.5 };
  p = C.prepare(p, id);
  assert.equal(p.mwaketeSend.delta, -3);
  p = C.settle(p, one({ stock: 7 }), new Set([p.mwaketeSend.id]));
  assert.equal(p.stock, 7.5);
  assert.equal(C.prepare(p, id), null);
});

test("units held for online orders are kept on the product", () => {
  const p = C.settle(
    M.posImportRecord(one(), null),
    one({ held: 2 }),
    new Set(),
  );
  assert.equal(p.mwaketeHeld, 2);
  assert.equal("mwaketeHeld" in C.settle(p, one(), new Set()), false);
});

/* ---------- which product is which ---------- */
const shirts = C.listings([
  item({
    productId: "s",
    variantId: "r",
    name: "Shirt",
    label: "Red",
    sku: "SR",
  }),
  item({
    productId: "s",
    variantId: "b",
    name: "Shirt",
    label: "Blue",
    sku: "SB",
  }),
]);

test("each variety is its own product, with its own name and id", () => {
  assert.deepEqual(
    shirts.map((m) => [m.recordId, m.name]),
    [
      ["mw_s_r", "Shirt - Red"],
      ["mw_s_b", "Shirt - Blue"],
    ],
  );
  assert.equal(one().name, "Rice");
  const rec = M.posImportRecord(shirts[0], null);
  assert.equal(rec.id, "mw_s_r");
  assert.equal(rec.mwaketeStockBase, 10);
});

test("an old single record for a product with varieties is split and put away", () => {
  const old = {
    id: "mw_s",
    name: "Shirt",
    mwaketeProductId: "s",
    mwaketeVariantId: "",
    stock: 20,
  };
  const r = C.match([old], shirts, false);
  assert.deepEqual(
    r.creates.map((m) => m.recordId),
    ["mw_s_r", "mw_s_b"],
  );
  assert.deepEqual(r.archives, ["mw_s"]);
  assert.deepEqual(r.pairs, []);
});

test("a second variety added online appears; the first keeps its product", () => {
  const red = { id: "mw_s", mwaketeProductId: "s", mwaketeVariantId: "r" };
  const r = C.match([red], shirts, false);
  assert.deepEqual(
    r.pairs.map(([i, m]) => [i, m.mwaketeVariantId]),
    [["mw_s", "r"]],
  );
  assert.deepEqual(
    r.creates.map((m) => m.recordId),
    ["mw_s_b"],
  );
  assert.deepEqual(r.archives, []);
});

test("a till without links finds its products by id or a unique barcode, never by name or a shared code", () => {
  const list = C.listings([
    item(),
    item({ productId: "p2", variantId: "v2", name: "Tea", sku: "T" }),
    item({ productId: "p3", variantId: "v3", name: "Salt", sku: "" }),
  ]);
  const r = C.match(
    [
      { id: "mw_p1", name: "anything" },
      { id: "x", name: "Tea bags", barcode: "t" },
      { id: "y", name: "Salt" },
    ],
    list,
    false,
  );
  assert.deepEqual(
    r.pairs.map(([i, m]) => [i, m.name]),
    [
      ["mw_p1", "Rice"],
      ["x", "Tea"],
    ],
  );
  assert.deepEqual(r.creates, []);
  const twice = C.match(
    [
      { id: "x", sku: "T" },
      { id: "z", sku: "T" },
    ],
    list,
    false,
  );
  assert.deepEqual(twice.pairs, []);
  assert.equal(C.match([], list, true).creates.length, 3);
});

test("new online products: added once, never a second copy, and a removed one stays away", () => {
  const list = C.listings([
    item({ variantId: "v1", productId: "p1", name: "Rice", price: 5, sku: "" }),
    item({ variantId: "v2", productId: "p2", name: "Tea", price: 3, sku: "" }),
    item({ variantId: "v3", productId: "p3", name: "Salt", price: 1, sku: "" }),
    item({ variantId: "v4", productId: "p4", name: "Soap", price: 2, sku: "" }),
    item({ variantId: "v5", productId: "p5", name: "Milk", price: 4, sku: "" }),
    item({
      variantId: "v6",
      productId: "p6",
      name: "milk ",
      price: 4,
      sku: "",
    }),
  ]);
  const here = [
    { id: "a", name: " tea", price: 3 }, // the same product: linked
    { id: "b", name: "Salt", price: 9 }, // another price: a person looks
    { id: "c", name: "Milk", price: 4 }, // two online: a person looks
    { id: "d", name: "Rice", price: 5, archived: true }, // put away: not in the way
  ];
  const r = C.newOnes(here, list, C.match(here, list, true), ["v4"]);
  assert.deepEqual(
    r.creates.map((m) => m.name),
    ["Rice"],
  );
  assert.deepEqual(
    r.pairs.map(([id, m]) => [id, m.name]),
    [["a", "Tea"]],
  );
  assert.deepEqual(r.clash, ["Salt", "Milk", "milk "]);
});

/* ---------- receipt printer ---------- */
test("receipt bytes: reset, text, feed and cut; a name cannot carry a printer command", () => {
  const b = P.escpos("Shop\nTe\u0101 \u2013 2 \u00d7 $5\n\x1b\x70\x00evil");
  const text = Buffer.from(b).toString("latin1");
  assert.ok(text.startsWith("\x1b@\x1bE\x01Shop\n\x1bE\x00Tea - 2 x $5\n"));
  assert.ok(text.includes("?p?evil\n"));
  assert.ok(text.endsWith("\x1bd\x04\x1dV\x01"));
  const parts = P.chunks(b, 10);
  assert.ok(parts.every((x) => x.length <= 10));
  assert.deepEqual(
    Buffer.concat(parts.map((x) => Buffer.from(x))),
    Buffer.from(b),
  );
});
