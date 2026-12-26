/* MarketplaceCategories — the Mwakete marketplace category taxonomy, shared with
 * mwakete.com so POS products tag onto the SAME list shoppers browse there, and
 * the Integration Hub can match a POS item to a marketplace category cleanly.
 *
 * ONE SOURCE OF TRUTH lives on the marketplace. mwakete.com publishes the list
 * (generated from a single array; see simple-kiri-shop tools/build-categories.js)
 * as static JSON at:
 *   https://mwakete.com/assets/data/marketplace-categories.json
 * The POS fetches it and caches it, so a category added on the marketplace
 * reaches the POS with NO POS release.
 *
 * OFFLINE-SAFE. BUNDLED below is a snapshot of that published file so the POS
 * works fully offline and on first run; refresh() replaces it with the live
 * list whenever the network allows, and the cached list is used from then on.
 * This module never throws on a bad network and never needs the network to
 * return a usable list.
 *
 * No DOM, no app dependencies. Unit-tested in Node (tests/marketplace-categories.test.js).
 */
(function (root) {
  const URL = "https://mwakete.com/assets/data/marketplace-categories.json";
  const STORAGE_KEY = "mwk_marketplace_categories_v1";
  const MAX_AGE_MS = 24 * 60 * 60 * 1000; // refresh at most once a day

  // Fallback snapshot of the published list. Kept in step with mwakete.com;
  // tests/marketplace-categories.test.js checks its shape and ids. A successful
  // refresh() supersedes this with the live list.
  const BUNDLED = [
    {
      id: "food",
      label: "Food & Groceries",
      order: 1,
      popular: true,
      types: ["product", "service"],
    },
    {
      id: "fashion",
      label: "Fashion & Beauty",
      order: 2,
      popular: true,
      types: ["product", "service"],
    },
    {
      id: "electronics",
      label: "Electronics & Phones",
      order: 3,
      popular: true,
      types: ["product", "rental", "service"],
    },
    {
      id: "home",
      label: "Home & Living",
      order: 4,
      popular: true,
      types: ["product", "rental", "service"],
    },
    {
      id: "building",
      label: "Building & Hardware",
      order: 5,
      popular: false,
      types: ["product", "rental", "service"],
    },
    {
      id: "vehicles",
      label: "Vehicles & Transport",
      order: 6,
      popular: true,
      types: ["product", "rental", "service"],
    },
    {
      id: "fishing",
      label: "Fishing & Marine",
      order: 7,
      popular: false,
      types: ["product", "rental", "service"],
    },
    {
      id: "agriculture",
      label: "Agriculture & Local Products",
      order: 8,
      popular: false,
      types: ["product", "service"],
    },
    {
      id: "handicrafts",
      label: "Handicrafts & Souvenirs",
      order: 9,
      popular: false,
      types: ["product"],
    },
    {
      id: "property",
      label: "Property & Accommodation",
      order: 10,
      popular: false,
      types: ["rental", "service"],
    },
    {
      id: "services",
      label: "Services",
      order: 11,
      popular: true,
      types: ["service"],
    },
    {
      id: "education",
      label: "Education & Jobs",
      order: 12,
      popular: false,
      types: ["service"],
    },
    {
      id: "events",
      label: "Events & Travel",
      order: 13,
      popular: false,
      types: ["product", "rental", "service"],
    },
    {
      id: "solar",
      label: "Everything Solar",
      order: 14,
      popular: true,
      types: ["product", "rental", "service"],
    },
    {
      id: "hire",
      label: "Hire",
      order: 15,
      popular: true,
      types: ["rental", "service"],
    },
    {
      id: "rental",
      label: "Rental",
      order: 16,
      popular: true,
      types: ["rental"],
    },
    {
      id: "other",
      label: "Other",
      order: 99,
      popular: false,
      types: ["product", "rental", "service"],
    },
  ];

  /* Accept only well-formed entries; returns a sorted array, or null if nothing usable. */
  function clean(raw) {
    if (!Array.isArray(raw)) return null;
    const out = [];
    for (const c of raw) {
      if (
        !c ||
        typeof c.id !== "string" ||
        !c.id ||
        typeof c.label !== "string" ||
        !c.label
      )
        continue;
      out.push({
        id: c.id,
        label: c.label,
        order: Number.isFinite(c.order) ? c.order : 999,
        popular: !!c.popular,
        types: Array.isArray(c.types)
          ? c.types.filter((t) => typeof t === "string")
          : [],
      });
    }
    return out.length ? out.slice().sort((a, b) => a.order - b.order) : null;
  }

  function store(opts) {
    if (opts && opts.storage) return opts.storage;
    try {
      return typeof localStorage !== "undefined" ? localStorage : null;
    } catch (e) {
      return null; // some browsers throw on localStorage in private mode
    }
  }

  function cached(opts) {
    const s = store(opts);
    if (!s) return null;
    try {
      const raw = s.getItem(STORAGE_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      const list = clean(obj && obj.categories);
      return list ? { list: list, at: Number(obj.at) || 0 } : null;
    } catch (e) {
      return null;
    }
  }

  /* The best list the POS has right now: the cached live list if present, else
   * the bundled snapshot. Always returns a usable array (sorted by order). */
  function list(opts) {
    const c = cached(opts);
    return (c && c.list) || BUNDLED.slice();
  }

  /* The list a seller may TAG a product with: everything except "Other", which
   * the marketplace does not offer to sellers either (it is a browse-only
   * catch-all, not a place to file something). */
  function pickable(opts) {
    return list(opts).filter((c) => c.id !== "other");
  }

  function byId(id, opts) {
    const k = String(id == null ? "" : id);
    return list(opts).find((c) => c.id === k) || null;
  }

  function labelOf(id, opts) {
    const c = byId(id, opts);
    return c ? c.label : "";
  }

  /* Free-text category -> marketplace id, or "" if it is not one. Matches an id
   * or a label, case-insensitive; never resolves "Other". Scans the array (not
   * an object lookup) so prototype keys like "constructor" can never match. */
  function resolve(text, opts) {
    const t = String(text == null ? "" : text)
      .trim()
      .toLowerCase();
    if (!t) return "";
    for (const c of list(opts)) {
      if (c.id === "other") continue;
      if (t === c.id.toLowerCase() || t === c.label.toLowerCase()) return c.id;
    }
    return "";
  }

  /* True when the cached list is present and younger than MAX_AGE_MS. */
  function fresh(opts) {
    const c = cached(opts);
    const now = (opts && opts.now) || Date.now();
    return !!(c && c.at && now - c.at < MAX_AGE_MS);
  }

  /* Best-effort fetch + cache of the published list. NEVER throws; returns the
   * list it ends with (live on success, otherwise cached/bundled). Skips the
   * network when the cache is still fresh unless opts.force. opts.fetchImpl /
   * opts.storage / opts.now / opts.url / opts.force are for tests. */
  async function refresh(opts) {
    opts = opts || {};
    if (!opts.force && fresh(opts)) return list(opts);
    const doFetch =
      opts.fetchImpl ||
      (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    if (!doFetch) return list(opts);
    try {
      const res = await doFetch(opts.url || URL, { method: "GET" });
      if (!res || !res.ok) return list(opts);
      const data = await res.json();
      const cleaned = clean(data && data.categories);
      if (!cleaned) return list(opts);
      const s = store(opts);
      if (s) {
        try {
          s.setItem(
            STORAGE_KEY,
            JSON.stringify({ at: opts.now || Date.now(), categories: cleaned }),
          );
        } catch (e) {
          // out of quota or disabled - the returned list is still usable
        }
      }
      return cleaned;
    } catch (e) {
      return list(opts);
    }
  }

  const api = {
    URL,
    STORAGE_KEY,
    MAX_AGE_MS,
    BUNDLED,
    clean,
    list,
    pickable,
    byId,
    labelOf,
    resolve,
    fresh,
    refresh,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MarketplaceCategories = api;
})(typeof window !== "undefined" ? window : globalThis);
