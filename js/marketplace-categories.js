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

  /* Keywords that associate a typed PRODUCT NAME with a marketplace category id.
   * Keyed by the SAME ids as the list above, so this never duplicates the
   * taxonomy; it only RANKS suggestions. Free text and the full list stay
   * available. Tuned for everyday Fiji small-business stock. */
  const KEYWORDS = {
    food: ["water","drink","drinks","juice","soda","soft","cola","beer","wine","milk","tea","coffee","sugar","salt","flour","rice","bread","noodle","noodles","biscuit","snack","snacks","chips","sweet","sweets","candy","chocolate","oil","egg","eggs","meat","chicken","fish","canned","can","tin","grocery","groceries","food","vegetable","fruit","banana","taro","cassava","dalo","yaqona","kava","spice","sauce","butter","cheese","yoghurt","cereal","pasta","bottle","bottled","drinking"],
    fashion: ["shirt","tshirt","dress","skirt","trouser","trousers","pants","jeans","short","shorts","sulu","shoe","shoes","sandal","sandals","slipper","jandal","jandals","handbag","hat","cap","sunglasses","watch","jewellery","jewelry","necklace","ring","earring","bracelet","clothes","clothing","wear","fashion","beauty","makeup","lipstick","perfume","cosmetic","cosmetics","shampoo","soap","lotion","nail","hair"],
    electronics: ["phone","smartphone","mobile","charger","cable","earphone","earphones","headphone","headphones","earbud","earbuds","speaker","battery","powerbank","laptop","computer","tablet","tv","television","radio","camera","usb","sim","memory","electronic","electronics","adapter","mouse","keyboard","printer","router","modem"],
    home: ["chair","table","bed","mattress","sofa","couch","cushion","pillow","blanket","sheet","towel","curtain","mat","rug","plate","cup","mug","bowl","cutlery","spoon","fork","knife","pot","pan","kettle","cookware","bucket","broom","mop","fan","lamp","light","bulb","furniture","home","kitchen","cleaning","detergent","bleach","basin","container"],
    building: ["cement","nail","nails","screw","screws","timber","wood","plank","pipe","pipes","paint","brush","roller","tool","tools","hammer","drill","saw","wire","roofing","iron","steel","sand","gravel","block","brick","tile","tiles","hardware","building","construction","plywood","bolt","hinge","lock","padlock"],
    vehicles: ["car","truck","bus","van","motorbike","motorcycle","bike","bicycle","scooter","tyre","tire","tube","engine","brake","clutch","vehicle","vehicles","transport","outboard"],
    fishing: ["fishing","hook","hooks","line","net","nets","reel","rod","bait","lure","sinker","float","dive","diving","snorkel","spear","speargun","mask","fin","fins","marine","boat","dinghy","anchor","buoy"],
    agriculture: ["seed","seeds","seedling","fertiliser","fertilizer","pesticide","herbicide","weedkiller","farm","farming","agriculture","crop","plant","plants","livestock","feed","poultry","copra","coconut","garden","hoe","spade","machete","sele"],
    handicrafts: ["handicraft","handicrafts","souvenir","souvenirs","craft","crafts","carving","carved","masi","tapa","shell","woven","basket","pottery","ornament","gift","traditional"],
    property: ["house","apartment","flat","room","accommodation","property","land","lease","bure","homestay","lodge","motel"],
    services: ["service","services","repair","repairs","delivery","consulting","labour","installation","maintenance","booking","printing","photocopy","laundry","barber","salon","mechanic","plumber","electrician"],
    education: ["book","books","stationery","pen","pens","pencil","notebook","school","textbook","tuition","course","training","lesson","class","education","job","uniform"],
    events: ["ticket","tickets","event","events","party","wedding","catering","decoration","balloon","tour","travel","holiday","trip","tent","marquee"],
    solar: ["solar","panel","inverter","pv"],
    hire: ["hire","equipment"],
    rental: ["rental"],
  };

  /* Break a product name into lowercased word tokens. */
  function tokens(name) {
    return String(name == null ? "" : name)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .split(/\s+/)
      .filter(Boolean);
  }

  /* Score one category against the product-name tokens. A single-word keyword
   * scores when it equals a token; a multi-word keyword when its phrase is in
   * the joined name. Label words count too, so a name that contains the label
   * still ranks. */
  function scoreCategory(cat, toks, joined) {
    const set = new Set(toks);
    let score = 0;
    const kws = KEYWORDS[cat.id] || [];
    for (const kw of kws) {
      if (kw.indexOf(" ") >= 0) {
        if (joined.indexOf(kw) >= 0) score += 2;
      } else if (set.has(kw)) score += 2;
    }
    for (const w of String(cat.label)
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u))
      if (w.length > 2 && set.has(w)) score += 1;
    return score;
  }

  /* Best marketplace categories for a typed PRODUCT NAME, most relevant first.
   * Returns at most `limit` (default 6) category objects, never "Other". This
   * only ranks the quick-picks; free text and the full list stay reachable. With
   * no name or no match it falls back to the popular categories, then list
   * order, so there are always helpful picks. opts.limit/storage are for tests. */
  function suggest(name, opts) {
    opts = opts || {};
    const limit =
      Number.isInteger(opts.limit) && opts.limit > 0 ? opts.limit : 6;
    const cats = pickable(opts);
    const toks = tokens(name);
    const joined = toks.join(" ");
    const chosen = toks.length
      ? cats
          .map((c) => ({ c: c, s: scoreCategory(c, toks, joined) }))
          .filter((x) => x.s > 0)
          .sort((a, b) => b.s - a.s || a.c.order - b.c.order)
          .map((x) => x.c)
      : [];
    if (chosen.length < limit) {
      const have = new Set(chosen.map((c) => c.id));
      const rest = cats
        .filter((c) => !have.has(c.id))
        .sort(
          (a, b) =>
            (b.popular ? 1 : 0) - (a.popular ? 1 : 0) || a.order - b.order,
        );
      for (const c of rest) {
        if (chosen.length >= limit) break;
        chosen.push(c);
      }
    }
    return chosen.slice(0, limit);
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
    suggest,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MarketplaceCategories = api;
})(typeof window !== "undefined" ? window : globalThis);
