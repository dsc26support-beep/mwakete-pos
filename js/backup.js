/* Backup file: everything on this device in one JSON file, and a careful way to read it back. Pure functions, unit-testable in Node.
 *
 * Why: sales, products and the other business records can go to the cloud account, but customers, price lists and settings stay on the
 * device. A backup file is the owner's own copy of all of it.
 *
 * Restoring is cautious:
 *  - the file is checked record by record; a bad record is skipped and listed, it never reaches the database;
 *  - only the known record kinds are read, whatever else the file contains is ignored;
 *  - nothing is deleted, and a record already on the device is only replaced by a newer version of it;
 *  - restored records wait for the cloud account to confirm them again;
 *  - device-specific settings (document number counters, the device code, the cloud sign-in link, the unfinished cart, an open
 *    register, the error log) are NEVER copied, so restoring onto a new device cannot create duplicate invoice numbers.
 */
const BackupCore = (() => {
  const FORMAT = 1;
  const APP = "mwakete-pos";
  const LIMITS = { bytes: 60_000_000, records: 300_000, key: 200, reasons: 20 };
  // store -> the field that identifies a record
  const STORES = {
    products: "id",
    sales: "id",
    customers: "id",
    priceLists: "id",
    payments: "id",
    refunds: "id",
    registers: "id",
    stockMoves: "id",
    suppliers: "id",
    purchaseOrders: "id",
    quotes: "id",
    settings: "key",
  };
  const SKIP_SETTINGS = new Set([
    "deviceCode",
    "brandLink", // the mwakete.com Connection ID and Secret stay on this device, never in a backup
    "brandMeta",
    "invoiceSeq",
    "receiptSeq",
    "auditLog",
    "auditSynced", // how far the cloud has this device's log
    "pinRecord",
    "pinFail",
    "approvalPin",
    "approvalLimits",
    "approvalFail",
    "idleMinutes",
    "deviceName",
    "deliveryQueue",
    "heldSales",
    "syncLog",
    "creditSeq",
    "poSeq",
    "quoteSeq",
    "cloudBusiness",
    "productsAccount", // which cloud account this till's products are in step with
    "productsHeld",
    "cartDraft",
    "registerOpen",
    "errorLog",
    // Never restored from a file: they would silently redirect syncing, delete cloud products or fake balances.
    "apiUrl",
    "productTombstones",
    "balances",
    "lastBackupAt",
    "setupDismissed",
    "mwaketeStockReplaced", // a message about this till
    "stockAloneHidden", // the same
  ]);
  const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
  const STATUSES = ["pending", "synced", "rejected"];
  const noControl = (s) =>
    typeof s === "string" && !/[\u0000-\u001f\u007f]/.test(s);
  const isPlain = (o) =>
    o !== null && typeof o === "object" && !Array.isArray(o);
  const num = (v) => typeof v === "number" && Number.isFinite(v);

  // One-sentence reason a record cannot be restored, or "" if it can.
  function problem(store, r) {
    if (!isPlain(r)) return "is not a record";
    const key = r[STORES[store]];
    if (typeof key !== "string" || !key || key.length > LIMITS.key)
      return "has no valid " + STORES[store];
    if (Object.prototype.hasOwnProperty.call(r, "__proto__"))
      return "has a forbidden field";
    if (store === "settings" && SKIP_SETTINGS.has(key)) return "";
    // Product and customer ids are drawn into pages and sent to the cloud: only plain characters.
    if ((store === "products" || store === "customers") && !SAFE_ID.test(key))
      return "has an id with unsafe characters";
    // A record's sync state must be one the app knows, so a file cannot mark records as already confirmed by a server they never reached.
    if (r.syncStatus !== undefined && !STATUSES.includes(r.syncStatus))
      return "has an unknown sync state";
    // A restored logo must be a small PNG/JPEG/WebP picture, never anything else (BrandCore.safeLogo rule).
    if (
      store === "settings" &&
      key === "businessLogo" &&
      !(
        typeof r.value === "string" &&
        r.value.length <= 400000 &&
        /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(r.value)
      )
    )
      return "has an unsafe value";
    if (store === "settings" && (key === "businessName" || key === "currency"))
      if (!noControl(r.value) || r.value.length > 100)
        return "has an unsafe value";
    if (
      store === "products" &&
      (typeof r.name !== "string" ||
        !num(r.price) ||
        r.price < 0 ||
        (r.stock !== undefined && !num(r.stock)))
    )
      return "is not a valid product";
    if (
      store === "sales" &&
      (!Array.isArray(r.items) || !num(r.total) || !num(r.createdAt))
    )
      return "is not a valid sale";
    if (
      store === "payments" &&
      (!num(r.amount) || !num(r.createdAt) || typeof r.customerId !== "string")
    )
      return "is not a valid payment";
    if (
      store === "refunds" &&
      (!num(r.total) || !num(r.createdAt) || typeof r.saleId !== "string")
    )
      return "is not a valid credit note";
    if (store === "customers" && typeof r.name !== "string")
      return "is not a valid customer";
    // The screens draw these lists line by line: without the lines the whole screen would stay empty.
    if (
      (store === "purchaseOrders" || store === "quotes") &&
      (!Array.isArray(r.items) || !r.items.every(isPlain) || !num(r.createdAt))
    )
      return store === "quotes"
        ? "is not a valid quote"
        : "is not a valid purchase order";
    if (store === "suppliers" && typeof r.name !== "string")
      return "is not a valid supplier";
    if (store === "priceLists" && typeof r.name !== "string")
      return "is not a valid price list";
    return "";
  }

  // data: {store: records[]}. -> the object to save as JSON.
  function build(data, now = Date.now()) {
    const stores = {},
      counts = {};
    for (const s of Object.keys(STORES)) {
      let recs = Array.isArray(data[s]) ? data[s] : [];
      if (s === "settings")
        recs = recs.filter((r) => !SKIP_SETTINGS.has(r.key));
      stores[s] = recs;
      counts[s] = recs.length;
    }
    return { app: APP, format: FORMAT, exportedAt: now, counts, stores };
  }

  /* This device's cloud account has not confirmed a record that comes from a file, so it never comes back as "synced" (or
   * refused for an old reason). It waits, and the next sync asks the cloud: a record the cloud already has is accepted,
   * a missing one is added. For a product the same is said by cloudSyncedAt: with it kept, an account that does not have
   * the product would take it for one the owner deleted, and remove it again. */
  function unconfirmed(store, r) {
    if (store === "products" && r.cloudSyncedAt !== undefined) {
      const { cloudSyncedAt, ...rest } = r;
      return rest;
    }
    if (r.syncStatus === undefined) return r;
    const { syncError, ...rest } = r;
    return { ...rest, syncStatus: "pending" };
  }

  // -> {ok, stores (valid records only), counts, skipped:[{store, key, reason}], ignoredStores, exportedAt} | {ok:false, error}
  function parse(text) {
    if (typeof text !== "string" || !text.trim())
      return { ok: false, error: "The file is empty." };
    if (text.length > LIMITS.bytes)
      return {
        ok: false,
        error: "That file is too big to be a backup of this app.",
      };
    let doc;
    try {
      doc = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
    } catch (_) {
      return {
        ok: false,
        error: "That is not a backup file (it could not be read).",
      };
    }
    if (!isPlain(doc) || doc.app !== APP)
      return { ok: false, error: "That file is not a Mwakete POS backup." };
    if (doc.format !== FORMAT)
      return {
        ok: false,
        error:
          "That backup was made by a different version of the app (format " +
          doc.format +
          ").",
      };
    if (!isPlain(doc.stores))
      return { ok: false, error: "The backup has no data in it." };
    const stores = {},
      counts = {},
      skipped = [],
      ignoredStores = [];
    let total = 0;
    for (const [name, recs] of Object.entries(doc.stores)) {
      if (!Object.prototype.hasOwnProperty.call(STORES, name)) {
        ignoredStores.push(name);
        continue;
      }
      if (!Array.isArray(recs)) {
        skipped.push({ store: name, key: "", reason: "is not a list" });
        continue;
      }
      total += recs.length;
      if (total > LIMITS.records)
        return { ok: false, error: "The backup has too many records." };
      stores[name] = [];
      for (const r of recs) {
        const why = problem(name, r);
        if (why) {
          if (skipped.length < LIMITS.reasons)
            skipped.push({
              store: name,
              key: isPlain(r) ? String(r[STORES[name]] ?? "") : "",
              reason: why,
            });
          else skipped.skipped = (skipped.skipped || 0) + 1;
          continue;
        }
        if (name === "settings" && SKIP_SETTINGS.has(r.key)) continue; // never restored
        stores[name].push(unconfirmed(name, r));
      }
      counts[name] = stores[name].length;
    }
    const restorable = Object.values(counts).reduce((n, c) => n + c, 0);
    if (!restorable)
      return {
        ok: false,
        error: "The backup has no records that can be restored.",
      };
    return {
      ok: true,
      stores,
      counts,
      skipped,
      ignoredStores,
      exportedAt: Number(doc.exportedAt) || 0,
    };
  }

  const LABELS = {
    products: "products",
    sales: "sales",
    customers: "customers",
    priceLists: "price lists",
    payments: "payments",
    refunds: "credit notes",
    registers: "Cash Box shifts",
    stockMoves: "stock changes",
    suppliers: "suppliers",
    purchaseOrders: "purchase orders",
    quotes: "quotes",
    settings: "settings",
  };
  const summary = (counts) =>
    Object.entries(counts)
      .filter(([, n]) => n > 0)
      .map(([s, n]) => n + " " + (LABELS[s] || s))
      .join(", ");

  /* Restoring an old file must not turn today's price, stock or order back into last month's.
   *  - Sales, payments, credit notes, shifts and stock changes never change once made: the one on this device is kept,
   *    with what is known here about whether the cloud has it.
   *  - The others are kept unless the file has a LATER version. Same version: a sale lowers a product's stock without
   *    making a new version, so the count on this device is the right one. */
  const NEVER_CHANGE = new Set([
    "sales",
    "payments",
    "refunds",
    "registers",
    "stockMoves",
  ]);
  const NEWER_WINS = new Set([
    "products",
    "customers",
    "suppliers",
    "purchaseOrders",
    "quotes",
  ]);
  function keepExisting(store, existing, incoming) {
    if (!existing || !incoming) return false;
    if (NEVER_CHANGE.has(store)) return true;
    if (!NEWER_WINS.has(store)) return false;
    const a = Number(existing.updatedAt),
      b = Number(incoming.updatedAt);
    return Number.isFinite(a) && a >= (Number.isFinite(b) ? b : 0);
  }

  return {
    keepExisting,
    FORMAT,
    STORES,
    SKIP_SETTINGS,
    LIMITS,
    build,
    parse,
    summary,
    problem,
  };
})();
if (typeof module !== "undefined") module.exports = BackupCore;
