// Customer-specific prices [POS-069]: a customer's own price for a product beats the price list, which beats the base price.
const test = require("node:test");
const assert = require("node:assert/strict");
const W = require("../js/wholesale.js");

const CP = [
  { id: "p1", name: "Rice", sku: "R1", price: 10, prices: { L1: 8 } },
  { id: "p2", name: "Tea", sku: "T1", price: 4 },
];

test("a customer's own price beats the price list, which beats the base price", () => {
  const sp = { p1: 7.5 };
  assert.equal(W.resolvePrice(CP[0], "L1", null, sp).price, 7.5);
  assert.equal(W.resolvePrice(CP[0], "L1", null, sp).source, "customer");
  assert.equal(W.resolvePrice(CP[0], "L1", null).price, 8);
  assert.equal(W.resolvePrice(CP[1], "L1", null, sp).price, 4);
});

test("a pack uses the customer's unit price times its units; a fixed pack price still wins", () => {
  const sp = { p1: 7.5 };
  assert.equal(W.resolvePrice(CP[0], "", { units: 12 }, sp).price, 90);
  assert.equal(
    W.resolvePrice(CP[0], "", { units: 12, price: 80 }, sp).price,
    80,
  );
});

test("buildLine and repriceLines follow the customer's special prices", () => {
  const sp = { p1: 7.5 };
  assert.equal(W.buildLine(CP[0], "L1", null, sp).price, 7.5);
  const cart = [W.buildLine(CP[0], "L1", null)];
  assert.equal(cart[0].price, 8);
  assert.equal(W.repriceLines(cart, CP, "L1", sp)[0].price, 7.5);
  assert.equal(W.repriceLines(cart, CP, "L1")[0].price, 8);
});

test("special price text is parsed by SKU or name and checked", () => {
  const ok = W.parseSpecialPrices("r1 = 7.5\nTea=3.25", CP);
  assert.deepEqual(ok, { ok: true, value: { p1: 7.5, p2: 3.25 } });
  assert.equal(W.parseSpecialPrices("", CP).ok, true);
  for (const bad of [
    "nothing here",
    "Unknown = 5",
    "R1 = abc",
    "R1 = 1.234",
    "R1 = -2",
    "R1 = 1\nRice = 2",
  ])
    assert.equal(W.parseSpecialPrices(bad, CP).ok, false, bad);
});

test("ambiguous and archived products are not matched", () => {
  const dup = [...CP, { id: "p3", name: "Rice", sku: "R3", price: 1 }];
  assert.equal(W.parseSpecialPrices("Rice = 5", dup).ok, false);
  const arch = [{ ...CP[0], archived: true }, CP[1]];
  assert.equal(W.parseSpecialPrices("R1 = 5", arch).ok, false);
});

test("trade extras keep special prices only for known products and cap their number", () => {
  const ids = ["p1", "p2"];
  const v = W.validateTradeExtras(
    { type: "trade", specialPrices: { p1: 7.5 } },
    [],
    ids,
  );
  assert.deepEqual(v.value.specialPrices, { p1: 7.5 });
  const unknown = { type: "trade", specialPrices: { zz: 1 } };
  assert.equal(W.validateTradeExtras(unknown, [], ids).ok, false);
  const many = Object.fromEntries(
    Array.from({ length: 201 }, (_, i) => ["p" + i, 1]),
  );
  assert.equal(W.validateSpecialPrices(many, Object.keys(many)).ok, false);
});

test("special prices round-trip through the text form", () => {
  const text = W.formatSpecialPrices({ p1: 7.5, p2: 3.25 }, CP);
  assert.equal(text, "R1 = 7.50\nT1 = 3.25");
  assert.deepEqual(W.parseSpecialPrices(text, CP).value, {
    p1: 7.5,
    p2: 3.25,
  });
});
