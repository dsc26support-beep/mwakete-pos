/* MarketplaceCategories — the POS's view of the Mwakete marketplace taxonomy,
 * kept in step with mwakete.com's published list. Covers the offline-safe list,
 * tagging helpers, free-text resolution, and the fetch/cache refresh. Also
 * checks that the Hub resolver (mwakete.js) now recognises the full list. */
const test = require("node:test");
const assert = require("node:assert/strict");
const MC = require("../js/marketplace-categories.js");
const M = require("../js/integrations/mwakete.js");

/* A fresh in-memory localStorage shim per test. */
function memStore() {
  const m = {};
  return {
    getItem: (k) => (k in m ? m[k] : null),
    setItem: (k, v) => {
      m[k] = String(v);
    },
  };
}
const EMPTY = { getItem: () => null, setItem: () => {} };

test("bundled snapshot has the full marketplace taxonomy", () => {
  const ids = MC.BUNDLED.map((c) => c.id);
  // 17 active categories, matching simple-kiri-shop assets/data/marketplace-categories.json.
  assert.equal(ids.length, 17);
  for (const id of [
    "food",
    "fashion",
    "electronics",
    "home",
    "building",
    "vehicles",
    "fishing",
    "agriculture",
    "handicrafts",
    "property",
    "services",
    "education",
    "events",
    "solar",
    "hire",
    "rental",
    "other",
  ])
    assert.ok(ids.includes(id), "missing " + id);
  for (const c of MC.BUNDLED) {
    assert.equal(typeof c.id, "string");
    assert.equal(typeof c.label, "string");
    assert.equal(typeof c.order, "number");
    assert.ok(Array.isArray(c.types));
  }
});

test("list is sorted by order and always usable offline", () => {
  const l = MC.list({ storage: EMPTY });
  assert.equal(l.length, 17);
  for (let i = 1; i < l.length; i++) assert.ok(l[i].order >= l[i - 1].order);
});

test("pickable excludes Other (sellers never file into the catch-all)", () => {
  const p = MC.pickable({ storage: EMPTY });
  assert.equal(p.length, 16);
  assert.ok(!p.some((c) => c.id === "other"));
});

test("byId / labelOf", () => {
  assert.equal(MC.labelOf("solar", { storage: EMPTY }), "Everything Solar");
  assert.equal(MC.labelOf("nope", { storage: EMPTY }), "");
  assert.equal(MC.byId("hire", { storage: EMPTY }).label, "Hire");
  assert.equal(MC.byId("nope", { storage: EMPTY }), null);
});

test("resolve: id or label, case/space-insensitive; never Other; safe from prototype keys", () => {
  const o = { storage: EMPTY };
  assert.equal(MC.resolve("services", o), "services");
  assert.equal(MC.resolve("Hire", o), "hire");
  assert.equal(MC.resolve("  Property & Accommodation  ", o), "property");
  assert.equal(MC.resolve("Food & Groceries", o), "food");
  assert.equal(MC.resolve("other", o), ""); // Other is browse-only, not a tag
  assert.equal(MC.resolve("Other", o), "");
  assert.equal(MC.resolve("constructor", o), ""); // no prototype-key false match
  assert.equal(MC.resolve("", o), "");
  assert.equal(MC.resolve(null, o), "");
  assert.equal(MC.resolve("not a category", o), "");
});

test("clean rejects garbage and keeps well-formed entries", () => {
  assert.equal(MC.clean(null), null);
  assert.equal(MC.clean([]), null);
  assert.equal(MC.clean([{ id: "", label: "x" }, { label: "no id" }]), null);
  const c = MC.clean([
    { id: "food", label: "Food", order: 2, popular: 1, types: ["product", 5] },
  ]);
  assert.equal(c.length, 1);
  assert.equal(c[0].popular, true);
  assert.deepEqual(c[0].types, ["product"]); // non-string type dropped
});

test("refresh fetches, caches, and supersedes the bundled list", async () => {
  const mem = memStore();
  const live = {
    categories: [
      {
        id: "food",
        label: "Food & Groceries",
        order: 1,
        popular: true,
        types: ["product"],
      },
      {
        id: "newcat",
        label: "Brand New",
        order: 5,
        popular: false,
        types: ["product"],
      },
    ],
  };
  const fetchImpl = async (url) => {
    assert.equal(url, MC.URL);
    return { ok: true, json: async () => live };
  };
  const got = await MC.refresh({
    fetchImpl,
    storage: mem,
    now: 1000,
    force: true,
  });
  assert.deepEqual(
    got.map((c) => c.id),
    ["food", "newcat"],
  );
  // Now list() returns the cached live list, not the bundled snapshot.
  assert.deepEqual(
    MC.list({ storage: mem }).map((c) => c.id),
    ["food", "newcat"],
  );
  assert.equal(MC.resolve("Brand New", { storage: mem }), "newcat");
});

test("refresh skips the network while the cache is fresh, and re-fetches when stale", async () => {
  const mem = memStore();
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return {
      ok: true,
      json: async () => ({
        categories: [{ id: "food", label: "Food", order: 1 }],
      }),
    };
  };
  await MC.refresh({ fetchImpl, storage: mem, now: 1000, force: true });
  assert.equal(calls, 1);
  await MC.refresh({ fetchImpl, storage: mem, now: 1000 + 60 * 1000 }); // within a day -> skip
  assert.equal(calls, 1);
  await MC.refresh({ fetchImpl, storage: mem, now: 1000 + 2 * MC.MAX_AGE_MS }); // stale -> fetch
  assert.equal(calls, 2);
});

test("refresh never throws: offline, bad status and parse errors fall back", async () => {
  // No fetch available at all.
  assert.equal(
    (await MC.refresh({ storage: EMPTY, fetchImpl: null })).length,
    17,
  );
  // Non-ok HTTP.
  const bad = await MC.refresh({
    storage: EMPTY,
    force: true,
    fetchImpl: async () => ({ ok: false }),
  });
  assert.equal(bad.length, 17);
  // fetch throws (network down).
  const thrown = await MC.refresh({
    storage: EMPTY,
    force: true,
    fetchImpl: async () => {
      throw new Error("network");
    },
  });
  assert.equal(thrown.length, 17);
  // Garbage body -> keep bundled.
  const garbage = await MC.refresh({
    storage: EMPTY,
    force: true,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ categories: "nope" }),
    }),
  });
  assert.equal(garbage.length, 17);
});

test("the Hub resolver (mwakete.js) now recognises the full marketplace list", () => {
  // These were MISSING from the POS's old hardcoded 11-category list.
  assert.equal(M.marketplaceCategory("Services"), "services");
  assert.equal(M.marketplaceCategory("hire"), "hire");
  assert.equal(M.marketplaceCategory("Property & Accommodation"), "property");
  assert.equal(M.marketplaceCategory("Education & Jobs"), "education");
  assert.equal(M.marketplaceCategory("rental"), "rental");
  // Still works for the old ones, synonyms, and still refuses non-categories.
  assert.equal(M.marketplaceCategory("Food & Groceries"), "food");
  assert.equal(M.marketplaceCategory("Clothing"), "fashion"); // synonym layer kept
  assert.equal(M.marketplaceCategory("constructor"), "");
  assert.equal(M.marketplaceCategory("other"), ""); // unchanged: Other is not a tag
});


/* --- Name-ranked category suggestions (quick-picks under the Category field) --- */

const S = () => ({ storage: EMPTY });

test("suggest() ranks the best marketplace category by the product NAME", () => {
  const top = (n) => MC.suggest(n, S())[0].id;
  assert.equal(top("Fiji Water"), "food"); // bottled drink -> Food & Groceries
  assert.equal(top("bottled drinking water 1.5L"), "food");
  assert.equal(top("Samsung phone charger"), "electronics");
  assert.equal(top("mens t-shirt"), "fashion");
  assert.equal(top("cement 20kg bag"), "building");
  assert.equal(top("fishing hook pack"), "fishing");
  assert.equal(top("school exercise book"), "education");
  assert.equal(top("solar panel 100W"), "solar");
});

test("suggest() returns at most ~6, never Other, and no duplicates", () => {
  const list = MC.suggest("phone charger cable", S());
  assert.ok(list.length <= 6, "at most 6 by default");
  assert.ok(!list.some((c) => c.id === "other"), "never suggests Other");
  const ids = list.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, "no duplicate categories");
  // honours an explicit limit
  assert.equal(MC.suggest("phone", { storage: EMPTY, limit: 3 }).length, 3);
});

test("suggest() still offers helpful picks when the name does not match", () => {
  // Empty name -> fall back to popular categories so the picks are never blank.
  const empty = MC.suggest("", S());
  assert.ok(empty.length >= 1 && empty.length <= 6);
  assert.ok(
    empty.every((c) => c.id !== "other"),
    "fallback never includes Other",
  );
  assert.ok(
    empty.some((c) => c.popular),
    "fallback leads with popular categories",
  );
  // A name with no keyword at all still returns a full set (padded, never empty).
  const none = MC.suggest("zzzqqq xyzzy", S());
  assert.equal(none.length, 6);
});

test("suggest() leaves free text and the full list intact (ids resolve back)", () => {
  // Every suggested label still resolves through the normal free-text resolver,
  // so tapping a chip writes a value the Hub can map - and typing your own works.
  for (const c of MC.suggest("fish net", S()))
    assert.equal(MC.resolve(c.label, S()), c.id);
  // The full pickable taxonomy is still reachable (suggest never shrinks it).
  assert.equal(MC.pickable(S()).length, 16); // 17 bundled minus "Other"
});
