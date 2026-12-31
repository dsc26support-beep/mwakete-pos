const test = require("node:test");
const assert = require("node:assert/strict");
const W = require("../js/wholesale.js");

test("percent off is checked and rounded to cents", () => {
  assert.equal(W.percentOff(90, 10), 81);
  assert.equal(W.percentOff(9.99, 10), 8.99);
  assert.equal(W.percentOff(0.05, 50), 0.03);
  assert.equal(W.percentOff(48, 0), 48);
  assert.equal(W.percentOff(100, 12.5), 87.5);
  for (const bad of ["", null, "abc", -1, 91, Infinity])
    assert.equal(W.parsePercentOff(bad).ok, false, String(bad));
  assert.deepEqual(W.parsePercentOff("12.5"), { ok: true, value: 12.5 });
});

test("a discount or an increase, in percent or as an amount", () => {
  const up = { up: true }, amount = { amount: true }, both = { up: true, amount: true };
  assert.equal(W.changedPrice(90, 10, {}), W.percentOff(90, 10));
  assert.equal(W.changedPrice(90, 10, up), 99);
  assert.equal(W.changedPrice(9.99, 12.5, up), 11.24);
  assert.equal(W.changedPrice(90, 2.5, amount), 87.5);
  assert.equal(W.changedPrice(0.1, 0.2, both), 0.3);
  assert.equal(W.changedPrice(2, 2, amount), null, "nothing left to pay");
  assert.equal(W.changedPrice(2, 5, amount), null);
  assert.deepEqual(W.parseChange("100", up), { ok: true, value: 100 });
  assert.deepEqual(W.parseChange("2.50", amount), { ok: true, value: 2.5 });
  for (const bad of ["", null, "abc", -1, 0, 501, Infinity]) assert.equal(W.parseChange(bad, up).ok, false, "up " + bad);
  for (const bad of ["", "abc", -1, 0, "1.234"]) assert.equal(W.parseChange(bad, amount).ok, false, "amount " + bad);
  assert.equal(W.parseChange(91, {}).ok, false, "a discount stays at 90% at most");
});

test("setting a list price keeps the other lists and drops removed ones", () => {
  const p = {
    id: "p",
    price: 10,
    stock: 3,
    updatedAt: 1,
    prices: { a: 9, gone: 1 },
  };
  const n = W.withListPrice(p, "b", 8, ["a", "b"]);
  assert.deepEqual(n.prices, { a: 9, b: 8 });
  assert.deepEqual([n.price, n.stock], [10, 3]);
  assert.ok(n.updatedAt > 1);
  assert.deepEqual(p.prices, { a: 9, gone: 1 }, "the original is not changed");
  assert.deepEqual(W.withListPrice(p, "a", undefined, ["a"]).prices, undefined);
  assert.deepEqual(W.withListPrice({ id: "q" }, "a", 0, ["a"]).prices, {
    a: 0,
  });
});

test("the list row counts special prices and escapes the name", () => {
  const list = { id: "a", name: "<b>Trade" };
  const row = W.priceListRow(list, [
    { prices: { a: 1 } },
    { prices: { a: 2 }, archived: true },
    { prices: { b: 1 } },
    {},
  ]);
  assert.ok(row.includes("1 product(s) with a special price"));
  assert.ok(!row.includes("<b>Trade"));
  assert.ok(W.priceListRow(list).includes("No special prices yet"));
});

test("a new pack gets a free id, and the lowest price per unit counts packs", () => {
  assert.equal(W.newPackId([]), "pack1");
  assert.equal(W.newPackId(["pack1", "pack3"]), "pack2");
  const p = {
    price: 10,
    prices: { a: 9 },
    packs: [{ units: 24, price: 192 }, { units: 6 }],
  };
  assert.equal(W.lowestUnitPrice(p), 8);
  assert.equal(W.lowestUnitPrice({ price: 10 }), 10);
  assert.equal(W.lowestUnitPrice({ price: 10, packs: [{ units: 6 }] }), 10);
});
