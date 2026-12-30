/* Tests for the one-time "Import my Mwakete products" catalogue sync-down:
 * the SKU/barcode/variant matcher and the idempotent, non-destructive planner.
 * Pure module, so no DOM/DB/network is needed. */
const test = require("node:test");
const assert = require("node:assert/strict");
const CI = require("../js/integrations/catalogue-import.js");
const MW = require("../js/integrations/mwakete.js");

/* A POS-shaped listing like MwaketeIntegration.listOwnerProducts returns. */
function listing(over) {
  return Object.assign(
    {
      name: "Item",
      price: 10,
      stock: 5,
      barcode: "",
      sku: "",
      category: "",
      image: "",
      mwaketeProductId: "",
      mwaketeVariantId: "",
      variantCount: 1,
      stockTracked: true,
    },
    over || {},
  );
}

test("buildPlan seeds an empty POS: every identifiable listing is imported", () => {
  const listings = [
    listing({ name: "Rice", sku: "RICE1", mwaketeProductId: "p1" }),
    listing({ name: "Beans", barcode: "BN2", mwaketeProductId: "p2" }),
  ];
  const plan = CI.buildPlan(listings, []);
  assert.equal(plan.counts.toImport, 2);
  assert.equal(plan.counts.skipped, 0);
  assert.equal(plan.counts.needIdentifier, 0);
  assert.deepEqual(plan.toImport.map((t) => t.name).sort(), ["Beans", "Rice"]);
});

test("matches by SKU and skips (never overwrites) the local product", () => {
  const local = [
    { id: "local-1", name: "My Rice", sku: "RICE1", price: 8, stock: 99 },
  ];
  const plan = CI.buildPlan(
    [listing({ name: "Rice", sku: "RICE1", mwaketeProductId: "p1" })],
    local,
  );
  assert.equal(plan.counts.toImport, 0);
  assert.equal(plan.counts.skipped, 1);
  assert.equal(plan.skipped[0].matchedBy, "sku");
  assert.equal(plan.skipped[0].localName, "My Rice");
  // Non-destructive: the local product object is untouched.
  assert.equal(local[0].price, 8);
  assert.equal(local[0].stock, 99);
});

test("matches by barcode when there is no SKU", () => {
  const local = [{ id: "l2", name: "Local", barcode: "BN2" }];
  const plan = CI.buildPlan(
    [listing({ barcode: "BN2", mwaketeProductId: "p2" })],
    local,
  );
  assert.equal(plan.counts.skipped, 1);
  assert.equal(plan.skipped[0].matchedBy, "barcode");
});

test("matches by marketplace variant id when there is no SKU or barcode", () => {
  const local = [{ id: "l3", name: "Local", mwaketeVariantId: "v9" }];
  const plan = CI.buildPlan(
    [listing({ mwaketeVariantId: "v9", mwaketeProductId: "p3" })],
    local,
  );
  assert.equal(plan.counts.skipped, 1);
  assert.equal(plan.skipped[0].matchedBy, "variant");
});

test("a code in either POS field matches (sku<->barcode cross-check)", () => {
  // listing carries its code in `barcode` (as marketplaceToPosProduct does),
  // the local product has it in `sku`.
  const local = [{ id: "l4", name: "Local", sku: "CODE9" }];
  const plan = CI.buildPlan(
    [listing({ barcode: "CODE9", mwaketeProductId: "p4" })],
    local,
  );
  assert.equal(plan.counts.skipped, 1);
  assert.equal(plan.skipped[0].matchedBy, "sku");
});

test("code match is case- and space-insensitive", () => {
  const local = [{ id: "l5", name: "Local", sku: " ab-1 " }];
  const plan = CI.buildPlan(
    [listing({ sku: "AB-1", mwaketeProductId: "p5" })],
    local,
  );
  assert.equal(plan.counts.skipped, 1);
});

test("the same name as a product here: left out and named, never a second one", () => {
  const local = [
    { id: "l6", name: "Salt", sku: "OTHER", price: 8 },
    { id: "l7", name: "Tea", price: 3 },
  ];
  const plan = CI.buildPlan(
    [
      listing({ name: " salt ", sku: "S1", price: 1, mwaketeProductId: "p6" }),
      listing({ name: "Tea", price: 3, mwaketeProductId: "p7" }),
      listing({ name: "Rice", sku: "RICE1", mwaketeProductId: "p8" }),
    ],
    local,
  );
  assert.deepEqual(
    plan.toImport.map((t) => t.name),
    ["Rice"],
  );
  assert.deepEqual(
    plan.sameName.map((t) => t.name),
    ["salt", "Tea"],
    "another price, the same price, or no code: all are named",
  );
  assert.equal(plan.counts.sameName, 2);
  assert.equal(plan.counts.skipped, 0, "it is not told as already in the till");
  assert.equal(plan.counts.needIdentifier, 0);
});

test("the same name is no reason when the product here is another one online, or put away", () => {
  const two = [
    listing({ name: "Rice", sku: "SMALL", mwaketeProductId: "p1" }),
    listing({ name: "Rice", sku: "LARGE", mwaketeProductId: "p2" }),
  ];
  const names = (local, list) =>
    CI.buildPlan(list || two, local).toImport.map((t) => t.identifier);
  assert.deepEqual(names([]), ["small", "large"], "two online, none here");
  assert.deepEqual(
    names([{ id: "a", name: "Rice", sku: "SMALL" }]),
    ["large"],
    "the one here is the small one, by its code",
  );
  assert.deepEqual(
    names([{ id: "a", name: "Rice", sku: "SMALL" }], [two[1], two[0]]),
    ["large"],
    "in any order",
  );
  assert.deepEqual(
    names([{ id: "mw_p1", name: "Rice", mwaketeProductId: "p1" }]),
    ["large"],
    "the one here is linked already",
  );
  assert.deepEqual(
    names([{ id: "a", name: "Rice", archived: true }]),
    ["small", "large"],
    "an archived one does not count",
  );
});

test("summarize tells how many were left out for their name", () => {
  assert.equal(
    CI.summarize({ toImport: 3, skipped: 2, needIdentifier: 0, sameName: 1 }),
    "Imported 3, skipped 2, 1 left out for the same name.",
  );
});

test("an already-linked product is skipped even if its code changed (link guard)", () => {
  const local = [
    { id: "mw_p7", name: "Local", mwaketeProductId: "p7", sku: "OLDCODE" },
  ];
  const plan = CI.buildPlan(
    [listing({ sku: "NEWCODE", mwaketeProductId: "p7" })],
    local,
  );
  assert.equal(plan.counts.skipped, 1);
  assert.equal(plan.skipped[0].matchedBy, "link");
});

test("a listing with no SKU, barcode or variant id is flagged need-identifier", () => {
  const plan = CI.buildPlan(
    [
      listing({
        name: "Mystery",
        sku: "",
        barcode: "",
        mwaketeVariantId: "",
        variantCount: 2,
        mwaketeProductId: "p8",
      }),
    ],
    [],
  );
  assert.equal(plan.counts.toImport, 0);
  assert.equal(plan.counts.needIdentifier, 1);
  assert.equal(plan.needIdentifier[0].name, "Mystery");
});

test("is idempotent: a second run imports nothing", () => {
  const listings = [
    listing({ name: "Rice", sku: "RICE1", mwaketeProductId: "p1" }),
    listing({ name: "Beans", barcode: "BN2", mwaketeProductId: "p2" }),
  ];
  const first = CI.buildPlan(listings, []);
  assert.equal(first.counts.toImport, 2);
  // Apply the writes to the POS, then run again with the same listings.
  const local = first.toImport.map((t) => t.record);
  const second = CI.buildPlan(listings, local);
  assert.equal(second.counts.toImport, 0, "nothing new on the second run");
  assert.equal(second.counts.skipped, 2);
});

test("record ids are stable and derived from the marketplace id", () => {
  const rec = CI.importRecord(
    listing({ sku: "RICE1", mwaketeProductId: "p1" }),
  );
  assert.equal(rec.id, "mw_p1");
  assert.equal(CI.recordIdFor(listing({ mwaketeProductId: "p1" })), "mw_p1");
  assert.equal(
    CI.recordIdFor(listing({ mwaketeProductId: "", mwaketeVariantId: "v2" })),
    "mwv_v2",
  );
  assert.equal(
    CI.recordIdFor(
      listing({ mwaketeProductId: "", mwaketeVariantId: "", sku: "S3" }),
    ),
    "mwsku_s3",
  );
});

test("de-duplicates two listings that resolve to the same record", () => {
  const listings = [
    listing({ name: "Rice A", sku: "RICE1", mwaketeProductId: "p1" }),
    listing({ name: "Rice B", sku: "RICE1b", mwaketeProductId: "p1" }),
  ];
  const plan = CI.buildPlan(listings, []);
  assert.equal(plan.counts.toImport, 1);
  assert.equal(plan.counts.skipped, 1);
  assert.equal(plan.skipped[0].matchedBy, "duplicate");
});

test("maps category to the shared marketplace taxonomy; keeps unknown text", () => {
  const known = CI.importRecord(
    listing({ sku: "A", mwaketeProductId: "p1", category: "food" }),
  );
  assert.equal(known.category, "Food & Groceries");
  const byLabel = CI.importRecord(
    listing({
      sku: "B",
      mwaketeProductId: "p2",
      category: "Electronics & Phones",
    }),
  );
  assert.equal(byLabel.category, "Electronics & Phones");
  const unknown = CI.importRecord(
    listing({ sku: "C", mwaketeProductId: "p3", category: "Widgets" }),
  );
  assert.equal(
    unknown.category,
    "Widgets",
    "an unknown category is kept, never invented",
  );
  assert.equal(CI.mapCategory(""), "");
});

test("importRecord stamps the source and seeds the stock base for a tracked single variety", () => {
  const rec = CI.importRecord(
    listing({
      sku: "A",
      mwaketeProductId: "p1",
      stock: 7,
      stockTracked: true,
      mwaketeVariantId: "v1",
      variantCount: 1,
    }),
  );
  assert.equal(rec.importedFrom, "mwakete-catalogue");
  assert.equal(rec.mwaketeProductId, "p1");
  assert.equal(
    rec.mwaketeStockBase,
    7,
    "both sides start from the same count so later sync works",
  );
  assert.equal(rec.stock, 7);
});

test("works end-to-end from a RAW marketplace item via marketplaceToPosProduct", () => {
  const raw = {
    productId: "p100",
    name: "Tinned Fish",
    category: "food",
    variants: [{ variantId: "v100", sku: "FISH1", price: 3.5, stockQty: 12 }],
  };
  const shaped = MW.marketplaceToPosProduct(raw);
  const plan = CI.buildPlan([shaped], []);
  assert.equal(plan.counts.toImport, 1);
  const rec = plan.toImport[0].record;
  assert.equal(rec.id, "mw_p100");
  assert.equal(rec.name, "Tinned Fish");
  assert.equal(rec.price, 3.5);
  assert.equal(rec.barcode, "FISH1");
  assert.equal(rec.category, "Food & Groceries");
  assert.equal(rec.mwaketeVariantId, "v100");
});

test("summarize reads imported N, skipped M, P need a code", () => {
  assert.equal(
    CI.summarize({ toImport: 3, skipped: 2, needIdentifier: 1 }),
    "Imported 3, skipped 2, 1 needs a code.",
  );
  assert.equal(
    CI.summarize({ toImport: 5, skipped: 0, needIdentifier: 0 }),
    "Imported 5, skipped 0.",
  );
  assert.equal(
    CI.summarize({ toImport: 0, skipped: 0, needIdentifier: 2 }),
    "Imported 0, skipped 0, 2 need a code.",
  );
});

test("tolerates empty, null and odd listings without throwing", () => {
  const plan = CI.buildPlan(
    [null, undefined, listing({ sku: "A", mwaketeProductId: "p1" })],
    null,
  );
  assert.equal(plan.counts.toImport, 1);
  assert.equal(plan.counts.total, 3);
});
