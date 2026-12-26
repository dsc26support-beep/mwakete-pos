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

  /* Keyword hints that map everyday product words to a marketplace category id.
   * These are RANKING AIDS for the name-based suggestions below, NOT a second
   * copy of the taxonomy: the categories themselves still come only from the one
   * list above (BUNDLED / the live cache), and suggest() never returns an id that
   * is not in that list. Adding a category on the marketplace still needs no POS
   * change; at worst a brand-new id has no hints yet and simply ranks lower. */
  const KEYWORDS = {
    food: ["water", "drink", "drinks", "soda", "juice", "milk", "rice", "sugar", "flour", "bread", "snack", "biscuit", "tea", "coffee", "oil", "salt", "noodle", "noodles", "can", "canned", "grocery", "groceries", "food", "beer", "wine", "cola", "chips", "egg", "eggs", "meat", "sauce", "spice", "beverage", "bottle", "bottled"],
    fashion: ["clothes", "clothing", "shirt", "tshirt", "dress", "shoe", "shoes", "sandal", "sandals", "beauty", "makeup", "cosmetic", "cosmetics", "perfume", "bag", "handbag", "jewel", "jewellery", "jewelry", "watch", "hat", "fabric", "cloth", "lipstick", "cream", "hair", "sunglasses"],
    electronics: ["phone", "mobile", "smartphone", "charger", "cable", "laptop", "computer", "tv", "television", "radio", "speaker", "headphone", "headphones", "earphone", "earphones", "earbuds", "battery", "batteries", "electronic", "electronics", "tablet", "camera", "usb", "memory", "powerbank", "power bank", "fan", "appliance"],
    home: ["furniture", "chair", "table", "bed", "mattress", "kitchen", "cookware", "pot", "pan", "plate", "cup", "mug", "bucket", "broom", "mat", "curtain", "pillow", "towel", "detergent", "soap", "home", "decor", "lamp", "utensil", "blanket", "sheet"],
    building: ["cement", "timber", "nail", "nails", "paint", "pipe", "tool", "tools", "hammer", "screw", "hardware", "roofing", "iron", "steel", "wood", "plywood", "brick", "sand", "gravel", "drill", "saw", "wire", "tile"],
    vehicles: ["car", "truck", "bike", "motorbike", "motorcycle", "scooter", "tyre", "tire", "vehicle", "engine", "bicycle", "fuel", "transport", "helmet", "spare part"],
    fishing: ["fishing", "hook", "net", "reel", "bait", "tackle", "line", "marine", "boat", "outboard", "anchor", "rod", "lure"],
    agriculture: ["seed", "seeds", "plant", "crop", "fertilizer", "fertiliser", "farm", "agriculture", "livestock", "pig", "chicken", "copra", "taro", "cassava", "vegetable", "fruit", "produce", "coconut"],
    handicrafts: ["handicraft", "souvenir", "craft", "carving", "shell", "weave", "woven", "handmade", "artisan", "necklace"],
    property: ["property", "house", "land", "accommodation", "apartment", "lodge", "guesthouse", "room"],
    services: ["service", "services", "repair", "install", "installation", "consulting", "labour", "labor"],
    education: ["book", "books", "education", "school", "course", "training", "stationery", "pen", "pencil", "notebook", "tuition", "exercise book"],
    events: ["event", "events", "ticket", "travel", "tour", "party", "catering", "wedding", "flight", "decoration"],
    solar: ["solar", "panel", "inverter", "pv", "photovoltaic", "solar panel", "solar light"],
    hire: ["hire", "hiring"],
    rental: ["rental", "rent", "lease"],
  };

  /* Lowercase words of a product name, length >= 2 (drops "a", stray letters). */
  function nameTokens(name) {
    return String(name == null ? "" : name)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 1);
  }

  /* How well one category fits a typed product name. Exact label match wins;
   * then a token that equals a label word; then a keyword hit (single-word
   * keywords match whole tokens, allowing a simple plural "s"; multi-word
   * keywords match against the whole name). Substring matching is avoided so
   * "steam" never matches "tea". */
  function scoreCategory(c, toks, full) {
    let s = 0;
    const label = String(c.label || "").toLowerCase();
    const labelWords = label.split(/[^a-z0-9]+/).filter(Boolean);
    if (full && label && full.includes(label)) s += 5;
    for (const t of toks) if (labelWords.includes(t)) s += 3;
    const kws = KEYWORDS[c.id] || [];
    for (const kw of kws) {
      if (kw.indexOf(" ") >= 0) {
        if (full && full.includes(kw)) s += 3;
      } else if (toks.some((t) => t === kw || t === kw + "s" || t + "s" === kw)) {
        s += 2;
      }
    }
    return s;
  }

  /* The best few marketplace categories to offer as quick-picks for a typed
   * product name, best first (e.g. "Fiji Water" -> Food & Groceries). Ranked by
   * fit, then by popularity, then by the taxonomy order. Always returns up to
   * `limit` (default 6) PICKABLE categories: when the name matches few or none,
   * the list is topped up with the most prominent categories so there is always
   * something useful to tap. Free text and the full datalist stay available in
   * the UI; this only surfaces likely matches. */
  function suggest(name, opts, limit) {
    const n = Math.max(1, Number(limit) || 6);
    const cats = pickable(opts);
    const toks = nameTokens(name);
    const full = String(name == null ? "" : name)
      .toLowerCase()
      .trim();
    const prominence = (a, b) =>
      Number(b.popular) - Number(a.popular) || a.order - b.order;
    const scored = cats
      .map((c) => ({ c: c, s: toks.length ? scoreCategory(c, toks, full) : 0 }))
      .sort((a, b) => b.s - a.s || prominence(a.c, b.c));
    const out = [];
    for (const x of scored) {
      if (x.s <= 0) break;
      out.push(x.c);
      if (out.length >= n) return out;
    }
    const rest = cats.filter((c) => !out.includes(c)).sort(prominence);
    for (const c of rest) {
      out.push(c);
      if (out.length >= n) break;
    }
    return out;
  }

  const api = {
    URL,
    STORAGE_KEY,
    MAX_AGE_MS,
    BUNDLED,
    clean,
    list,
    pickable,
    suggest,
    byId,
    labelOf,
    resolve,
    fresh,
    refresh,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MarketplaceCategories = api;
})(typeof window !== "undefined" ? window : globalThis);
