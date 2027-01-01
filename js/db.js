/* Local-first database. IndexedDB is the durable offline queue; never silently discard pending sales. */
const POSDB = (() => {
  const NAME = "mwakete-pos-v1",
    VERSION = 5;
  let db;
  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("products")) {
          const s = d.createObjectStore("products", { keyPath: "id" });
          s.createIndex("sku", "sku", { unique: false });
        }
        if (!d.objectStoreNames.contains("sales")) {
          const s = d.createObjectStore("sales", { keyPath: "id" });
          s.createIndex("createdAt", "createdAt");
        }
        if (!d.objectStoreNames.contains("settings"))
          d.createObjectStore("settings", { keyPath: "key" });
        if (!d.objectStoreNames.contains("customers")) {
          const s = d.createObjectStore("customers", { keyPath: "id" });
          s.createIndex("name", "name");
        }
        if (!d.objectStoreNames.contains("priceLists"))
          d.createObjectStore("priceLists", { keyPath: "id" });
        if (!d.objectStoreNames.contains("payments")) {
          const s = d.createObjectStore("payments", { keyPath: "id" });
          s.createIndex("customerId", "customerId");
        }
        // Version 5 (additive): credit notes, register shifts, stock movements, suppliers, purchase orders, quotes.
        if (!d.objectStoreNames.contains("refunds")) {
          const s = d.createObjectStore("refunds", { keyPath: "id" });
          s.createIndex("saleId", "saleId");
        }
        if (!d.objectStoreNames.contains("registers"))
          d.createObjectStore("registers", { keyPath: "id" });
        if (!d.objectStoreNames.contains("stockMoves")) {
          const s = d.createObjectStore("stockMoves", { keyPath: "id" });
          s.createIndex("productId", "productId");
        }
        if (!d.objectStoreNames.contains("suppliers"))
          d.createObjectStore("suppliers", { keyPath: "id" });
        if (!d.objectStoreNames.contains("purchaseOrders"))
          d.createObjectStore("purchaseOrders", { keyPath: "id" });
        if (!d.objectStoreNames.contains("quotes"))
          d.createObjectStore("quotes", { keyPath: "id" });
      };
      req.onsuccess = () => {
        db = req.result;
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
  }
  // Tells StockLink that a product may have changed, so the store hears of a sale at once.
  function stockEvent() {
    if (typeof document !== "undefined")
      document.dispatchEvent(new CustomEvent("pos:stock"));
  }
  function tx(store, mode = "readonly") {
    return db.transaction(store, mode).objectStore(store);
  }
  function all(store) {
    return new Promise((res, rej) => {
      const r = tx(store).getAll();
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  function get(store, key) {
    return new Promise((res, rej) => {
      const r = tx(store).get(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  function put(store, value) {
    return new Promise((res, rej) => {
      const r = tx(store, "readwrite").put(value);
      r.onsuccess = () => {
        res(value);
        if (store === "products") stockEvent();
      };
      r.onerror = () => rej(r.error);
    });
  }
  /* Read, change and write one record in a single transaction, so two writers can never
   * overwrite each other's change. fn(record) returns the new record, or null to leave it. */
  function update(store, key, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(store, "readwrite");
      const s = t.objectStore(store);
      let out = null;
      const r = s.get(key);
      r.onsuccess = () => {
        try {
          out = r.result ? fn(r.result) || null : null;
          if (out) s.put(out);
        } catch (e) {
          t.abort();
          rej(e);
        }
      };
      t.oncomplete = () => {
        res(out);
        if (out && store === "products") stockEvent();
      };
      t.onerror = () => rej(t.error);
    });
  }
  /* What changed from `before` to `next`, put on `cur`, the record as it is now. A product may be sold, or changed online,
   * while a screen with an older copy is open. Stock is a difference, not a number: 5 to 7 on a record that says 4 is 6. */
  function changed(cur, before, next) {
    const out = { ...cur };
    for (const k of new Set([...Object.keys(before), ...Object.keys(next)])) {
      if (JSON.stringify(before[k]) === JSON.stringify(next[k])) continue;
      if (k === "stock")
        out.stock = Math.max(
          0,
          (Number(cur.stock) || 0) +
            (Number(next.stock) || 0) -
            (Number(before.stock) || 0),
        );
      else if (next[k] === undefined) delete out[k];
      else out[k] = next[k];
    }
    return out;
  }
  /* Saves an edited product. Resolves to what was saved, or null when the product is no longer there. */
  const saveProduct = (before, next) =>
    update("products", next.id, (cur) => changed(cur, before, next));
  /* Adds units to a product's stock (or takes them off): never the count from a screen. */
  const addStock = (id, units) =>
    update("products", id, (cur) => ({
      ...cur,
      stock: Math.max(0, (Number(cur.stock) || 0) + units),
    }));
  function remove(store, key) {
    return new Promise((res, rej) => {
      const r = tx(store, "readwrite").delete(key);
      r.onsuccess = () => res();
      r.onerror = () => rej(r.error);
    });
  }
  /* Every record of every store, in one transaction: all or nothing. The connection closes behind it, so nothing that is
   * still running on this screen can write into the empty database. Start the app again after this. */
  function erase() {
    return new Promise((res, rej) => {
      const t = db.transaction([...db.objectStoreNames], "readwrite");
      for (const s of db.objectStoreNames) t.objectStore(s).clear();
      t.oncomplete = () => res();
      t.onerror = t.onabort = () => rej(t.error || new Error("storage"));
      db.close();
    });
  }
  return {
    open,
    erase,
    all,
    get,
    put,
    update,
    remove,
    changed,
    saveProduct,
    addStock,
  };
})();
if (typeof module !== "undefined") module.exports = POSDB;
