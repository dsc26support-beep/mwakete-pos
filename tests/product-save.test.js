/* Saving a product must not bring back an old stock count (js/db.js). The screens are tested in tests/integration. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { changed } = require("../js/db.js");

const old = { id: "a", name: "Tea", price: 5, stock: 5, mwaketeStockBase: 5 };

test("an edit keeps the stock and the online notes of the record as it is now", () => {
  const now = {
    ...old,
    stock: 3,
    mwaketeStockBase: 4,
    mwaketeSend: { id: "x", delta: -1 },
  };
  assert.deepEqual(changed(now, old, { ...old, price: 6, unit: "kg" }), {
    ...now,
    price: 6,
    unit: "kg",
  });
});
test("a new count is a difference, so a sale in between still comes off", () => {
  assert.equal(
    changed({ ...old, stock: 4 }, old, { ...old, stock: 7 }).stock,
    6,
  );
  assert.equal(
    changed({ ...old, stock: 1 }, old, { ...old, stock: 0 }).stock,
    0,
    "never below 0",
  );
});
test("a field that was emptied goes, and one changed elsewhere meanwhile stays", () => {
  const before = { ...old, sku: "T", prices: { gold: 4 } };
  const next = { ...before };
  delete next.sku;
  const out = changed({ ...before, name: "Green tea" }, before, next);
  assert.equal("sku" in out, false);
  assert.equal(out.name, "Green tea");
  assert.deepEqual(out.prices, { gold: 4 });
});
test("no screen writes a whole product over a saved one", () => {
  const dir = path.join(__dirname, "../js");
  // New products only. Anything else uses saveProduct, addStock or update.
  const allowed = {
    "app.js": 1,
    "csv-ui.js": 1,
    "stock-link.js": 1,
    "sync.js": 1,
    "integrations/mwakete-ui.js": 2,
  };
  const found = {};
  for (const f of fs.readdirSync(dir, { recursive: true })) {
    if (!f.endsWith(".js")) continue;
    const n = (
      fs
        .readFileSync(path.join(dir, f), "utf8")
        .match(/POSDB\.put\(\s*"products"/g) || []
    ).length;
    if (n) found[f.replace(/\\/g, "/")] = n;
  }
  assert.deepEqual(found, allowed);
});
