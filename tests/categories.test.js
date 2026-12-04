// CategoryCore: Mwakete's 16 categories, keyword suggestion, the one-time move plan, CSV mapping, till order.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../js/categories.js");
const T = require("../js/till.js");
const CSV = require("../js/csv.js");

const MWAKETE = [
  ["food", "Food & Groceries"],
  ["fashion", "Fashion & Beauty"],
  ["electronics", "Electronics & Phones"],
  ["home", "Home & Living"],
  ["building", "Building & Hardware"],
  ["vehicles", "Vehicles & Transport"],
  ["fishing", "Fishing & Marine"],
  ["agriculture", "Agriculture & Local Products"],
  ["handicrafts", "Handicrafts & Souvenirs"],
  ["property", "Property & Accommodation"],
  ["services", "Services"],
  ["education", "Education & Jobs"],
  ["events", "Events & Travel"],
  ["solar", "Everything Solar"],
  ["hire", "Hire"],
  ["rental", "Rental"],
];

test("the list is exactly Mwakete's 16 seller categories, in Mwakete's order", () => {
  assert.deepEqual(
    C.LIST.map((c) => [c.id, c.label]),
    MWAKETE,
  );
  assert.ok(!C.LIST.some((c) => c.id === "featured" || c.id === "other"));
});

test("every label fits the 40 character product limit", () => {
  for (const c of C.LIST) assert.ok(c.label.length <= 40);
});

test("idOf and match", () => {
  assert.equal(C.idOf("food & groceries"), "food");
  assert.equal(C.idOf("EVERYTHING SOLAR"), "solar");
  assert.equal(C.idOf("Drinks"), "");
  assert.equal(C.match("groceries"), "Food & Groceries");
  assert.equal(C.match("Hardware"), "Building & Hardware");
  assert.equal(C.match("rentals"), "Rental");
  assert.equal(C.match("Drinks"), "");
  assert.equal(C.isListed("Services"), true);
  assert.equal(C.isListed("services "), true);
});

test("suggest picks a clear winner and never guesses", () => {
  assert.equal(C.suggest("Rice 5kg").id, "food");
  assert.equal(C.suggest("Tin fish").id, "food");
  assert.equal(C.suggest("Samsung phone charger").id, "electronics");
  assert.equal(C.suggest("Solar panel 100W").id, "solar");
  assert.equal(C.suggest("Cement bag").id, "building");
  assert.equal(C.suggest("Fishing net").id, "fishing");
  assert.equal(C.suggest("Pandanus mat souvenir").id, "handicrafts");
  assert.equal(C.suggest("Price tag"), null); // "rice" must not match inside "price"
  assert.equal(C.suggest("Widget"), null);
  assert.equal(C.suggest(""), null);
  assert.equal(C.suggest(null), null);
  // tie between two categories = no suggestion
  assert.equal(C.suggest("coconut"), null);
});

test("plan: moves clear matches, leaves the rest, ignores listed and empty", () => {
  const products = [
    { id: "1", name: "Coke 600ml", category: "Drinks" },
    { id: "2", name: "Thing", category: "Misc" },
    { id: "3", name: "Rice", category: "Food & Groceries" },
    { id: "4", name: "Bread" },
    { id: "5", name: "Cement", category: "hardware" },
    { id: "6", name: "Tea", category: "Drinks" },
  ];
  const r = C.plan(products);
  assert.deepEqual(
    r.changes.map((c) => [c.id, c.from, c.to]),
    [
      ["1", "Drinks", "Food & Groceries"],
      ["5", "hardware", "Building & Hardware"],
      ["6", "Drinks", "Food & Groceries"],
    ],
  );
  assert.equal(r.kept, 1); // "Misc" stays as typed
});

test("plan is idempotent once applied", () => {
  const products = [{ id: "1", name: "Coke", category: "Drinks" }];
  const first = C.plan(products);
  const moved = products.map((p) => ({ ...p, category: first.changes[0].to }));
  assert.equal(C.plan(moved).changes.length, 0);
});

test("optionsHtml: 16 categories, blank option, legacy text kept and marked", () => {
  const esc = (s) => String(s).replace(/&/g, "&amp;");
  const html = C.optionsHtml(esc, "Drinks", "Drinks");
  assert.equal((html.match(/<option/g) || []).length, 18);
  assert.match(html, /value="Drinks" selected>Drinks \(not on Mwakete list\)/);
  const plain = C.optionsHtml(esc, "", "");
  assert.equal((plain.match(/<option/g) || []).length, 17);
  assert.match(plain, /Food &amp; Groceries/);
});

test("till rail lists categories in Mwakete order, typed ones after", () => {
  const rail = T.categories([
    { id: "a", name: "A", category: "Zebra stuff" },
    { id: "b", name: "B", category: "Everything Solar" },
    { id: "c", name: "C", category: "Food & Groceries" },
    { id: "d", name: "D", category: "Another typed" },
  ]);
  assert.deepEqual(
    rail.map((c) => c.label),
    [
      "All products",
      "Food & Groceries",
      "Everything Solar",
      "Another typed",
      "Zebra stuff",
    ],
  );
});

test("csv import maps categories to Mwakete's list and counts unmatched ones", () => {
  const rows = [
    ["Rice 5kg", "10", "Groceries"],
    ["Mystery", "5", "Gadgets"],
    ["Solar lamp", "20", ""],
  ];
  const r = CSV.buildImport(
    rows,
    { name: 0, price: 1, category: 2, sku: -1, stock: -1, reorderLevel: -1 },
    [],
  );
  assert.equal(r.ok, true);
  const cat = (n) => r.items.find((i) => i.name === n).product.category;
  assert.equal(cat("Rice 5kg"), "Food & Groceries");
  assert.equal(cat("Mystery"), undefined);
  assert.equal(cat("Solar lamp"), undefined); // a blank cell is never filled in from the name
  assert.equal(r.unmatchedCategories, 1);
});
