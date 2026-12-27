const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../js/category-suggest.js");
const MC = require("../js/marketplace-categories.js");

const categories = MC.BUNDLED.filter((c) => c.id !== "other");
const of = (name, products = []) => S.suggest(name, { products, categories });

test("common product names get the right marketplace category", () => {
  const want = {
    "Sunday SHoes": "Fashion & Beauty",
    "Sandle for male": "Fashion & Beauty",
    "Rice 1kg": "Food & Groceries",
    "Bottled water": "Food & Groceries",
    "Potatoes 2kg": "Food & Groceries",
    "Samsung phone charger": "Electronics & Phones",
    "AA batteries": "Electronics & Phones",
    "Laundry powder": "Home & Living",
    "Cement 40kg bag": "Building & Hardware",
    "Bicycle tyre": "Vehicles & Transport",
    "Fishing net": "Fishing & Marine",
    Kamaimai: "Agriculture & Local Products",
    "Woven baskets": "Handicrafts & Souvenirs",
  };
  for (const [name, label] of Object.entries(want))
    assert.equal(of(name), label, name);
});

test("a phrase beats the single words in it", () => {
  assert.equal(of("Rice cooker"), "Home & Living");
  assert.equal(of("Shoe rack"), "Home & Living");
  assert.equal(of("Solar light"), "Everything Solar");
  assert.equal(of("Solar freezer 100L"), "Everything Solar");
  assert.equal(of("Mosquito net"), "Home & Living");
  assert.equal(of("Car battery"), "Vehicles & Transport");
  assert.equal(of("Chicken feed"), "Agriculture & Local Products");
});

test("unknown, empty and odd names give no suggestion", () => {
  for (const n of [
    "",
    "  ",
    null,
    undefined,
    "Zzyzx 500",
    "Large red",
    "12345",
    "constructor",
    "Shoeshine",
  ])
    assert.equal(of(n), "", String(n));
});

test("the shop's own filing comes before the word list", () => {
  const shop = [
    { name: "Coconut oil 1L", category: "Beauty corner" },
    { name: "Coconut soap", category: "Beauty corner" },
  ];
  assert.equal(of("Coconut scrub", shop), "Beauty corner");
  assert.equal(of("Coconut scrub"), "Agriculture & Local Products");
  assert.equal(
    of("Te Bukia large", [{ name: "Te bukia small", category: "Food" }]),
    "Food",
  );
});

test("shared sizes and colours teach nothing; mixed filing is not trusted", () => {
  assert.equal(
    of("Zzyzx large 1kg", [{ name: "Rice large 1kg", category: "Food" }]),
    "",
  );
  const mixed = [
    { name: "Marlin rope", category: "A" },
    { name: "Marlin poster", category: "B" },
  ];
  assert.equal(of("Marlin toy", mixed), "");
  assert.equal(of("Marlin poster", mixed), "B"); // the exact name still wins
});

test("only categories on the marketplace list are suggested, and renames follow", () => {
  assert.equal(S.suggest("Shoes", { categories: [] }), "");
  assert.equal(
    S.suggest("Shoes", { categories: [{ id: "fashion", label: "Clothing" }] }),
    "Clothing",
  );
  const ids = new Set(categories.map((c) => c.id));
  for (const id of Object.keys(S.WORDS)) assert.ok(ids.has(id), id);
});

test("no word is listed under two categories", () => {
  const seen = new Map();
  for (const [id, text] of Object.entries(S.WORDS))
    for (const w of text.split(",")) {
      const k = S.tokens(w).join(" ");
      assert.ok(!seen.has(k) || seen.get(k) === id, k + " is in two lists");
      seen.set(k, id);
    }
});

test("5,000 products are searched quickly", () => {
  const shop = Array.from({ length: 5000 }, (_, i) => ({
    name: "Item number " + i,
    category: "Misc",
  }));
  const t = Date.now();
  of("Fresh item", shop);
  assert.ok(Date.now() - t < 500);
});
