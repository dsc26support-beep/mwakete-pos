/* FirestoreBackend — Phase A central multi-tenant backend (free Spark plan).
 *
 * A SECOND cloud backend, added for the Firebase Phase A onboarding plan, that lives behind the
 * same sync seam as GoogleBackend / FirebaseBackend. It targets the central multi-tenant model:
 *
 *     stores/{storeId}/members/{uid}      role: owner | manager | cashier
 *     stores/{storeId}/products/{id}      name, sku, barcode, stock, price, archived
 *     stores/{storeId}/sales/{id}         items[], total, paymentMethod, createdAt, cashierUid
 *     invites/{code}                      the onboarding capability the Mwakete admin issues
 *
 * LOCKED since v70 (owner, 31 December 2026): it cannot be switched on. It counts stock wrongly, can undo a price
 * change and can split sales over two places. What has to be fixed and tested first: docs/STORES_PILOT_TEST_PLAN.md.
 *
 * DEFAULT OFF and reversible. It does nothing at all unless the per-device settings flag
 * `firestoreBackend` is true AND an active store is set (`firestoreStore`). Flip the flag off to
 * roll straight back to the existing FirebaseBackend / GoogleBackend path — nothing else changes.
 *
 * It reuses the SAME Firebase app, Auth and sign-in that FirebaseBackend already initialises
 * (via getApp()), so there is one project, one login, no new provisioning, and no second App Check.
 *
 * Phase A keeps to Spark (no Cloud Functions): isolation is enforced entirely by firestore.rules,
 * and stock integrity by a client-side Firestore TRANSACTION. IndexedDB stays the offline queue;
 * a record is reported accepted ONLY after Firestore confirms the write.
 */
const FirestoreBackend = (() => {
  const SDK_VERSION = "11.10.0";
  const CDN = "https://www.gstatic.com/firebasejs/" + SDK_VERSION + "/";
  const WRITE_TIMEOUT_MS = 20000;
  const LOCKED = true; // see the top of this file; unlocking is the owner's decision
  const mustBeUnlocked = () => {
    if (LOCKED)
      throw new Error(
        "The central stores pilot is locked: it would count stock wrongly. See docs/STORES_PILOT_TEST_PLAN.md.",
      );
  };

  let sdk = null,
    auth = null,
    db = null,
    loading = null,
    storeId = null,
    role = null; // "owner" | "manager" | "cashier" once onboarded on this device

  /* ---------- pure helpers (unit tested, no SDK) ---------- */
  // Firestore rejects undefined; drop undefined/null top-level fields and deep-clone through JSON.
  function toRecord(obj) {
    const clean = JSON.parse(JSON.stringify(obj));
    for (const k of Object.keys(clean)) if (clean[k] === null) delete clean[k];
    return clean;
  }
  // A store id is a document key drawn into pages: letters, digits, _ and - only.
  const validStoreId = (s) =>
    typeof s === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(s);
  const validCode = (s) => typeof s === "string" && /^[\w-]{6,128}$/.test(s);

  // The cloud copy of a local product — ONLY the fields firestore.rules allow for stores products.
  function storeProductRecord(p) {
    return toRecord({
      id: String(p.id),
      name: String(p.name),
      price: Number(p.price),
      stock: Math.max(0, Number(p.stock) || 0),
      sku: p.sku ? String(p.sku).slice(0, 64) : undefined,
      barcode: p.barcode ? String(p.barcode).slice(0, 80) : undefined,
      category: p.category ? String(p.category).slice(0, 64) : undefined,
      archived: p.archived === true ? true : undefined,
      updatedAt: Number(p.updatedAt) || Date.now(),
    });
  }
  // The cloud copy of a sale — ONLY the fields firestore.rules allow for stores sales. The writer's
  // uid is stamped as cashierUid for the audit trail; never trust a client-supplied one.
  function storeSaleRecord(sale, uid) {
    return toRecord({
      id: String(sale.id),
      items: Array.isArray(sale.items) ? sale.items : [],
      total: Number(sale.total) || 0,
      paymentMethod: String(sale.paymentMethod || "other").slice(0, 30),
      createdAt: Number(sale.createdAt) || Date.now(),
      cashierUid: String(uid),
      currency: sale.currency ? String(sale.currency).slice(0, 8) : undefined,
    });
  }
  // Total units sold per product id in one sale (so stock is decremented once per product).
  function unitsByProduct(items) {
    const m = new Map();
    for (const it of items || []) {
      if (!it || it.productId == null) continue;
      const id = String(it.productId);
      const q = Number(it.quantity) || 0;
      if (q > 0) m.set(id, (m.get(id) || 0) + q);
    }
    return m;
  }
  // New stock after selling `qty`, never below zero (a stored sale is real; rules forbid negative
  // stock, and blocking a completed sale on stock drift is worse than clamping. Phase B reconciles).
  const stockAfter = (current, qty) =>
    Math.max(0, (Number(current) || 0) - (Number(qty) || 0));

  // Reuse FirebaseBackend's catalogue merge/dirty logic where present; otherwise a safe local copy.
  const isDirty = (p) =>
    typeof FirebaseBackend !== "undefined" && FirebaseBackend.isDirty
      ? FirebaseBackend.isDirty(p)
      : (p.updatedAt || 0) > (p.cloudSyncedAt || 0);
  const mergeProducts = (local, cloud) =>
    typeof FirebaseBackend !== "undefined" && FirebaseBackend.mergeProducts
      ? FirebaseBackend.mergeProducts(local, cloud)
      : { upserts: [], removes: [], conflicts: [] };

  function withTimeout(promise, ms) {
    let t;
    const timeout = new Promise((_, rej) => {
      t = setTimeout(
        () => rej(Object.assign(new Error("Timed out"), { code: "timeout" })),
        ms,
      );
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
  }

  const DENY = {
    reason: "Refused by the cloud security rules (check the record's fields).",
  };

  /* Push catalogue products (one independent write each). `fs` is the Firestore functions object
   * {doc, setDoc, runTransaction, getDocs, collection}, injected so this is testable without the SDK. */
  async function syncProductsWith(fs, dbRef, base, products) {
    const accepted = [],
      rejected = [];
    let transient = 0,
      attempted = 0,
      done = 0,
      lastError = null;
    for (const p of products || []) {
      const rec = storeProductRecord(p);
      attempted++;
      try {
        await withTimeout(
          fs.setDoc(fs.doc(dbRef, ...base, "products", rec.id), rec),
          WRITE_TIMEOUT_MS,
        );
        done++;
        accepted.push({ id: rec.id, updatedAt: rec.updatedAt });
      } catch (e) {
        if (e && e.code === "permission-denied") {
          done++;
          rejected.push({ id: rec.id, ...DENY });
        } else {
          transient++;
          lastError = e;
        }
      }
    }
    return { accepted, rejected, transient, attempted, done, lastError };
  }

  /* Write each sale in a Firestore TRANSACTION that also decrements each line's stock. A sale that
   * is already stored is confirmed WITHOUT decrementing again (idempotent — a retry never double
   * counts). Stock never goes below zero. A product not yet in the cloud is skipped for the
   * decrement but the sale is still recorded. Every sale is stamped with the writer's uid. */
  async function syncSalesWith(fs, dbRef, base, sales, uid) {
    const accepted = [],
      rejected = [];
    let transient = 0,
      attempted = 0,
      done = 0,
      lastError = null;
    for (const s of sales || []) {
      const rec = storeSaleRecord(s, uid);
      const saleRef = fs.doc(dbRef, ...base, "sales", rec.id);
      const units = unitsByProduct(rec.items);
      attempted++;
      try {
        await withTimeout(
          fs.runTransaction(dbRef, async (tx) => {
            const existing = await tx.get(saleRef);
            if (existing.exists()) return; // already stored: confirm without touching stock again
            const refs = [],
              snaps = [];
            for (const pid of units.keys()) {
              const pref = fs.doc(dbRef, ...base, "products", pid);
              refs.push([pid, pref]);
              snaps.push(tx.get(pref));
            }
            const got = await Promise.all(snaps);
            tx.set(saleRef, rec);
            got.forEach((snap, i) => {
              if (!snap.exists()) return; // product not pushed to the cloud yet: record the sale anyway
              tx.update(refs[i][1], {
                stock: stockAfter(snap.data().stock, units.get(refs[i][0])),
                updatedAt: Date.now(),
              });
            });
          }),
          WRITE_TIMEOUT_MS,
        );
        done++;
        accepted.push(rec.id);
      } catch (e) {
        if (e && e.code === "permission-denied") {
          done++;
          rejected.push({ id: rec.id, ...DENY });
        } else {
          transient++;
          lastError = e;
        }
      }
    }
    return { accepted, rejected, transient, attempted, done, lastError };
  }

  /* ---------- SDK loading (reuses the default Firebase app FirebaseBackend created) ---------- */
  function load() {
    if (loading) return loading;
    loading = (async () => {
      // FirebaseBackend owns app creation, Auth, App Check and emulator wiring. Make sure it ran,
      // then attach to the SAME default app so there is one login and one Firestore instance.
      if (typeof FirebaseBackend !== "undefined" && FirebaseBackend.init)
        await FirebaseBackend.init();
      const [appMod, authMod, fsMod] = await Promise.all([
        import(CDN + "firebase-app.js"),
        import(CDN + "firebase-auth.js"),
        import(CDN + "firebase-firestore.js"),
      ]);
      const app = appMod.getApp(); // the default app FirebaseBackend initialised
      auth = authMod.getAuth(app);
      db = fsMod.getFirestore(app);
      sdk = { appMod, authMod, fsMod };
    })().catch((e) => {
      loading = null; // allow a retry when the connection returns
      throw e;
    });
    return loading;
  }
  const currentUser = () => (auth ? auth.currentUser : null);
  const need = () => {
    if (!sdk)
      throw new Error(
        "Cloud sign-in is not available yet. Connect to the internet and try again.",
      );
  };

  async function flagOn() {
    if (LOCKED) return false;
    try {
      return (await POSDB.get("settings", "firestoreBackend"))?.value === true;
    } catch (_) {
      return false;
    }
  }
  async function savedStore() {
    try {
      return (await POSDB.get("settings", "firestoreStore"))?.value || null;
    } catch (_) {
      return null;
    }
  }

  return {
    init: load,
    isEnabledDefault: () => false, // the backend is OFF by default; only the flag turns it on
    isSignedIn: () => !!currentUser(),
    uid: () => (currentUser() ? currentUser().uid : ""),
    email: () => (currentUser() && currentUser().email) || "",
    role: () => role || "cashier",
    storeId: () => storeId,
    isDirty,
    mergeProducts,

    /* Is the Phase A backend live on THIS device right now? False unless the flag is on, a store is
     * set, the user is signed in and verified, and an ACTIVE membership exists for them in that store.
     * sync.js awaits this to decide whether to route the cloud sync here. Default: false. */
    async isActive() {
      if (!(await flagOn())) return false;
      const sid = await savedStore();
      if (!validStoreId(sid)) return false;
      try {
        await load();
      } catch (_) {
        return false;
      }
      const u = currentUser();
      if (!u || !u.emailVerified) return false;
      try {
        const { doc, getDoc } = sdk.fsMod;
        const snap = await getDoc(doc(db, "stores", sid, "members", u.uid));
        if (!snap.exists() || snap.data().active !== true) return false;
        storeId = sid;
        role = snap.data().role || "cashier";
        return true;
      } catch (_) {
        return false;
      }
    },

    /* Onboarding (A3). A signed-in, verified user redeems an invite code the admin issued.
     *   owner invite -> create stores/{storeId} (owner = this user) + members/{uid}=owner
     *   staff invite -> create members/{uid} with the role the invite grants (join existing store)
     * Writes are idempotent: a re-run after a dropped connection is safe. On success the chosen
     * store is persisted so this device syncs to it. Returns {storeId, role}. */
    async claimInvite(code, opts = {}) {
      mustBeUnlocked();
      await load();
      need();
      const u = currentUser();
      if (!u) throw new Error("Sign in first.");
      if (!u.emailVerified)
        throw new Error("Verify your email before using an invite code.");
      const c = String(code || "").trim();
      if (!validCode(c))
        throw new Error("That invite code does not look right.");
      const { doc, getDoc, setDoc } = sdk.fsMod;
      let inv;
      try {
        inv = await getDoc(doc(db, "invites", c));
      } catch (_) {
        throw new Error("Could not check that code. Try again when online.");
      }
      if (!inv.exists() || inv.data().active !== true)
        throw new Error("That invite code is not valid or has been used up.");
      const d = inv.data();
      if (!validStoreId(d.storeId))
        throw new Error("That invite is misconfigured. Ask for a new code.");
      const now = Date.now();
      if (d.kind === "owner") {
        if (c === u.uid) throw new Error("That is your own account's code.");
        await withTimeout(
          setDoc(
            doc(db, "stores", d.storeId),
            toRecord({
              name: String(opts.name || "My shop").slice(0, 100) || "My shop",
              ownerUid: u.uid,
              createdAt: now,
              inviteCode: c,
              currency: opts.currency
                ? String(opts.currency).slice(0, 8)
                : undefined,
            }),
          ),
          WRITE_TIMEOUT_MS,
        );
        await withTimeout(
          setDoc(doc(db, "stores", d.storeId, "members", u.uid), {
            uid: u.uid,
            role: "owner",
            active: true,
            createdAt: now,
          }),
          WRITE_TIMEOUT_MS,
        );
        role = "owner";
      } else if (d.kind === "staff") {
        const r = ["cashier", "manager"].includes(d.role) ? d.role : "cashier";
        await withTimeout(
          setDoc(doc(db, "stores", d.storeId, "members", u.uid), {
            uid: u.uid,
            role: r,
            active: true,
            createdAt: now,
            inviteCode: c,
          }),
          WRITE_TIMEOUT_MS,
        );
        role = r;
      } else {
        throw new Error("That invite is of an unknown kind.");
      }
      storeId = d.storeId;
      try {
        await POSDB.put("settings", { key: "firestoreStore", value: storeId });
      } catch (_) {}
      return { storeId, role };
    },

    /* Turn the Phase A backend ON for this device, pointing at `sid` (the pilot store). Persisted.
     * This is the only switch; omit/disable to stay on the existing backend. */
    async enablePilot(sid) {
      mustBeUnlocked();
      if (!validStoreId(sid)) throw new Error("Enter a valid store id.");
      await POSDB.put("settings", { key: "firestoreStore", value: sid });
      await POSDB.put("settings", { key: "firestoreBackend", value: true });
      storeId = sid;
      return sid;
    },
    async disablePilot() {
      await POSDB.put("settings", { key: "firestoreBackend", value: false });
    },

    /* Drop-in backend sync (A4), same contract sync.js expects from FirebaseBackend:
     * returns {ok, acceptedIds, acceptedPaymentIds, acceptedExtra, rejected, acceptedProducts,
     * deletedProductIds, rejectedProducts, cloudProducts, cloudCustomers, balances}.
     *
     * Owner (and manager) push catalogue changes first so stock exists, then every sale is written
     * in its own Firestore TRANSACTION that also decrements each line's stock. A re-sent sale that
     * is already stored is confirmed WITHOUT decrementing again (idempotent — no double count).
     * Payments, trade customers and the "extra" ledgers are NOT part of the Phase A stores model;
     * they are left pending (never falsely marked synced) and move in Phase B. */
    async sync(payload) {
      if (!(await flagOn())) return { configured: false };
      await load();
      need();
      const u = currentUser();
      if (!u) return { configured: false };
      if (!u.emailVerified)
        throw Object.assign(
          new Error("Verify your email to sync to the cloud store."),
          { noBackoff: true },
        );
      const sid = storeId || (await savedStore());
      if (!validStoreId(sid)) return { configured: false };
      storeId = sid;
      const fs = sdk.fsMod;
      const base = ["stores", sid];
      const canCatalogue = role === "owner" || role === "manager";

      // 1) Catalogue push (owner/manager only). 2) Sales, each transactional with a stock decrement.
      const prod = canCatalogue
        ? await syncProductsWith(fs, db, base, payload.products)
        : {
            accepted: [],
            rejected: [],
            transient: 0,
            attempted: 0,
            done: 0,
            lastError: null,
          };
      const sls = await syncSalesWith(
        fs,
        db,
        base,
        payload.transactions,
        u.uid,
      );
      const acceptedIds = sls.accepted;
      const acceptedProducts = prod.accepted;
      const rejected = sls.rejected;
      const rejectedProducts = prod.rejected;
      const attempted = prod.attempted + sls.attempted;
      const transient = prod.transient + sls.transient;
      const done = prod.done + sls.done;
      const lastError = sls.lastError || prod.lastError;

      if (attempted && transient && !done)
        throw new Error(
          "Could not reach the cloud (" +
            ((lastError && (lastError.code || lastError.message)) ||
              "network") +
            "). Records stay safely on this device.",
        );

      // 3) Pull the catalogue so other devices in the store converge (every member may read it).
      let cloudProducts;
      try {
        const ps = await withTimeout(
          fs.getDocs(fs.collection(db, ...base, "products")),
          WRITE_TIMEOUT_MS,
        );
        cloudProducts = ps.docs.map((x) => x.data());
      } catch (_) {
        /* keep the local catalogue as is */
      }

      return {
        ok: true,
        acceptedIds,
        acceptedPaymentIds: [], // payments are a Phase B concern for the stores model
        acceptedExtra: {},
        rejected,
        balances: {},
        acceptedProducts,
        deletedProductIds: [],
        rejectedProducts,
        cloudProducts,
        cloudCustomers: [],
      };
    },

    _test: {
      toRecord,
      validStoreId,
      validCode,
      storeProductRecord,
      storeSaleRecord,
      unitsByProduct,
      stockAfter,
      syncProductsWith,
      syncSalesWith,
    },
  };
})();
if (typeof module !== "undefined") module.exports = FirestoreBackend;
