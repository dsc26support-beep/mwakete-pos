const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../js/retail.js");
const list = [
  { id: "1", name: "Ana Maria", phone: "+686 730 11111" },
  { id: "2", name: "Maria", phone: "" },
  { id: "3", name: "Tiaon", phone: "73052765" },
];
const ids = (q) => R.findCustomers(list, q).map((c) => c.id);

test("customers are found by part of a name or phone, best match first", () => {
  assert.deepEqual(ids(""), ["1", "2", "3"]);
  assert.deepEqual(ids(" MARIA "), ["2", "1"]);
  assert.deepEqual(ids("730-52"), ["3"]);
  assert.deepEqual(ids("73011111"), ["1"]);
  assert.deepEqual(ids("zzz"), []);
  assert.deepEqual(ids("+"), []);
  assert.deepEqual(R.findCustomers(undefined, "a"), []);
});

test("only the same name and phone count as the same person", () => {
  const same = (name, phone) => R.sameCustomer(list, { name, phone })?.id;
  assert.equal(same(" tiaon ", "730 52765"), "3");
  assert.equal(same("Bwere", "73052765"), undefined);
  assert.equal(same("Tiaon", "73099999"), undefined);
  assert.equal(same("Maria", ""), undefined);
});
