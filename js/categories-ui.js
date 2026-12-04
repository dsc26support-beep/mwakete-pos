/* CategoryUI — the one-time move of products' typed categories onto Mwakete's list, and its undo.
 * Runs once per device (settings row "categoryMapV1"). Each change goes through CatalogueCore.applyEdit, so it syncs like any
 * other product edit. The old text is kept on this device only (settings row "categoryMapUndo"), never as a new product field.
 * Typed categories that match nothing clearly are left exactly as typed. */
const CategoryUI = (() => {
  const $ = (id) => document.getElementById(id);
  const K = CatalogueCore,
    C = CategoryCore;

  async function undoRow() {
    return POSDB.get("settings", "categoryMapUndo");
  }
  async function showUndo() {
    const row = await undoRow();
    const btn = $("categoryUndo");
    if (btn)
      btn.classList.toggle(
        "hidden",
        !(row && row.value && row.value.items && row.value.items.length),
      );
  }

  // Moves the products. Returns {moved, kept}. `now` is for tests.
  async function run(now) {
    const products = await POSDB.all("products");
    const { changes, kept } = C.plan(products);
    const byId = new Map(products.map((p) => [p.id, p]));
    const done = [];
    for (const c of changes) {
      const p = byId.get(c.id);
      const r = p && K.applyEdit(p, { category: c.to }, { now });
      if (!r || !r.ok) continue;
      await POSDB.put("products", r.product);
      done.push(c);
    }
    if (done.length)
      await POSDB.put("settings", {
        key: "categoryMapUndo",
        value: { at: now || Date.now(), items: done },
      });
    await POSDB.put("settings", {
      key: "categoryMapV1",
      value: { at: now || Date.now(), moved: done.length, kept },
    });
    if (done.length && window.Audit)
      Audit.log(
        "category-move",
        done.length + " product(s) moved to Mwakete categories",
      );
    return { moved: done.length, kept };
  }

  // Puts back the typed text, but only for products whose category is still the one we set.
  async function undo(now) {
    const row = await undoRow();
    const items = (row && row.value && row.value.items) || [];
    let restored = 0;
    for (const it of items) {
      const p = await POSDB.get("products", it.id);
      if (!p || p.category !== it.to) continue;
      const r = K.applyEdit(p, { category: it.from }, { now });
      if (!r.ok) continue;
      await POSDB.put("products", r.product);
      restored++;
    }
    await POSDB.remove("settings", "categoryMapUndo");
    return { restored };
  }

  async function init() {
    const flag = await POSDB.get("settings", "categoryMapV1");
    if (!flag) {
      const r = await run();
      if (r.moved) {
        if (typeof refresh === "function") await refresh();
        toast(
          r.moved +
            " product(s) moved to Mwakete categories" +
            (r.kept ? "; " + r.kept + " left as typed." : "."),
        );
      }
    }
    const btn = $("categoryUndo");
    if (btn)
      btn.addEventListener("click", async () => {
        if (
          !confirm(
            "Put the old category text back on the products that were moved?",
          )
        )
          return;
        const r = await undo();
        await showUndo();
        if (typeof refresh === "function") await refresh();
        toast(r.restored + " product(s) restored.");
      });
    await showUndo();
  }
  return { init, run, undo };
})();
window.CategoryUI = CategoryUI;
