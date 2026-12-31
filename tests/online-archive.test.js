const test = require("node:test");
const assert = require("node:assert/strict");
const O = require("../js/online-archive.js");

const ids = (l) => l.map((p) => p.id);

test("asks only for products that are online, once per listing", () => {
  const away = [
    { id: "a", archived: true },
    { id: "b", archived: true, mwaketeProductId: "p1" },
    { id: "c", archived: true, mwaketeProductId: "p2", mwaketeVariantId: "v1" },
    { id: "d", archived: true, mwaketeProductId: "p2", mwaketeVariantId: "v2" },
  ];
  assert.deepEqual(ids(O.plan(away, away).ask), ["b", "c"]);
  assert.deepEqual(O.plan([], null), { ask: [], kept: [] });
});

test("a listing of which another kind is still sold here is left alone", () => {
  const small = { id: "s", archived: true, mwaketeProductId: "p", mwaketeVariantId: "v1" };
  const large = { id: "l", mwaketeProductId: "p", mwaketeVariantId: "v2" };
  const r = O.plan([small], [small, large]);
  assert.deepEqual([ids(r.ask), ids(r.kept)], [[], ["s"]]);
});

test("what is done with one listing", () => {
  const kind = { mwaketeProductId: "p", mwaketeVariantId: "v1" };
  assert.equal(O.verdict(kind, undefined, 1), "missing");
  assert.equal(O.verdict(kind, { unseen: "archived", variantCount: 1 }, 1), "already");
  assert.equal(O.verdict(kind, { unseen: "", variantCount: 1 }, 1), "archive");
  assert.equal(O.verdict(kind, { unseen: "hidden", variantCount: 1 }, 1), "archive");
  assert.equal(O.verdict(kind, { unseen: "", variantCount: 3 }, 2), "other kinds");
  assert.equal(O.verdict(kind, { unseen: "", variantCount: 3 }, 3), "archive");
  // One record that stands for the whole listing.
  assert.equal(O.verdict({ mwaketeProductId: "p" }, { unseen: "", variantCount: 3 }, 1), "archive");
});
