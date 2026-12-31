/* Price lists screen: set every product's price for one list. A discount or an increase fills the boxes, any box can then
 * be changed by hand or put back to the normal price (an empty box), and nothing is saved until "Save prices". Logic lives in wholesale.js (WholesaleCore). */
const PriceSheetUI = (() => {
  const W = WholesaleCore,
    $ = (id) => document.getElementById(id);
  const MAX_ROWS = 200;
  let list = null; // the price list being edited
  let items = []; // products that can be sold
  let draft = new Map(); // product id -> text typed or filled in; only boxes that were changed

  const saved = (p) =>
    p.prices?.[list.id] === undefined ? "" : W.money(p.prices[list.id]);
  const value = (p) => (draft.has(p.id) ? draft.get(p.id) : saved(p));
  function setDraft(p, raw) {
    if (String(raw) === String(saved(p))) draft.delete(p.id);
    else draft.set(p.id, raw);
  }
  function matching() {
    const q = $("sheetSearch").value.trim().toLowerCase();
    return q
      ? items.filter((p) =>
          [p.name, p.sku, p.category].some((s) =>
            String(s || "")
              .toLowerCase()
              .includes(q),
          ),
        )
      : items;
  }

  function renderStatus() {
    $("sheetSave").disabled = !draft.size;
    $("sheetStatus").textContent = draft.size
      ? draft.size + " price(s) changed, not saved yet."
      : "";
  }
  function renderRows() {
    const found = matching();
    const shown = found.slice(0, MAX_ROWS);
    $("sheetFill").textContent = $("sheetSearch").value.trim()
      ? "Fill the " + found.length + " found"
      : "Fill all " + found.length;
    $("sheetFill").disabled = !found.length;
    const special = found.filter((p) => value(p) !== "").length;
    $("sheetRestore").textContent = $("sheetSearch").value.trim()
      ? "Back to normal prices: the " + special + " found"
      : "Back to normal prices: all " + special;
    $("sheetRestore").classList.toggle("hidden", !special);
    $("sheetRows").innerHTML = shown.length
      ? shown
          .map(
            (p) =>
              `<div class="sheet-row" data-sheet-row="${W.esc(p.id)}"><span><strong>${W.esc(p.name)}</strong><small>Normal price ${W.money(p.price)}</small></span><input type="number" inputmode="decimal" min="0" step="0.01" placeholder="${W.money(p.price)}" value="${W.esc(value(p))}" data-sheet-price="${W.esc(p.id)}" aria-label="${W.esc(list.name)} price for ${W.esc(p.name)}"><button class="sheet-back" type="button" data-sheet-back="${W.esc(p.id)}" title="Back to the normal price" aria-label="Back to the normal price: ${W.esc(p.name)}"${value(p) === "" ? " hidden" : ""}>\u21ba</button></div>`,
          )
          .join("") +
        (found.length > MAX_ROWS
          ? `<p class="hint">Showing ${MAX_ROWS} of ${found.length}. Search to see the rest. Filling changes all ${found.length}.</p>`
          : "")
      : `<p class="empty">${items.length ? "No products match." : "Add products first, then set their prices here."}</p>`;
    renderStatus();
  }

  const mayClose = () =>
    !draft.size || confirm("Close without saving the changed prices?");
  function close() {
    list = null;
    draft = new Map();
    $("priceSheet").classList.add("hidden");
  }
  async function open(id) {
    if (list && !mayClose()) return;
    const [all, lists] = await Promise.all([
      POSDB.all("products"),
      W.listPriceLists(POSDB),
    ]);
    list = lists.find((l) => l.id === id) || null;
    if (!list) return close();
    items = all
      .filter((p) => !p.archived)
      .sort((a, b) => a.name.localeCompare(b.name));
    draft = new Map();
    $("sheetTitle").textContent = "Prices for " + list.name;
    $("sheetSearch").value = "";
    $("sheetPercent").value = "";
    $("sheetDirection").value = "down";
    $("sheetUnit").value = "percent";
    renderRows();
    $("priceSheet").classList.remove("hidden");
    $("priceSheet").scrollIntoView({ block: "start" });
    $("sheetPercent").focus({ preventScroll: true });
  }

  function fill() {
    const how = { up: $("sheetDirection").value === "up", amount: $("sheetUnit").value === "amount" };
    const r = W.parseChange($("sheetPercent").value, how);
    if (!r.ok) return toast(r.error);
    let filled = 0;
    const small = []; // cost less than the amount off
    for (const p of matching()) {
      const price = W.changedPrice(p.price, r.value, how);
      if (price === null) {
        small.push(p.name);
        continue;
      }
      // No different after rounding: an empty box, so it goes on following the normal price.
      setDraft(p, price === p.price ? "" : W.money(price));
      filled++;
    }
    renderRows();
    toast(
      filled + " price(s) filled in. Check them, then press Save prices." +
        (small.length
          ? " Not changed, because they cost no more than that amount: " + small.slice(0, 5).join(", ") + (small.length > 5 ? " and " + (small.length - 5) + " more" : "") + "."
          : ""),
    );
  }

  /* An empty box: the special price goes, and the product follows its normal price again. */
  function restore(which) {
    for (const p of which) setDraft(p, "");
    renderRows();
  }
  function restoreAll() {
    const special = matching().filter((p) => value(p) !== "");
    restore(special);
    toast(special.length + " product(s) back to the normal price. Press Save prices to keep it.");
  }

  let saving = false;
  async function save() {
    if (saving || !list || !draft.size) return;
    const lists = (await W.listPriceLists(POSDB)).map((l) => l.id);
    const todo = [];
    let below = 0;
    for (const p of items) {
      if (!draft.has(p.id)) continue;
      const r = W.parsePrice(draft.get(p.id));
      if (!r.ok)
        return toast(p.name + ": use a number with at most 2 decimals.");
      if (!r.empty && CatalogueCore.belowCost(r.value, p.costPrice)) below++;
      todo.push({ id: p.id, value: r.empty ? undefined : r.value });
    }
    if (
      below &&
      !confirm(below + " price(s) are below the cost price. Save them anyway?")
    )
      return;
    saving = true;
    try {
      const target = list;
      // Only the price changes: stock may have moved since this screen was opened.
      for (const t of todo)
        await POSDB.update("products", t.id, (cur) =>
          W.withListPrice(cur, target.id, t.value, lists),
        );
      if (window.Audit)
        Audit.log(
          "product-bulk",
          todo.length + " product(s): price list " + target.name,
        );
      close();
      await refresh();
      await WholesaleUI.render(); // how many products have a special price
      toast(todo.length + " price(s) saved for " + target.name + ".");
    } finally {
      saving = false;
    }
  }

  function init() {
    $("sheetSearch").addEventListener("input", renderRows);
    $("sheetFill").addEventListener("click", fill);
    $("sheetRestore").addEventListener("click", restoreAll);
    $("sheetRows").addEventListener("click", (e) => {
      const b = e.target.closest("[data-sheet-back]");
      const p = b && items.find((x) => x.id === b.dataset.sheetBack);
      if (!p) return;
      restore([p]);
      $("sheetRows").querySelector('[data-sheet-price="' + CSS.escape(p.id) + '"]').focus();
    });
    $("sheetPercent").addEventListener("keydown", (e) => {
      if (e.key === "Enter") fill();
    });
    $("sheetRows").addEventListener("input", (e) => {
      const id = e.target.dataset.sheetPrice;
      const p = id && items.find((x) => x.id === id);
      if (!p) return;
      // A half-typed number reads as "", which would clear the price: keep it as a mistake to report instead.
      setDraft(p, e.target.validity.badInput ? "?" : e.target.value);
      e.target.parentElement.querySelector("[data-sheet-back]").hidden = value(p) === "";
      renderStatus();
    });
    $("sheetSave").addEventListener("click", save);
    $("sheetClose").addEventListener("click", () => {
      if (mayClose()) close();
    });
    $("priceListList").addEventListener("click", (e) => {
      const b = e.target.closest("[data-set-prices]");
      if (b) open(b.dataset.setPrices);
    });
  }
  /* The list was removed while its prices were open. */
  function removed(id) {
    if (list && list.id === id) close();
  }
  return { init, open, removed };
})();
window.PriceSheetUI = PriceSheetUI;
