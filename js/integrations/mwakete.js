/* Mwakete Marketplace integration adapter (funnel Milestone B).
 *
 * Talks to the mwakete.com Apps Script backend the SAME cross-origin way the
 * marketplace's own site does: a `text/plain` POST of `{action, ...}` to the
 * /exec URL. text/plain is a "simple" request, so the browser sends no CORS
 * preflight (Apps Script web apps don't answer preflights). The base URL is a
 * public value, not a secret.
 *
 * Sign-in uses the POS's own Firebase ID token: the marketplace verifies it
 * (FirebaseAuth.gs -> firebaseSignIn) and returns a customer session, which
 * bridges to an owner session (ownerFromCustomer) for the vendor's own store.
 *
 * The marketplace owns the catalogue (name, price, category, photo). Stock is
 * shared by js/stock-link.js; mergeStock / reconcileSync are the older way,
 * used only until the marketplace has the posStockSync action. Every
 * method is a thin wrapper over an existing marketplace action.
 */
const MWAKETE_API_URL =
  "https://script.google.com/macros/s/AKfycby70Y4gCJtA5g2-4hKjdKoAxSJG22T0Tm_9bgup4fmPyid8YVdoYr23BbkB6Nh-kaSn/exec";

/* One call to the marketplace. Returns the parsed JSON, or throws an Error with
 * a `code` ("network" | "http" | "parse" | "rejected"). `opts.baseUrl` overrides
 * the URL (tests). `opts.fetchImpl` overrides fetch (tests). */
async function callMwakete(action, body, opts) {
  opts = opts || {};
  const url = opts.baseUrl || MWAKETE_API_URL;
  if (!url) throw Object.assign(new Error("Mwakete is not configured."), { code: "config" });
  const doFetch = opts.fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
  if (!doFetch) throw Object.assign(new Error("No way to reach the network."), { code: "network" });

  const payload = Object.assign({ action: action }, body || {});
  let res;
  try {
    res = await doFetch(url, {
      method: "POST",
      // text/plain keeps this a "simple" request (no CORS preflight); the
      // marketplace reads the body as JSON (same as its own api.js).
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    throw Object.assign(new Error("Could not reach Mwakete. Check your connection and try again."), { code: "network" });
  }
  if (!res.ok) throw Object.assign(new Error("Mwakete is busy. Please try again."), { code: "http", status: res.status });
  let data;
  try {
    data = await res.json();
  } catch (e) {
    throw Object.assign(new Error("Mwakete sent a response the POS could not read."), { code: "parse" });
  }
  if (data && data.ok === false) {
    throw Object.assign(new Error(data.error || "Mwakete rejected the request."), { code: "rejected", data: data });
  }
  return data;
}

/* ---- Catalogue mapping (one place; both directions) ---------------------- */
/* POS product -> marketplace createProduct body. Cost price and the photo are
 * handled separately (cost stays on the device; the photo is uploaded via
 * uploadProductPhoto in Milestone D). */
function posToMarketplaceProduct(p) {
  p = p || {};
  const code = String(p.barcode || p.sku || "").slice(0, 60);
  return {
    name: p.name || "",
    description: p.description || "",
    barcode: code,
    category: marketplaceCategory(p.category) || p.category || "",
    listingType: "product",
    // The marketplace keeps price and stock on a product's varieties. Without
    // one, the listing has no price, and an update removes the ones it had.
    productType: "single",
    variants: [
      {
        label: "Standard",
        price: Number(p.price),
        stockQty: wholeStock(p.stock),
        sku: code,
      },
    ],
  };
}

/* The marketplace counts whole units only. */
function wholeStock(n) {
  return Math.max(0, Math.floor(Number(n) || 0));
}

/* The marketplace taxonomy comes from MarketplaceCategories, which the POS
 * keeps in step with mwakete.com's published list (single source of truth).
 * In the browser it is a global loaded before this file; in Node it is required.
 * If it cannot be loaded for any reason, marketplaceCategory() falls back to the
 * small built-in MWAKETE_CATEGORIES map below so nothing breaks. */
const MktCats = (function () {
  if (typeof MarketplaceCategories !== "undefined" && MarketplaceCategories) return MarketplaceCategories;
  if (typeof window !== "undefined" && window.MarketplaceCategories) return window.MarketplaceCategories;
  if (typeof require === "function") {
    try {
      return require("../marketplace-categories.js");
    } catch (e) {
      return null;
    }
  }
  return null;
})();

/* Marketplace categories a product can be listed in: id -> name on the site,
 * then other words a shop may already use. The POS category is free text.
 * FALLBACK ONLY (used when MktCats is unavailable); MarketplaceCategories holds
 * the full, up-to-date list. */
const MWAKETE_CATEGORIES = {
  food: "Food & Groceries",
  fashion: "Fashion & Beauty",
  electronics: "Electronics & Phones",
  home: "Home & Living",
  building: "Building & Hardware",
  vehicles: "Vehicles & Transport",
  fishing: "Fishing & Marine",
  agriculture: "Agriculture & Local Products",
  handicrafts: "Handicrafts & Souvenirs",
  events: "Events & Travel",
  solar: "Everything Solar",
};
const CATEGORY_WORDS = {
  groceries: "food",
  grocery: "food",
  pantry: "food",
  drinks: "food",
  clothing: "fashion",
  clothes: "fashion",
  beauty: "fashion",
  phones: "electronics",
  household: "home",
  hardware: "building",
};
/* POS category text -> marketplace category id, or "" when it is not one. */
function marketplaceCategory(text) {
  const t = String(text || "").trim().toLowerCase();
  if (!t) return "";
  if (MktCats && typeof MktCats.resolve === "function") {
    const id = MktCats.resolve(t);
    if (id) return id;
  } else {
    for (const id of Object.keys(MWAKETE_CATEGORIES))
      if (t === id || t === MWAKETE_CATEGORIES[id].toLowerCase()) return id;
  }
  return Object.prototype.hasOwnProperty.call(CATEGORY_WORDS, t)
    ? CATEGORY_WORDS[t]
    : "";
}
/* Two category texts that mean the same marketplace category. */
function sameCategory(a, b) {
  return (marketplaceCategory(a) || String(a || "")) === (marketplaceCategory(b) || String(b || ""));
}

/* Marketplace listing -> POS product. The image is a cloud (Cloudinary) URL;
 * the POS shows it. Cost price is never sent by the marketplace, so it stays
 * unset here. `mwaketeProductId` is kept for the idempotency map. */
function marketplaceToPosProduct(m) {
  m = m || {};
  var variants = Array.isArray(m.variants) ? m.variants : [];
  // The marketplace keeps price and stock on the VARIANTS, not the product
  // (listOwnerProducts returns variants[].price / variants[].stockQty, with no
  // top-level price/stock). The POS holds one price and one stock per product,
  // so take the first variant's price and SUM the variants' stock; fall back to
  // any top-level fields for other shapes. The single-variant id is kept so
  // stock can be pushed back to exactly that variant (funnel Milestone E);
  // variantCount flags products the POS can't represent as one line.
  var price =
    variants.length && variants[0].price != null
      ? Number(variants[0].price)
      : Number(m.price != null ? m.price : m.Price || 0);
  var stock = variants.length
    ? variants.reduce(function (n, v) {
        return n + (Number(v.stockQty != null ? v.stockQty : v.stock) || 0);
      }, 0)
    : Number(m.stock != null ? m.stock : m.Stock || 0);
  var image =
    m.imageUrl ||
    m.ImageUrl ||
    m.image ||
    (Array.isArray(m.images) && m.images[0] && m.images[0].url) ||
    "";
  return {
    name: m.name || m.Name || "",
    price: price,
    stock: stock,
    barcode: m.barcode || m.Barcode || (variants[0] && variants[0].sku) || "",
    category: m.category || m.Category || "",
    image: image,
    qtyBreaks: Array.isArray(m.qtyBreaks) ? m.qtyBreaks : [],
    mwaketeProductId: String(m.productId || m.ProductId || ""),
    mwaketeVariantId:
      variants.length === 1 ? String(variants[0].variantId || "") : "",
    variantCount: variants.length,
    // A blank online count means "not counted" (unlimited), which is not zero.
    stockTracked:
      variants.length === 1 &&
      variants[0].stockQty !== "" &&
      variants[0].stockQty !== null &&
      variants[0].stockQty !== undefined,
    description: m.description || "",
  };
}

/* A listing (already POS-shaped by marketplaceToPosProduct) -> the record to
 * store in the POS "products" store on import (funnel Milestone C). Pure, so
 * it is unit-tested without the DB. Rules:
 *  - idempotent id derived from the marketplace id, so a re-import overwrites
 *    the same record instead of duplicating it;
 *  - an existing device stock count is kept on re-import and seeded from the
 *    marketplace only on first import; online sales reach it through mergeStock;
 *  - the marketplace is the CATALOGUE source, so name/price/category/image come
 *    from it each time;
 *  - local-only fields (cost price, reorder level, unit, ...) are preserved by
 *    merging over the previous record. */
function posImportRecord(p, prev) {
  p = p || {};
  prev = prev || null;
  // First import: both sides hold the same count, so later online sales can be told apart.
  const seed = !prev && p.stockTracked ? { mwaketeStockBase: Number(p.stock) || 0 } : {};
  return Object.assign({}, prev || {}, seed, {
    id: (prev && prev.id) || p.recordId || "mw_" + String(p.mwaketeProductId || ""),
    mwaketeProductId: String(p.mwaketeProductId || ""),
    name: p.name || "",
    price: Number(p.price) || 0,
    stock: prev ? prev.stock : Number(p.stock) || 0,
    sku: p.barcode || (prev && prev.sku) || "",
    barcode: p.barcode || (prev && prev.barcode) || "",
    category:
      prev && prev.category && sameCategory(prev.category, p.category)
        ? prev.category // the shop's own wording for the same category
        : p.category || (prev && prev.category) || "",
    image: keepsOwnPhoto(prev, p) ? prev.image : p.image || (prev && prev.image) || "",
    mwaketeImage: p.image || (prev && prev.mwaketeImage) || "", // the online photo last seen
    unit: (prev && prev.unit) || "each",
    // Kept so Milestone E can push stock back to exactly this marketplace
    // variant, and skip products the POS can't represent as one line.
    mwaketeVariantId: String(p.mwaketeVariantId || (prev && prev.mwaketeVariantId) || ""),
    mwaketeVariantCount: Number(
      p.variantCount != null ? p.variantCount : (prev && prev.mwaketeVariantCount) || 0,
    ),
  });
}

/* A photo stored on the device also shows offline, so it is kept until the
 * seller changes the photo online. */
function keepsOwnPhoto(prev, m) {
  return !!(
    prev &&
    isUploadablePhoto(prev.image) &&
    (!prev.mwaketeImage || !m.image || prev.mwaketeImage === m.image)
  );
}

/* Whether a POS product's image can be uploaded to the marketplace photo store
 * (funnel Milestone D): only an on-device base64 photo. An imported listing's
 * image is already a cloud https URL - it lives on the marketplace, so it is
 * never re-uploaded; an empty/absent image is nothing to send. */
function isUploadablePhoto(image) {
  return typeof image === "string" && /^data:image\//.test(image);
}

/* Merge one linked single-variety product's stock (pure, unit-tested).
 * Owner decision, Dec 2026: an online order lowers the POS count too.
 *
 * `mwaketeStockBase` is the online count both sides last agreed on. Whatever
 * the online count moved since then happened online (an order, a cancellation,
 * an edit), so it is applied to the POS count. What is left different is the
 * shop's own change, and is sent up.
 *
 * `mwaketeStockPending` {from, count} is saved before a count is sent and
 * removed once it is confirmed. If the answer was lost, the next online count
 * shows which of the two it started from, so nothing is applied twice.
 *
 * p = the POS record as saved now, m = the listing. Returns { record, push,
 * online }: the record to save, the count to send (or null) and the units the
 * online side moved. No base yet: the POS count wins once, as before. */
function mergeStock(p, m) {
  const pos = Number(p.stock) || 0;
  const online = wholeStock(m.stock);
  const rec = Object.assign({}, p);
  delete rec.mwaketeStockPending;
  const known = Number.isFinite(p.mwaketeStockBase);
  if (!m.stockTracked) {
    // Not counted online. The seller chose that after linking: leave it alone.
    if (known || pos <= 0) return { record: null, push: null, online: 0 };
    rec.mwaketeStockPending = { from: null, count: wholeStock(pos) };
    return { record: rec, push: wholeStock(pos), online: 0 };
  }
  let base = known ? p.mwaketeStockBase : null;
  const sent = p.mwaketeStockPending;
  if (sent && Number.isFinite(sent.count)) {
    const arrived =
      sent.from === null ||
      (sent.count < sent.from ? online <= sent.count : online > sent.from);
    base = arrived ? sent.count : sent.from;
  }
  const moved = base === null ? 0 : online - base;
  rec.stock = moved ? Math.max(0, pos + moved) : p.stock;
  rec.mwaketeStockBase = online;
  if (m.mwaketeVariantId) rec.mwaketeVariantId = m.mwaketeVariantId;
  const count = wholeStock(rec.stock);
  const push = count === online ? null : count;
  if (push !== null) rec.mwaketeStockPending = { from: online, count: push };
  const changed =
    push !== null || moved !== 0 || !!sent || p.mwaketeStockBase !== online;
  return { record: changed ? rec : null, push: push, online: moved };
}

/* Whether the listing's name, price, category or photo is not what the POS record has. */
function catalogueDiffers(p, m) {
  return !!(
    String(p.name || "") !== String(m.name || "") ||
    Number(p.price) !== Number(m.price) ||
    (m.category && !sameCategory(p.category, m.category)) ||
    (m.image &&
      String((isUploadablePhoto(p.image) ? p.mwaketeImage : p.image) || "") !== String(m.image))
  );
}

/* Milestone E reconciliation (pure, unit-tested). For LINKED products:
 *   - the marketplace is the CATALOGUE authority -> when name/price/category/
 *     image differ, pull them DOWN (posImportRecord, which keeps POS stock and
 *     local fields). This runs for single- AND multi-variety products.
 *   - stock of a SINGLE-variety product is merged both ways (mergeStock). A
 *     multi-variety product's stock can't be set from the POS's one count, so
 *     it is reported in multiVariantStockSkipped and managed online.
 *   - a listing with no variety at all has no price: nothing is copied from it
 *     and it is reported in needsRepublish (Publish repairs it).
 * Unlinked POS products are left to the Publish action.
 * stockPushes / stockPulls say what the merge would do now; the screen runs
 * mergeStock again on the saved record at the moment it writes. */
function reconcileSync(posProducts, marketplaceItems) {
  const mpById = new Map();
  (marketplaceItems || []).forEach(function (m) {
    if (m && m.mwaketeProductId) mpById.set(String(m.mwaketeProductId), m);
  });
  const plan = {
    stockPushes: [],
    stockPulls: [],
    stockMerges: [],
    catalogueUpdates: [],
    multiVariantStockSkipped: [],
    needsRepublish: [],
  };
  (posProducts || []).forEach(function (p) {
    if (!p || !p.mwaketeProductId) return; // unlinked -> Publish handles it
    const m = mpById.get(String(p.mwaketeProductId));
    if (!m) return; // on the POS but no longer on the marketplace
    if (!m.variantCount) {
      plan.needsRepublish.push(p.name || String(p.mwaketeProductId));
      return;
    }
    if (m.variantCount > 1) {
      plan.multiVariantStockSkipped.push(p.name || String(p.mwaketeProductId));
    } else if (m.mwaketeVariantId) {
      const s = mergeStock(p, m);
      if (s.record) plan.stockMerges.push({ id: p.id, listing: m });
      if (s.push !== null)
        plan.stockPushes.push({ variantId: m.mwaketeVariantId, stock: s.push, name: p.name || "" });
      if (s.online)
        plan.stockPulls.push({ id: p.id, change: s.online, name: p.name || "" });
    }
    if (catalogueDiffers(p, m)) plan.catalogueUpdates.push(posImportRecord(m, p));
  });
  return plan;
}

/* What Publish should do with one POS product, given its listing (or none):
 *   create  - not online yet
 *   repair  - online but with no price or stock (an earlier version of Publish
 *             removed them): put them back
 *   gone    - was online, and the seller removed it there
 *   online  - already listed; its details are managed online, stock by the sync */
function publishStep(p, m) {
  if (!p.mwaketeProductId) return "create";
  if (!m) return "gone";
  return m.variantCount ? "online" : "repair";
}

const MwaketeIntegration = {
  MWAKETE_API_URL: MWAKETE_API_URL,
  posImportRecord: posImportRecord,
  isUploadablePhoto: isUploadablePhoto,
  reconcileSync: reconcileSync,
  mergeStock: mergeStock,
  catalogueDiffers: catalogueDiffers,
  publishStep: publishStep,
  marketplaceCategory: marketplaceCategory,
  MWAKETE_CATEGORIES: MWAKETE_CATEGORIES,
  call: callMwakete,
  posToMarketplaceProduct: posToMarketplaceProduct,
  marketplaceToPosProduct: marketplaceToPosProduct,

  configured() {
    return !!MWAKETE_API_URL;
  },

  async status() {
    return {
      connected: false, // a session is established per sign-in (Milestones C/D)
      configured: this.configured(),
      reason: this.configured()
        ? "Sign in to your cloud account first, with the same email as your Mwakete store."
        : "Mwakete is not configured yet.",
    };
  },

  async disconnect() {
    return { connected: false, changed: false };
  },

  /* Sign in with the POS's Firebase ID token. Returns the marketplace CUSTOMER
   * session token (threaded into the owner bridge + registerStore). */
  async signIn(idToken, opts) {
    if (!idToken) throw Object.assign(new Error("No sign-in token."), { code: "auth" });
    const r = await callMwakete("firebaseSignIn", { idToken: idToken }, opts);
    if (!r || !r.token) {
      // linkRequired / verifyPending etc. are account states the UI handles.
      if (r && r.linkRequired) return { linkRequired: true, provider: r.provider, providerLinkToken: r.providerLinkToken, email: r.email || "", sentTo: r.sentTo || "" };
      if (r && r.verifyPending)
        throw Object.assign(new Error("Your email is not verified yet. Open the link in the verification email, then try again."), { code: "auth" });
      throw Object.assign(new Error("Mwakete sign-in did not return a session."), { code: "auth" });
    }
    return { customerToken: r.token, customer: r.customer || null };
  },

  /* The email already has a Mwakete account, made with a password or Google. Mwakete never joins the two by email
   * alone: the person proves the account once with an emailed code, and the code is sent back WITH the link token.
   * Signing in on mwakete.com by itself does not make the link. */
  async requestLinkCode(email, opts) {
    const r = await callMwakete("loginCustomer", { email: email }, opts);
    if (!r || !r.pendingToken) throw Object.assign(new Error("Mwakete could not send the code. Please try again."), { code: "auth" });
    return { codeToken: r.pendingToken, sentTo: r.sentTo || email };
  },
  async confirmLink(codeToken, code, providerLinkToken, opts) {
    const r = await callMwakete(
      "verifyCustomerLogin",
      { token: codeToken, code: code, providerLinkToken: providerLinkToken },
      opts,
    );
    if (!r || !r.token) throw Object.assign(new Error("That code did not work. Please check it and try again."), { code: "auth" });
    return { customerToken: r.token };
  },

  /* Bridge a customer session to the vendor's OWNER session. Returns
   * { ownerToken, owner } or { noStore: true } if the account has no store. */
  async ownerFromCustomer(customerToken, opts) {
    const r = await callMwakete("ownerFromCustomer", { customerToken: customerToken }, opts);
    if (r && r.noStore) return { noStore: true };
    // 2FA step-up: the store has two-step sign-in on (or the account is a
    // Mwakete admin), so the marketplace emailed a one-time code and handed
    // back a pending token instead of a session. The UI collects the code and
    // calls verifyLoginCode() with this pendingToken to finish.
    if (r && r.twoFactorRequired) return { twoFactorRequired: true, pendingToken: r.pendingToken };
    if (!r || !r.token) throw Object.assign(new Error("Could not open your Mwakete store."), { code: "auth" });
    return { ownerToken: r.token, owner: r.owner || null };
  },

  /* Finish a 2FA step-up (Milestone C): exchange the emailed one-time code and
   * the pendingToken from ownerFromCustomer() for the vendor's OWNER session.
   * A wrong/expired code comes back as a rejected call (callMwakete throws
   * code "rejected"), which the UI shows as "that code didn't work". */
  async verifyLoginCode(pendingToken, code, opts) {
    const r = await callMwakete("verifyLoginCode", { pendingToken: pendingToken, code: code }, opts);
    if (!r || !r.token) throw Object.assign(new Error("That code did not work. Please check it and try again."), { code: "auth" });
    return { ownerToken: r.token, owner: r.owner || null };
  },

  /* Create the vendor's online store (Milestone D). form: { storeName, phone,
   * messenger, storeType, about }. The caller passes a customer session. */
  async registerStore(customerToken, form, opts) {
    const body = Object.assign({ customerToken: customerToken }, form || {});
    return callMwakete("registerOwner", body, opts);
  },

  /* Read the vendor's own catalogue (Milestone C). Returns POS-shaped products
   * (image is a cloud URL). */
  async listOwnerProducts(ownerToken, opts) {
    // The marketplace answers in pages (20 unless asked for more, 100 at most).
    const items = [];
    for (;;) {
      const r = await callMwakete(
        "listOwnerProducts",
        { token: ownerToken, limit: 100, offset: items.length },
        opts,
      );
      const page = (r && (r.products || r.items)) || [];
      items.push(...page);
      if (!page.length || !r.hasMore) break;
    }
    return items.map(marketplaceToPosProduct);
  },

  /* Create one marketplace listing from a POS product, or repair one that has
   * no variety (see publishStep). Never call it for a healthy listing: it would
   * replace what the seller wrote online. The request id stops a retry after a
   * lost answer from listing the product twice.
   * Returns the new/updated marketplace product id (for the photo + id map). */
  async createProduct(ownerToken, product, opts) {
    const body = Object.assign({ token: ownerToken }, posToMarketplaceProduct(product));
    if (product && product.mwaketeProductId) body.productId = product.mwaketeProductId; // update in place
    if (product && product.id)
      body.requestId = (body.productId ? "posfix-" : "pospub-") + product.id;
    const r = await callMwakete("createProduct", body, opts);
    return (r && (r.productId || (r.product && (r.product.productId || r.product.ProductId)))) || null;
  },

  /* Upload one product's photo to the marketplace image store (Milestone D).
   * dataUrl is the POS's on-device base64 photo (product.image). */
  async uploadProductPhoto(ownerToken, productId, dataUrl, opts) {
    if (!dataUrl) return null;
    return callMwakete("uploadProductPhoto", { token: ownerToken, productId: productId, image: dataUrl }, opts);
  },

  /* Send the merged stock count UP to one marketplace variant (funnel Milestone E).
   * The marketplace's adjustStock sets an absolute count under reason "count";
   * requestId makes a network retry idempotent. Stock-only - it never touches
   * the marketplace's catalogue (name/price). */
  async setVariantStock(ownerToken, variantId, newCount, opts) {
    return callMwakete(
      "adjustStock",
      {
        token: ownerToken,
        variantId: variantId,
        reason: "count",
        newCount: Number(newCount) || 0,
        requestId: "possync-" + variantId + "-" + Date.now(),
      },
      opts,
    );
  },
};

if (typeof module !== "undefined") module.exports = MwaketeIntegration;
