/* Marketplace Integration Hub push — frontend half (phase 2).
 *
 * After a sale is confirmed synced locally, forward it to the marketplace's
 * Integration Hub so the in-store sale adjusts the shared marketplace stock.
 * The frontend NEVER holds the HMAC secret: it posts the raw event to the POS's
 * own Apps Script backend ({type:"mwakete_push", event}), which signs it with
 * the per-business secret in Script Properties and forwards it (see
 * google-apps-script/Code.gs pushToMwakete_).
 *
 * Opt-in and off by default: runs only when the Google Apps Script backend is
 * configured AND the setting `mwaketeHubPush` is true. Idempotent: a sale is
 * pushed once (marked mwaketePushedAt); the hub also de-dupes by sale id, so a
 * retry after a failure is safe.
 *
 * Only sales made since it was switched on are sent (setting
 * `mwaketeHubPushSince`). While the POS is connected to the store account
 * ("Connect to Mwakete"), nothing is sent: that sync already keeps the online
 * stock right, and doing both would take every sale off twice.
 */

/* Connected to the store account on this device (set by mwakete-ui.js). */
function accountSyncOn() {
  try {
    return (
      typeof localStorage !== "undefined" &&
      (localStorage.getItem("mwaketeAutoConnect") === "1" ||
        localStorage.getItem("mwaketeStockLink") === "1") // js/stock-link.js
    );
  } catch (e) {
    return false;
  }
}

/* Cash is received; card/mobile are only RECORDED by the seller, not verified
 * (mirrors the POS/hub money-honesty rule). */
function mwaketePaymentStatus(method) {
  return String(method || "").toLowerCase() === "cash" ? "paid" : "recorded";
}

/* Pure: a POS sale + a product lookup -> the hub `sale` event. Item identifiers
 * are sent for the hub to resolve (mapping > external id > SKU > unique barcode;
 * never by name), so each line carries whatever the linked product has. */
function buildSaleEvent(sale, getProduct) {
  getProduct =
    typeof getProduct === "function"
      ? getProduct
      : function () {
          return null;
        };
  const items = Array.isArray(sale && sale.items) ? sale.items : [];
  const lines = items.map(function (it, i) {
    const p = getProduct(it.productId) || {};
    // The hub counts single units: a pack of 24 takes 24 off, not 1.
    const units = Number(it.packUnits) || 1;
    const line = {
      lineId: String(i + 1),
      name: it.name || p.name || "",
      qty: (Number(it.quantity != null ? it.quantity : it.qty) || 0) * units,
      unitPrice: (Number(it.unitPrice) || 0) / units,
    };
    // Only include identifiers that exist, so the hub never matches on name.
    if (p.mwaketeVariantId) line.externalVariantId = String(p.mwaketeVariantId);
    const sku = it.sku || p.sku || "";
    if (sku) line.sku = String(sku);
    const barcode = it.barcode || p.barcode || "";
    if (barcode) line.barcode = String(barcode);
    const disc = Number(it.discount);
    if (Number.isFinite(disc) && disc > 0) line.discount = disc;
    return line;
  });
  const event = {
    type: "sale",
    id: String(sale && sale.id),
    occurredAt: Number(sale && sale.createdAt) || Date.now(),
    lines: lines,
    total: Number(sale && sale.total) || 0,
    payment: {
      method: String((sale && sale.paymentMethod) || "cash"),
      status: mwaketePaymentStatus(sale && sale.paymentMethod),
    },
  };
  if (sale && sale.discount && Number(sale.discount.amount) > 0)
    event.discount = Number(sale.discount.amount);
  return event;
}

/* Pure: a POS credit note + the sale it belongs to -> the hub `refund` event.
 * Lines point at the sale's lines; goods go back into online stock only if the
 * cashier put them back on the shelf. */
function buildRefundEvent(refund, sale) {
  return {
    type: "refund",
    id: String(refund.id),
    saleId: String(refund.saleId),
    occurredAt: Number(refund.createdAt) || Date.now(),
    amount: Number(refund.total) || 0,
    reason: String(refund.reason || ""),
    lines: (refund.items || []).map(function (it) {
      return {
        lineId: String(it.lineIndex + 1),
        // Sales sent before packs were counted in units are refunded the way they were sent.
        qty: it.quantity * ((sale.mwaketePushedUnits && Number(it.packUnits)) || 1),
        restock: refund.restock === true,
      };
    }),
  };
}

/* Push every synced-but-not-yet-pushed sale, then the refunds of pushed sales. Dependency-injected for tests:
 *   all(store)        -> array of records      (default POSDB.all)
 *   put(store, rec)   -> persist               (default POSDB.put)
 *   getSetting(key)   -> settings value        (default POSDB.get("settings",key).value)
 *   post(payload)     -> backend response      (default GoogleBackend.sync)
 * Returns { pushed, failed, skipped, reason? }. Never throws for a routine
 * "not configured / off" state; a network/backend error per sale is counted in
 * `failed` and left for the next sync. */
async function pushSyncedSales(opts) {
  opts = opts || {};
  const all =
    opts.all || (typeof POSDB !== "undefined" ? POSDB.all.bind(POSDB) : null);
  const put =
    opts.put || (typeof POSDB !== "undefined" ? POSDB.put.bind(POSDB) : null);
  const getSetting =
    opts.getSetting ||
    (typeof POSDB !== "undefined"
      ? async function (k) {
          const r = await POSDB.get("settings", k);
          return r && r.value;
        }
      : async function () {
          return undefined;
        });
  const post =
    opts.post ||
    (typeof GoogleBackend !== "undefined"
      ? GoogleBackend.sync.bind(GoogleBackend)
      : null);
  if (!all || !put || !post)
    return { pushed: 0, failed: 0, skipped: 0, reason: "unavailable" };

  if (!(await getSetting("mwaketeHubPush")))
    return { pushed: 0, failed: 0, skipped: 0, reason: "off" };
  if (!(await getSetting("apiUrl")))
    return { pushed: 0, failed: 0, skipped: 0, reason: "no-backend" };

  if ((opts.accountSyncOn || accountSyncOn)())
    return { pushed: 0, failed: 0, skipped: 0, reason: "account-sync" };

  const since = Number(await getSetting("mwaketeHubPushSince")) || 0;
  const sales = (await all("sales")).filter(function (s) {
    return (
      s &&
      s.syncStatus === "synced" &&
      !s.mwaketePushedAt &&
      (Number(s.createdAt) || 0) >= since
    );
  });

  // One product lookup for the whole batch.
  const products = await all("products");
  const byId = new Map(
    (products || []).map(function (p) {
      return [p.id, p];
    }),
  );
  const getProduct = function (id) {
    return byId.get(id) || null;
  };

  let pushed = 0,
    failed = 0,
    skipped = 0;
  for (const sale of sales) {
    const event = buildSaleEvent(sale, getProduct);
    let res;
    try {
      res = await post({ type: "mwakete_push", event: event });
    } catch (e) {
      failed++;
      continue; // retried on the next sync; the hub de-dupes by id
    }
    if (res && res.configured === false) {
      skipped++;
      continue;
    }
    if (res && res.ok && res.pushed) {
      // Re-read so a sale edited during the push is not clobbered.
      const cur = (await all("sales")).find(function (s) {
        return s.id === sale.id;
      });
      if (cur && (cur.updatedAt || 0) === (sale.updatedAt || 0)) {
        await put(
          "sales",
          Object.assign({}, cur, {
            mwaketePushedAt: Date.now(),
            mwaketePushedUnits: true,
          }),
        );
      }
      await forgetAgreedStock(sale.items);
      pushed++;
    } else {
      failed++; // {ok:false} from the hub/backend; leave for retry
    }
  }

  /* The online count moved because of the shop. Forget the count agreed with the
   * account sync, or reconnecting would read the change as an online order. */
  async function forgetAgreedStock(items) {
    for (const it of items || []) {
      const p = getProduct(it.productId);
      if (!p || p.mwaketeStockBase === undefined) continue;
      const fresh = (await all("products")).find(function (x) {
        return x.id === p.id;
      });
      if (!fresh || fresh.mwaketeStockBase === undefined) continue;
      const next = Object.assign({}, fresh);
      delete next.mwaketeStockBase;
      delete next.mwaketeStockPending;
      await put("products", next);
    }
  }

  // Refunds of sales the hub already has. One the cloud account refused is not real.
  const sentSales = new Map(
    (await all("sales"))
      .filter(function (s) {
        return s && s.mwaketePushedAt;
      })
      .map(function (s) {
        return [s.id, s];
      }),
  );
  const refunds = ((await all("refunds")) || []).filter(function (r) {
    return (
      r &&
      r.syncStatus !== "rejected" &&
      !r.mwaketePushedAt &&
      sentSales.has(r.saleId) &&
      (Number(r.createdAt) || 0) >= since
    );
  });
  for (const refund of refunds) {
    let res;
    try {
      res = await post({
        type: "mwakete_push",
        event: buildRefundEvent(refund, sentSales.get(refund.saleId)),
      });
    } catch (e) {
      failed++;
      continue;
    }
    if (res && res.configured === false) skipped++;
    else if (res && res.ok && res.pushed) {
      const cur = (await all("refunds")).find(function (r) {
        return r.id === refund.id;
      });
      if (cur)
        await put("refunds", Object.assign({}, cur, { mwaketePushedAt: Date.now() }));
      if (refund.restock) await forgetAgreedStock(refund.items);
      pushed++;
    } else failed++;
  }
  return { pushed: pushed, failed: failed, skipped: skipped };
}

const MwaketePush = {
  buildSaleEvent: buildSaleEvent,
  buildRefundEvent: buildRefundEvent,
  mwaketePaymentStatus: mwaketePaymentStatus,
  pushSyncedSales: pushSyncedSales,
};

if (typeof module !== "undefined") module.exports = MwaketePush;
