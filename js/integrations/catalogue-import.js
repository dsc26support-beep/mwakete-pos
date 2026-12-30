/* One-time "Import my Mwakete products" — catalogue sync-down (seed).
 *
 * The REVERSE of Publish (POS -> marketplace). A vendor who already lists
 * products on mwakete.com and then adopts the POS uses this ONCE to seed an
 * empty POS catalogue from their existing marketplace listings. It REUSES the
 * existing connected-store link (js/integrations/mwakete.js): the UI fetches
 * listings with MwaketeIntegration.listOwnerProducts() and hands them here,
 * already POS-shaped by marketplaceToPosProduct().
 *
 * This module is PURE (no DOM, no DB, no network) so it is unit-tested in Node.
 * It decides, for each listing, whether to IMPORT it, SKIP it (already in the
 * POS) or flag it as NEED-IDENTIFIER, and builds the records to write.
 *
 * Rules (funnel: catalogue sync-down):
 *  - MATCH a listing to an existing POS product by SKU -> barcode -> marketplace
 *    variant id, in that order, NEVER by name. An existing marketplace link
 *    (mwaketeProductId / the derived record id) is a final skip guard so a
 *    re-run never duplicates or overwrites an already-imported product.
 *  - IDEMPOTENT: the written record's id is derived from the marketplace id, so
 *    a second run skips everything it already wrote.
 *  - SAME NAME: a listing named like a product here that is not linked to the
 *    online store is left out and reported, never added as a second one and never
 *    linked by its name. It is the rule of StockLinkCore.newOnes (owner, 30 Dec 2026).
 *  - NON-DESTRUCTIVE: a matched product is SKIPPED, never overwritten. Nothing a
 *    vendor typed in the POS is touched.
 *  - A listing with no sku, barcode or variant id cannot be matched safely and
 *    must not be imported by name, so it is reported as NEED-IDENTIFIER (the
 *    vendor adds a code on mwakete.com, then runs the import again).
 *  - Each item's category is mapped to the shared marketplace taxonomy
 *    (MarketplaceCategories) so an imported product tags onto the same list
 *    shoppers browse online.
 */
(function (root) {
  // Dependencies: the marketplace adapter (record builder + category map) and
  // the shared category taxonomy. Globals in the browser; required in Node.
  function mwakete() {
    if (typeof MwaketeIntegration !== "undefined" && MwaketeIntegration)
      return MwaketeIntegration;
    if (typeof window !== "undefined" && window.MwaketeIntegration)
      return window.MwaketeIntegration;
    if (typeof require === "function") {
      try {
        return require("./mwakete.js");
      } catch (e) {
        return null;
      }
    }
    return null;
  }
  function categories() {
    if (typeof MarketplaceCategories !== "undefined" && MarketplaceCategories)
      return MarketplaceCategories;
    if (typeof window !== "undefined" && window.MarketplaceCategories)
      return window.MarketplaceCategories;
    if (typeof require === "function") {
      try {
        return require("../marketplace-categories.js");
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  /* A name as StockLink compares it, so both ways to add products agree. */
  function plainName(v) {
    const core =
      typeof StockLinkCore !== "undefined"
        ? StockLinkCore
        : require("../stock-link.js");
    return core.plain(v);
  }

  /* Normalise a sku/barcode for comparison: a string, trimmed, lower-cased.
   * Codes are case- and space-insensitive so "AB-1 " and "ab-1" are one code. */
  function normId(v) {
    return String(v == null ? "" : v)
      .trim()
      .toLowerCase();
  }

  /* The identifiers a POS-shaped listing offers, in match precedence order.
   * marketplaceToPosProduct() puts the variant sku in `barcode`, so a listing
   * carries a `barcode` (sku/barcode) and, for a single variety, a
   * `mwaketeVariantId`. Returns [] when the listing has nothing to match on. */
  function listingIds(listing) {
    listing = listing || {};
    const out = [];
    const sku = normId(listing.sku);
    const barcode = normId(listing.barcode);
    if (sku) out.push({ by: "sku", value: sku });
    if (barcode && barcode !== sku) out.push({ by: "barcode", value: barcode });
    const variant = String(listing.mwaketeVariantId || "").trim();
    if (variant) out.push({ by: "variant", value: variant });
    return out;
  }

  /* Whether a listing can be matched/seeded at all. A listing with no sku,
   * barcode or variant id is a "need identifier" case. */
  function hasIdentifier(listing) {
    return listingIds(listing).length > 0;
  }

  /* Build a lookup over the POS's existing products so each listing is matched
   * in one pass. Keys are normalised; the marketplace link is indexed too so an
   * already-imported product is recognised even if its code later changed. */
  function indexLocal(localProducts) {
    const bySku = new Map();
    const byBarcode = new Map();
    const byVariant = new Map();
    const byLink = new Map(); // mwaketeProductId
    const byId = new Map(); // record id
    (localProducts || []).forEach(function (p) {
      if (!p) return;
      const sku = normId(p.sku);
      const barcode = normId(p.barcode);
      if (sku && !bySku.has(sku)) bySku.set(sku, p);
      if (barcode && !byBarcode.has(barcode)) byBarcode.set(barcode, p);
      const variant = String(p.mwaketeVariantId || "").trim();
      if (variant && !byVariant.has(variant)) byVariant.set(variant, p);
      const link = String(p.mwaketeProductId || "").trim();
      if (link && !byLink.has(link)) byLink.set(link, p);
      if (p.id != null && !byId.has(String(p.id))) byId.set(String(p.id), p);
    });
    return {
      bySku: bySku,
      byBarcode: byBarcode,
      byVariant: byVariant,
      byLink: byLink,
      byId: byId,
    };
  }

  /* Find the existing POS product this listing already is, if any. Precedence
   * is SKU -> barcode -> variant id (the brief), then the marketplace link /
   * record id as a final guard against re-importing an already-linked product.
   * Returns { product, by } or null. Never matches by name. */
  function findMatch(listing, index, recordId) {
    listing = listing || {};
    const sku = normId(listing.sku);
    const barcode = normId(listing.barcode);
    if (sku && index.bySku.has(sku))
      return { product: index.bySku.get(sku), by: "sku" };
    if (barcode && index.byBarcode.has(barcode))
      return { product: index.byBarcode.get(barcode), by: "barcode" };
    // A listing's sku can equal another product's barcode and vice versa; check
    // the cross pair too, so a code typed into either POS field still matches.
    if (sku && index.byBarcode.has(sku))
      return { product: index.byBarcode.get(sku), by: "barcode" };
    if (barcode && index.bySku.has(barcode))
      return { product: index.bySku.get(barcode), by: "sku" };
    const variant = String(listing.mwaketeVariantId || "").trim();
    if (variant && index.byVariant.has(variant))
      return { product: index.byVariant.get(variant), by: "variant" };
    const link = String(listing.mwaketeProductId || "").trim();
    if (link && index.byLink.has(link))
      return { product: index.byLink.get(link), by: "link" };
    if (recordId && index.byId.has(String(recordId)))
      return { product: index.byId.get(String(recordId)), by: "link" };
    return null;
  }

  /* A listing's category text -> the shared marketplace label, so the imported
   * product tags onto the same list shoppers browse. Falls back to the raw text
   * when it is not a known marketplace category (never invents one). */
  function mapCategory(text) {
    const t = String(text == null ? "" : text).trim();
    if (!t) return "";
    const Cats = categories();
    if (Cats) {
      let id = typeof Cats.resolve === "function" ? Cats.resolve(t) : "";
      if (!id && typeof Cats.byId === "function" && Cats.byId(t)) id = t;
      if (id && typeof Cats.labelOf === "function")
        return Cats.labelOf(id) || t;
    }
    return t;
  }

  /* A stable, deterministic record id for a listing, so a re-run overwrites the
   * same (skipped) record rather than making a duplicate. Prefers the
   * marketplace product id; falls back to the variant id or the sku/barcode. */
  function recordIdFor(listing) {
    const pid = String(listing.mwaketeProductId || "").trim();
    if (pid) return "mw_" + pid;
    const variant = String(listing.mwaketeVariantId || "").trim();
    if (variant) return "mwv_" + variant;
    const ids = listingIds(listing);
    return ids.length ? "mwsku_" + ids[0].value : "";
  }

  /* The POS "products" record to write for one listing on import. Reuses the
   * marketplace adapter's posImportRecord (fresh: prev = null) for the shared
   * shape/id and the stock-base seed, then maps the category to the shared
   * taxonomy and stamps the source. Pure and deterministic (no timestamps). */
  function importRecord(listing) {
    const MW = mwakete();
    const rec =
      MW && typeof MW.posImportRecord === "function"
        ? MW.posImportRecord(listing, null)
        : Object.assign({}, listing);
    const id = recordIdFor(listing);
    if (id) rec.id = id;
    const cat = mapCategory(listing.category);
    if (cat) rec.category = cat;
    rec.importedFrom = "mwakete-catalogue";
    return rec;
  }

  /* Plan the one-time import without writing anything (for the PREVIEW + COUNT).
   *   listings      - POS-shaped marketplace listings (MwaketeIntegration
   *                   .listOwnerProducts output, or marketplaceToPosProduct).
   *   localProducts - the POS "products" store as it is now.
   * Returns:
   *   { toImport:      [{ record, name, price, category, identifier }],
   *     skipped:       [{ name, matchedBy, localName }],
   *     needIdentifier:[{ name }],
   *     sameName:      [{ name }],
   *     counts: { total, toImport, skipped, needIdentifier, sameName } }
   * A listing that matches an existing product is SKIPPED (non-destructive). A
   * listing with no identifier is flagged. Two listings that resolve to the
   * same record are de-duplicated (the first wins; the rest are skipped). */
  function buildPlan(listings, localProducts) {
    const index = indexLocal(localProducts);
    const plan = {
      toImport: [],
      skipped: [],
      needIdentifier: [],
      sameName: [],
      counts: null,
    };
    // Matched by a code first: a product here that is one listing does not stand
    // in the way of another listing with its name.
    const matches = (listings || []).map(
      (l) => l && findMatch(l, index, recordIdFor(l)),
    );
    const taken = new Set(matches.map((m) => m && m.product));
    const here = new Set(
      (localProducts || [])
        .filter((p) => p && !p.mwaketeProductId && !p.archived && !taken.has(p))
        .map((p) => plainName(p.name)),
    );
    const seen = new Set(); // record ids already planned this run (de-dupe the listing set)
    (listings || []).forEach(function (listing, i) {
      if (!listing) return;
      const name = String(listing.name || "").trim() || "(no name)";
      const id = recordIdFor(listing);
      const match = matches[i];
      if (match) {
        plan.skipped.push({
          name: name,
          matchedBy: match.by,
          localName: String((match.product && match.product.name) || "").trim(),
        });
        return;
      }
      if (here.has(plainName(listing.name))) {
        plan.sameName.push({ name: name });
        return;
      }
      if (!hasIdentifier(listing)) {
        plan.needIdentifier.push({ name: name });
        return;
      }
      if (id && seen.has(id)) {
        // Another listing in this same batch already became this record.
        plan.skipped.push({
          name: name,
          matchedBy: "duplicate",
          localName: "",
        });
        return;
      }
      if (id) seen.add(id);
      const record = importRecord(listing);
      const ids = listingIds(listing);
      plan.toImport.push({
        record: record,
        name: name,
        price: Number(record.price) || 0,
        category: record.category || "",
        identifier: ids.length ? ids[0].value : "",
      });
    });
    plan.counts = {
      total: (listings || []).length,
      toImport: plan.toImport.length,
      skipped: plan.skipped.length,
      needIdentifier: plan.needIdentifier.length,
      sameName: plan.sameName.length,
    };
    return plan;
  }

  /* A one-line human summary of a plan (or a completed run), e.g.
   * "Imported 3, skipped 2, 1 needs a code." */
  function summarize(counts) {
    counts = counts || {};
    const n = Number(counts.toImport) || 0;
    const m = Number(counts.skipped) || 0;
    const p = Number(counts.needIdentifier) || 0;
    const parts = ["Imported " + n, "skipped " + m];
    if (p) parts.push(p + (p === 1 ? " needs a code" : " need a code"));
    const s = Number(counts.sameName) || 0;
    if (s) parts.push(s + " left out for the same name");
    return parts.join(", ") + ".";
  }

  const api = {
    normId: normId,
    listingIds: listingIds,
    hasIdentifier: hasIdentifier,
    indexLocal: indexLocal,
    findMatch: findMatch,
    mapCategory: mapCategory,
    recordIdFor: recordIdFor,
    importRecord: importRecord,
    buildPlan: buildPlan,
    summarize: summarize,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CatalogueImport = api;
})(typeof window !== "undefined" ? window : globalThis);
