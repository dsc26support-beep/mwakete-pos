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
 * This is NOT a second source of truth. Products and stock stay the
 * marketplace's; this copies between the two on the vendor's explicit request
 * (Milestones C/D), and keeps them in step later (Milestone E). Every method is
 * a thin wrapper over an existing, verified marketplace action.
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
  return {
    name: p.name || "",
    price: p.price,
    stock: p.stock,
    barcode: p.barcode || p.sku || "",
    category: p.category || "",
    qtyBreaks: Array.isArray(p.qtyBreaks) ? p.qtyBreaks : [],
  };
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
  };
}

/* A listing (already POS-shaped by marketplaceToPosProduct) -> the record to
 * store in the POS "products" store on import (funnel Milestone C). Pure, so
 * it is unit-tested without the DB. Rules:
 *  - idempotent id derived from the marketplace id, so a re-import overwrites
 *    the same record instead of duplicating it;
 *  - the POS is the STOCK authority (owner decision), so an existing device
 *    stock count is kept on re-import and seeded from the marketplace only on
 *    first import;
 *  - the marketplace is the CATALOGUE source, so name/price/category/image come
 *    from it each time;
 *  - local-only fields (cost price, reorder level, unit, ...) are preserved by
 *    merging over the previous record. */
function posImportRecord(p, prev) {
  p = p || {};
  prev = prev || null;
  return Object.assign({}, prev || {}, {
    id: (prev && prev.id) || "mw_" + String(p.mwaketeProductId || ""),
    mwaketeProductId: String(p.mwaketeProductId || ""),
    name: p.name || "",
    price: Number(p.price) || 0,
    stock: prev ? prev.stock : Number(p.stock) || 0,
    sku: p.barcode || (prev && prev.sku) || "",
    barcode: p.barcode || (prev && prev.barcode) || "",
    category: p.category || (prev && prev.category) || "",
    image: p.image || (prev && prev.image) || "",
    unit: (prev && prev.unit) || "each",
    // Kept so Milestone E can push stock back to exactly this marketplace
    // variant, and skip products the POS can't represent as one line.
    mwaketeVariantId: String(p.mwaketeVariantId || (prev && prev.mwaketeVariantId) || ""),
    mwaketeVariantCount: Number(
      p.variantCount != null ? p.variantCount : (prev && prev.mwaketeVariantCount) || 0,
    ),
  });
}

/* Whether a POS product's image can be uploaded to the marketplace photo store
 * (funnel Milestone D): only an on-device base64 photo. An imported listing's
 * image is already a cloud https URL - it lives on the marketplace, so it is
 * never re-uploaded; an empty/absent image is nothing to send. */
function isUploadablePhoto(image) {
  return typeof image === "string" && /^data:image\//.test(image);
}

/* Milestone E reconciliation (pure, unit-tested). Given the POS products and
 * the vendor's current marketplace listings (POS-shaped via
 * marketplaceToPosProduct), decide the minimal changes per the agreed authority
 * split, for LINKED products:
 *   - the marketplace is the CATALOGUE authority -> when name/price/category/
 *     image differ, pull them DOWN (posImportRecord, which keeps POS stock and
 *     local fields). This runs for single- AND multi-variety products.
 *   - POS is the STOCK authority -> for a SINGLE-variety product, when its POS
 *     stock differs from the marketplace's, push the POS stock UP to its
 *     variety. A multi-variety product's stock can't be set from the POS's one
 *     count, so it is reported in multiVariantStockSkipped and managed online.
 * Unlinked POS products are left to the Publish action.
 * Returns { stockPushes:[{variantId,stock,name}], catalogueUpdates:[posRecord],
 * multiVariantStockSkipped:[name] }. */
function reconcileSync(posProducts, marketplaceItems) {
  var mpById = new Map();
  (marketplaceItems || []).forEach(function (m) {
    if (m && m.mwaketeProductId) mpById.set(String(m.mwaketeProductId), m);
  });
  var stockPushes = [];
  var catalogueUpdates = [];
  var multiVariantStockSkipped = [];
  (posProducts || []).forEach(function (p) {
    if (!p || !p.mwaketeProductId) return; // unlinked -> Publish handles it
    var m = mpById.get(String(p.mwaketeProductId));
    if (!m) return; // on the POS but no longer on the marketplace
    var multi = Number(m.variantCount || p.mwaketeVariantCount || 0) > 1;
    // Stock is POS-authority, single-variety only: the POS holds one count,
    // which can't be split across a multi-variety product's varieties, so its
    // stock stays managed online (Milestone E-3).
    if (multi) {
      multiVariantStockSkipped.push(p.name || String(p.mwaketeProductId));
    } else {
      var variantId = String(m.mwaketeVariantId || p.mwaketeVariantId || "");
      if (variantId && Number(p.stock) !== Number(m.stock)) {
        stockPushes.push({ variantId: variantId, stock: Number(p.stock) || 0, name: p.name || "" });
      }
    }
    // Catalogue is marketplace-authority for EVERY linked product, single or
    // multi (E-3 keeps multi-variety listings current in the POS too; the price
    // shown for a multi-variety product is its first variety's).
    var catalogueDiffers =
      String(p.name || "") !== String(m.name || "") ||
      Number(p.price) !== Number(m.price) ||
      String(p.category || "") !== String(m.category || "") ||
      String(p.image || "") !== String(m.image || "");
    if (catalogueDiffers) catalogueUpdates.push(posImportRecord(m, p));
  });
  return {
    stockPushes: stockPushes,
    catalogueUpdates: catalogueUpdates,
    multiVariantStockSkipped: multiVariantStockSkipped,
  };
}

const MwaketeIntegration = {
  MWAKETE_API_URL: MWAKETE_API_URL,
  posImportRecord: posImportRecord,
  isUploadablePhoto: isUploadablePhoto,
  reconcileSync: reconcileSync,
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
        ? "Sign in with your Mwakete account on the Setup screen to connect your online store."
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
      if (r && r.linkRequired) return { linkRequired: true, provider: r.provider, providerLinkToken: r.providerLinkToken };
      throw Object.assign(new Error("Mwakete sign-in did not return a session."), { code: "auth" });
    }
    return { customerToken: r.token, customer: r.customer || null };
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
    const r = await callMwakete("listOwnerProducts", { token: ownerToken }, opts);
    const items = (r && (r.products || r.items)) || [];
    return items.map(marketplaceToPosProduct);
  },

  /* Create (or update) one marketplace listing from a POS product (Milestone D).
   * Returns the new/updated marketplace product id (for the photo + id map). */
  async createProduct(ownerToken, product, opts) {
    const body = Object.assign({ token: ownerToken }, posToMarketplaceProduct(product));
    if (product && product.mwaketeProductId) body.productId = product.mwaketeProductId; // update in place
    const r = await callMwakete("createProduct", body, opts);
    return (r && (r.productId || (r.product && (r.product.productId || r.product.ProductId)))) || null;
  },

  /* Upload one product's photo to the marketplace image store (Milestone D).
   * dataUrl is the POS's on-device base64 photo (product.image). */
  async uploadProductPhoto(ownerToken, productId, dataUrl, opts) {
    if (!dataUrl) return null;
    return callMwakete("uploadProductPhoto", { token: ownerToken, productId: productId, image: dataUrl }, opts);
  },

  /* Push the POS stock count UP to one marketplace variant (funnel Milestone E).
   * The marketplace's adjustStock sets an absolute count under reason "count";
   * requestId makes a network retry idempotent. Stock-only - it never touches
   * the marketplace's catalogue (name/price), keeping the agreed authority
   * split (POS = stock, marketplace = catalogue). */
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
