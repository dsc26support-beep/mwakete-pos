/* Sync: IndexedDB is an offline queue, NOT the ledger. A record is marked "synced" ONLY when the server returns its id.
 * The server answers per record: accepted ids, or rejected {id, reason}. A rejected record is kept and flagged
 * (never silently dropped, never retried blindly). Records the server did not mention stay pending.
 */
/* After a failed sync, try again by itself: 30 s, 1 min, 2 min, 4 min ... never slower than every 15 min, each wait varied by
 * +/-25% so many devices coming back online together do not all hit the server at once. A successful sync resets it.
 * While the device is offline nothing is attempted; the "online" event starts a sync as soon as the connection is back. */
const SyncBackoff = {
  failures: 0,
  timer: null,
  delay(failures, rand = Math.random) {
    const base = Math.min(15 * 60000, 30000 * 2 ** Math.max(0, failures - 1));
    return Math.round(base * (0.75 + rand() * 0.5));
  },
  failed(retry, schedule = setTimeout, rand = Math.random) {
    this.failures++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = schedule(
      () => {
        this.timer = null;
        if (typeof navigator === "undefined" || navigator.onLine !== false)
          retry();
      },
      this.delay(this.failures, rand),
    );
    return this.timer;
  },
  reset() {
    this.failures = 0;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  },
};
/* Which cloud account this till's products are in step with. "Missing from the cloud" means "removed by the owner" only
 * inside that account: in another one (a new account, a staff member's own, another shop) nothing here was ever sent, so
 * nothing is removed and no product is sent until a person has chosen (CloudUI, Cloud account).
 *   settings productsAccount   the account, set after the first round that agreed on the products
 *   settings productsHeld      { id, count } while the choice is open */
const ProductAccount = {
  id: (backend) =>
    backend.storeId
      ? "stores/" + backend.storeId()
      : "businesses/" + backend.businessId(),
  /* -> { id, state }: "same", "other", or "unsure" (a till from before v70 did not write the account down). */
  async check(backend) {
    const id = this.id(backend);
    const saved = (await POSDB.get("settings", "productsAccount"))?.value;
    const synced = (await POSDB.all("products")).some((p) => p.cloudSyncedAt);
    return {
      id,
      state: !synced || saved === id ? "same" : saved ? "other" : "unsure",
    };
  },
  /* An owner seldom removes more than half of the products at once: with most of them missing it is another account. */
  known(here, cloud) {
    const ids = new Set(cloud.map((c) => c && c.id));
    const synced = here.filter((p) => p.cloudSyncedAt);
    return synced.filter((p) => ids.has(p.id)).length * 2 >= synced.length;
  },
  async agree(id) {
    await POSDB.put("settings", { key: "productsAccount", value: id });
    await POSDB.remove("settings", "productsHeld");
  },
  /* The person's choice. keep: these products stay and count as new for this account. Otherwise they go, and the
   * account's own products come. Can be repeated after an interruption. */
  async choose(backend, keep) {
    const id = this.id(backend);
    const held = (await POSDB.get("settings", "productsHeld"))?.value;
    if (!held || held.id !== id) return 0;
    let n = 0;
    for (const p of await POSDB.all("products")) {
      if (!p.cloudSyncedAt) continue;
      if (keep)
        await POSDB.update("products", p.id, (cur) => {
          const next = { ...cur, updatedAt: cur.updatedAt || Date.now() };
          delete next.cloudSyncedAt;
          return next;
        });
      else await POSDB.remove("products", p.id);
      n++;
    }
    await POSDB.remove("settings", "productTombstones"); // removals meant for the other account
    await this.agree(id);
    return n;
  },
};
/* What is confirmed is saved at the end of a round, so a restored backup with years of sales goes up in rounds: closing
 * the app or losing the connection costs one round, not everything. Oldest first; the other records wait for the sales,
 * because the cloud refuses a credit note whose sale it does not have yet. */
const SYNC_ROUND = 200;
const POSSynchroniser = {
  running: false,
  async run() {
    if (this.running) return;
    this.running = true;
    let again = false;
    try {
      const open = (r) =>
        r.syncStatus !== "synced" && r.syncStatus !== "rejected";
      let left = 0;
      const round = (list) => {
        left += Math.max(0, list.length - SYNC_ROUND);
        return list.length <= SYNC_ROUND
          ? list
          : list
              .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
              .slice(0, SYNC_ROUND);
      };
      const sales = round((await POSDB.all("sales")).filter(open));
      const payments = round((await POSDB.all("payments")).filter(open));
      // Phase A (default OFF): when the central Firestore "stores" backend is active on this device
      // (settings flag on + an onboarded store), route the cloud sync through it. Otherwise the
      // signed-in FirebaseBackend, else the optional Google Apps Script backend. With the flag off
      // CloudBackend === FirebaseBackend and behaviour is exactly as before.
      const fsOn =
        typeof FirestoreBackend !== "undefined" &&
        (await FirestoreBackend.isActive());
      const CloudBackend = fsOn
        ? FirestoreBackend
        : typeof FirebaseBackend !== "undefined"
          ? FirebaseBackend
          : undefined;
      const useFirebase = !!CloudBackend && (fsOn || CloudBackend.isSignedIn());
      const owner = useFirebase && CloudBackend.role() === "owner";
      // Catalogue changes go up from everybody who may manage products (as the rules allow); only the owner removes one.
      const manages =
        owner ||
        (useFirebase &&
          !!CloudBackend.staffRole &&
          StaffRights.may(CloudBackend.staffRole(), "catalogue"));
      const link = useFirebase
        ? await ProductAccount.check(CloudBackend)
        : null;
      const mayPush = manages && link.state === "same";
      const products = mayPush
        ? (await POSDB.all("products")).filter(CloudBackend.isDirty)
        : [];
      const productDeletes =
        mayPush && owner
        ? (await POSDB.get("settings", "productTombstones"))?.value || []
        : [];
      // Credit notes, shifts, stock movements, purchase orders and quotes (cloud account only).
      const extra = {};
      if (useFirebase && !left)
        for (const store of EXTRA_STORES) {
          const recs = round((await POSDB.all(store)).filter(open));
          if (recs.length) extra[store] = recs;
        }
      // A signed-in cloud account always syncs, even with nothing pending, so the catalogue is pulled.
      if (!useFirebase && !sales.length && !payments.length) {
        // A sale that could not be forwarded last time is tried again.
        if (typeof MwaketePush !== "undefined")
          await MwaketePush.pushSyncedSales().catch(() => {});
        const rejected =
          (await POSDB.all("sales")).filter((s) => s.syncStatus === "rejected")
            .length +
          (await POSDB.all("payments")).filter(
            (p) => p.syncStatus === "rejected",
          ).length;
        setSyncUI(
          rejected ? "Sync needs attention" : "All changes saved",
          rejected
            ? rejected +
                " record(s) were rejected by your ledger. See Accounts."
            : "Nothing pending.",
        );
        return;
      }
      // Trade customers referenced by pending invoices/payments seed the owner's Customers sheet (insert-only on the server).
      const ids = new Set([
        ...sales
          .filter((s) => s.invoice && s.customerId)
          .map((s) => s.customerId),
        ...payments.map((p) => p.customerId),
      ]);
      const customers = [];
      for (const id of ids) {
        const c = await POSDB.get("customers", id);
        if (c && c.type === "trade")
          customers.push({
            id: c.id,
            name: c.name,
            creditLimit: c.creditLimit,
            terms: c.terms,
            taxNumber: c.taxNumber,
          });
      }
      // The cloud copy of this device's activity log (the shop's own cloud account only): what comes after the last confirmed entry.
      let auditSent = [],
        auditMark = null;
      if (useFirebase && !fsOn && typeof AuditSync !== "undefined") {
        const auditLog = (await POSDB.get("settings", "auditLog"))?.value || [];
        const saved = (await POSDB.get("settings", "auditSynced"))?.value;
        const business = FirebaseBackend.businessId();
        auditMark = {
          business,
          hash: AuditSync.start(auditLog, saved, business),
        };
        auditSent = AuditSync.pending(auditLog, auditMark.hash);
      }
      const backend = useFirebase ? CloudBackend : GoogleBackend;
      const business = {
        name: (await POSDB.get("settings", "businessName"))?.value,
        currency: (await POSDB.get("settings", "currency"))?.value,
        tier: (await POSDB.get("settings", "tier"))?.value,
      };
      const waiting =
        sales.length +
        payments.length +
        products.length +
        productDeletes.length +
        Object.values(extra).reduce((n, a) => n + a.length, 0);
      if (waiting) setSyncUI("Syncing…", waiting + " record(s) being sent.");
      const result = await backend.sync({
        type: "pos_sync",
        schemaVersion: 2,
        transactions: sales,
        payments,
        customers,
        business,
        ...(useFirebase
          ? {
              products,
              productDeletes: productDeletes.map((t) => t.id),
              extra,
              audit: auditSent,
            }
          : {}),
      });
      if (result && result.configured === false)
        throw Object.assign(
          new Error("Your sales are saved on this device only."),
          { noBackoff: true, needsSetup: true },
        );
      if (!result || !Array.isArray(result.acceptedIds))
        throw new Error(
          (result && result.error) ||
            "Backend did not confirm accepted transaction IDs.",
        );
      const changes = InvoiceCore.applySyncResult(sales, payments, result);
      for (const s of changes.sales) await POSDB.put("sales", s);
      for (const p of changes.payments) await POSDB.put("payments", p);
      if (result.balances && typeof result.balances === "object") {
        const cur = (await POSDB.get("settings", "balances"))?.value || {};
        const at = Date.now();
        for (const [id, amount] of Object.entries(result.balances))
          if (Number.isFinite(Number(amount)))
            cur[id] = { amount: Number(amount), at };
        await POSDB.put("settings", { key: "balances", value: cur });
      }
      // A refusal (the cloud rules do not have the log yet) is shown in Settings and never stops a sale.
      if (auditMark) {
        const hash = AuditSync.advance(
          auditSent,
          result.acceptedAudit,
          auditMark.hash,
        );
        again = hash !== auditMark.hash && auditSent.length === AuditSync.BATCH;
        await POSDB.put("settings", {
          key: "auditSynced",
          value: { ...auditMark, hash, refused: !!result.auditDenied },
        });
        if (window.Audit && Audit.refreshCloud) Audit.refreshCloud();
      }
      const cloud = useFirebase
        ? await applyCloud(
            result,
            products,
            productDeletes,
            CloudBackend,
            link,
          )
        : null;
      // Now we know the account: what was kept back goes in the next round.
      if (
        cloud &&
        cloud.agreed &&
        manages &&
        (await POSDB.all("products")).some(CloudBackend.isDirty)
      )
        again = true;
      const more = useFirebase
        ? await applyExtra(result, extra)
        : { synced: 0, rejected: 0 };
      // Forward newly-synced sales to the marketplace Integration Hub (opt-in,
      // off unless the Google backend is configured and mwaketeHubPush is on).
      // Non-fatal and idempotent: a failure is retried on the next sync, and
      // the hub de-dupes by sale id.
      if (typeof MwaketePush !== "undefined") {
        try {
          await MwaketePush.pushSyncedSales();
        } catch (e) {
          /* never breaks the sync; retried next run */
        }
      }
      const synced =
        changes.sales.filter((s) => s.syncStatus === "synced").length +
        changes.payments.filter((p) => p.syncStatus === "synced").length +
        more.synced;
      const rej =
        changes.sales.length +
        changes.payments.length -
        (synced - more.synced) +
        more.rejected -
        (result.waitingForRules || 0);
      again = again || (left > 0 && synced + rej > 0); // nothing answered: wait for the next sync instead of asking in a loop
      if (rej)
        setSyncUI(
          "Sync needs attention",
          synced +
            " synchronised, " +
            rej +
            " rejected by your ledger. See Accounts.",
        );
      else if (result.waitingForRules)
        setSyncUI(
          "Sync needs attention",
          synced +
            " synchronised. " +
            result.waitingForRules +
            " Teremo sale(s) are waiting: the cloud rules must be updated first (see Help). They are safe on this device.",
        );
      else if (cloud && cloud.rejectedProducts)
        setSyncUI(
          "Sync needs attention",
          synced +
            " synchronised. " +
            cloud.rejectedProducts +
            " product(s) were refused by the cloud rules; check their fields.",
        );
      else if (cloud && cloud.held)
        setSyncUI(
          "Sync needs attention",
          cloud.held +
            " product(s) on this till belong to another cloud account. They are still here. Choose what to do with them.",
          "Choose now",
        );
      else
        setSyncUI(
          "Sync complete",
          synced +
            " record(s) synchronised." +
            (cloud && cloud.summary ? " " + cloud.summary : ""),
        );
      SyncBackoff.reset();
      if (window.InvoiceUI) await InvoiceUI.render();
      if (window.RefundsUI) await RefundsUI.render();
      if (typeof refresh === "function") await refresh();
    } catch (e) {
      // An error the person has to fix first (no backend, unverified email) is not retried on a timer.
      if (e.noBackoff)
        setSyncUI("Sync needs attention", e.message, e.needsSetup);
      else {
        setSyncUI(
          "Sync needs attention",
          e.message + " Trying again automatically.",
        );
        SyncBackoff.failed(() => POSSynchroniser.run().catch(() => {}));
      }
      throw e;
    } finally {
      this.running = false;
      if (again) setTimeout(() => this.run().catch(() => {}), 300);
    }
  },
};
// Record kinds besides sales and payments that sync to the cloud account (one local store each).
const EXTRA_STORES = [
  "refunds",
  "registers",
  "stockMoves",
  "suppliers",
  "purchaseOrders",
  "quotes",
];
/* Mark a record synced ONLY if the server returned its id; a refused one keeps the reason and is flagged.
 * A record edited while the sync was running (its updatedAt changed) is left pending, so no edit is lost. */
async function applyExtra(result, extra) {
  const rej = new Map(
    (result.rejected || []).map((r) => [
      String(r.id),
      String(r.reason || "Rejected by the cloud").slice(0, 200),
    ]),
  );
  let synced = 0,
    rejected = 0;
  for (const [store, recs] of Object.entries(extra)) {
    const acc = new Set((result.acceptedExtra || {})[store] || []);
    for (const r of recs) {
      const isAcc = acc.has(r.id),
        isRej = !isAcc && rej.has(r.id);
      if (!isAcc && !isRej) continue;
      const cur = await POSDB.get(store, r.id);
      if (cur && (cur.updatedAt || 0) !== (r.updatedAt || 0)) continue;
      const { syncError, ...rest } = r;
      if (isAcc) {
        await POSDB.put(store, { ...rest, syncStatus: "synced" });
        synced++;
      } else {
        await POSDB.put(store, {
          ...rest,
          syncStatus: "rejected",
          syncError: rej.get(r.id),
        });
        rejected++;
      }
    }
  }
  return { synced, rejected };
}
/* Apply what the cloud confirmed. Local products are marked cloudSyncedAt ONLY for ids the server accepted;
 * a product removal tombstone is cleared ONLY when the server confirmed the delete. */
async function applyCloud(
  result,
  sentProducts,
  sentDeletes,
  CloudBackend,
  link,
) {
  const accepted = new Map(
    (result.acceptedProducts || []).map((p) => [p.id, p.updatedAt]),
  );
  for (const p of sentProducts) {
    if (!accepted.has(p.id)) continue;
    // Only if it was not edited again while the sync was running.
    await POSDB.update("products", p.id, (cur) =>
      (cur.updatedAt || 0) === accepted.get(p.id)
        ? { ...cur, cloudSyncedAt: accepted.get(p.id) }
        : null,
    );
  }
  if (sentDeletes.length) {
    const done = new Set(result.deletedProductIds || []);
    const left = sentDeletes.filter((t) => !done.has(t.id));
    if (left.length !== sentDeletes.length)
      await POSDB.put("settings", { key: "productTombstones", value: left });
  }
  let added = 0,
    removed = 0,
    held = 0,
    agreed = false;
  let mine = Array.isArray(result.cloudProducts);
  // Somebody signed in to another account while we were asking: this list is not about that one.
  if (mine && link && ProductAccount.id(CloudBackend) !== link.id) mine = false;
  if (mine && link) {
    const here = await POSDB.all("products");
    if (
      link.state === "same" ||
      (link.state === "unsure" &&
        ProductAccount.known(here, result.cloudProducts))
    ) {
      agreed = link.state === "unsure";
      await ProductAccount.agree(link.id);
    } else {
      mine = false;
      held = here.filter((p) => p.cloudSyncedAt).length;
      await POSDB.put("settings", {
        key: "productsHeld",
        value: { id: link.id, count: held },
      });
    }
    if (typeof CloudUI !== "undefined") CloudUI.renderHeld();
  }
  if (mine) {
    const tomb = new Set(
      ((await POSDB.get("settings", "productTombstones"))?.value || []).map(
        (t) => t.id,
      ),
    );
    const mergeProducts =
      (CloudBackend && CloudBackend.mergeProducts) ||
      (typeof FirebaseBackend !== "undefined" && FirebaseBackend.mergeProducts);
    const here = await POSDB.all("products");
    const before = new Map(here.map((p) => [p.id, p]));
    const { upserts, removes, conflicts } = mergeProducts(
      here,
      result.cloudProducts.filter((c) => !tomb.has(c.id)),
    );
    // Conflict: an edit made here that never reached the cloud was replaced by a newer change from another device.
    if (conflicts && conflicts.length && window.PwaUI)
      PwaUI.logSync(
        "Sync note: edit replaced",
        conflicts.length +
          " product edit(s) made here were replaced by a newer change from another device: " +
          conflicts
            .slice(0, 5)
            .map((c) => c.name)
            .join(", ") +
          (conflicts.length > 5 ? "…" : ""),
      );
    for (const p of upserts) {
      // A product already here may be sold while this list is being saved.
      if (before.has(p.id)) await POSDB.saveProduct(before.get(p.id), p);
      else await POSDB.put("products", p);
      added++;
    }
    for (const id of removes) {
      if (typeof StockLink !== "undefined")
        await StockLink.forget(await POSDB.get("products", id));
      await POSDB.remove("products", id);
      removed++;
    }
  }
  // Trade customers created by the owner appear on cashier devices. Existing local customers are never overwritten.
  if (Array.isArray(result.cloudCustomers)) {
    for (const c of result.cloudCustomers) {
      if (!c || !c.id || (await POSDB.get("customers", c.id))) continue;
      await POSDB.put("customers", { ...c, type: "trade" });
    }
  }
  const parts = [];
  if (added) parts.push(added + " product(s) updated from the cloud.");
  if (removed) parts.push(removed + " product(s) removed by the owner.");
  return {
    summary: parts.join(" "),
    rejectedProducts: (result.rejectedProducts || []).length,
    held,
    agreed,
  };
}
/* "Set Up Now": opens Business setup at the Cloud account form. */
function openCloudSetup(e) {
  e.preventDefault();
  SetupUI.open("cloudPanel");
  document
    .getElementById("cloudForm")
    ?.elements.email.focus({ preventScroll: true });
}
/* link: true for "Set Up Now", or the words of the link. It opens Cloud account. */
function setSyncUI(title, detail, link) {
  const a = document.getElementById("syncStatus"),
    b = document.getElementById("syncDetail");
  if (a) a.textContent = title;
  if (b) b.textContent = detail;
  if (b && link) {
    const a = document.createElement("a");
    a.id = "syncSetup";
    a.className = "setup-link";
    a.href = "#cloudPanel";
    a.textContent = link === true ? "Set Up Now" : link;
    a.addEventListener("click", openCloudSetup);
    b.append(" ", a);
  }
  // Finished runs (good or bad) are kept in a short history on the Setup screen.
  if (/^Sync (complete|needs attention)/.test(title) && window.PwaUI)
    PwaUI.logSync(title, detail);
}
