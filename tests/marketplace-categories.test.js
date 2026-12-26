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

test("suggest ranks marketplace categories by the typed product name", () => {
  const o = { storage: EMPTY }; // uses the bundled snapshot
  const ids = (name, n) => MC.suggest(name, o, n).map((c) => c.id);

  // A clear everyday name puts the right category first.
  assert.equal(ids("Fiji Water")[0], "food");
  assert.equal(ids("Samsung phone charger")[0], "electronics");
  assert.equal(ids("Solar panel")[0], "solar");
  assert.equal(ids("Fishing hook")[0], "fishing");
  assert.equal(ids("School exercise book")[0], "education");
  assert.equal(ids("Ladies dress")[0], "fashion");

  // Exactly ~6 quick-picks, drawn only from the real pickable list.
  const picks = MC.suggest("Fiji Water", o, 6);
  assert.equal(picks.length, 6);
  const pickableIds = MC.pickable(o).map((c) => c.id);
  for (const c of picks) {
    assert.ok(typeof c.id === "string" && typeof c.label === "string");
    assert.ok(pickableIds.includes(c.id), c.id + " is a real category");
  }
});

test("suggest never offers Other and never duplicates", () => {
  const o = { storage: EMPTY };
  for (const name of ["", "Fiji Water", "zzz nothing matches", "Solar panel"]) {
    const picks = MC.suggest(name, o, 6);
    const seen = new Set();
    for (const c of picks) {
      assert.notEqual(c.id, "other", "Other is browse-only, never suggested");
      assert.ok(!seen.has(c.id), "no duplicate: " + c.id);
      seen.add(c.id);
    }
  }
});

test("suggest always fills quick-picks, even with no name or no match", () => {
  const o = { storage: EMPTY };
  // Empty / non-matching names still return prominent picks so there is always
  // something to tap; the most popular categories lead.
  assert.equal(MC.suggest("", o, 6).length, 6);
  assert.equal(MC.suggest("qwxyz", o, 6).length, 6);
  assert.equal(MC.suggest("", o, 6)[0].id, "food"); // most prominent (order 1, popular)
  // The limit is honoured.
  assert.equal(MC.suggest("Fiji Water", o, 3).length, 3);
  assert.equal(MC.suggest("Fiji Water", o, 1)[0].id, "food");
});

test("suggest matches whole words, not misleading substrings", () => {
  const o = { storage: EMPTY };
  // "tea" is a Food keyword, but "steam" must not match it by substring, so
  // "Steam iron" is driven by "iron" (Building), not forced to Food.
  const ids = MC.suggest("Steam iron", o, 6).map((c) => c.id);
  assert.equal(ids.length, 6);
  assert.ok(ids.includes("building"), "iron -> Building & Hardware");
  assert.notEqual(ids[0], "food", "no false Food match from 'steam'");
});
