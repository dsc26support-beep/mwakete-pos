/* Stock screen: change stock by hand with a recorded reason, and read the movement history.
 * Logic lives in stock.js (StockCore). The movement is saved BEFORE the product's stock changes, so there is always a record. */
const StockUI = (() => {
  const S = StockCore,
    $ = (id) => document.getElementById(id);
  let products = [];

  const form = () => $("stockForm").elements;
  const product = () => products.find((p) => p.id === form().product.value);

  function preview() {
    const out = $("stockPreview");
    const f = form();
    $("stockQtyLabel").textContent =
      f.action.value === "count" ? "Number on the shelf now" : "Quantity";
    if (!product() || f.qty.value === "") {
      out.textContent = "";
      return null;
    }
    const r = S.buildMove(product(), f.action.value, f.qty.value, {
      note: f.note.value,
    });
    out.textContent = r.ok
      ? product().name +
        ": " +
        (Number(product().stock) || 0) +
        " → " +
        r.newStock +
        " (" +
        S.deltaText(r.value.delta) +
        ")"
      : r.error;
    return r.ok ? r : null;
  }

  async function render() {
    if (!$("view-stock")) return;
    products = (await POSDB.all("products")).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    const keepP = $("stockProduct").value;
    $("stockProduct").innerHTML = products.length
      ? products
          .map(
            (p) =>
              `<option value="${esc(p.id)}">${esc(p.name)} (${Number(p.stock) || 0} in stock)</option>`,
          )
          .join("")
      : '<option value="">Add a product first</option>';
    if (products.some((p) => p.id === keepP)) $("stockProduct").value = keepP;
    if (!$("stockAction").options.length)
      $("stockAction").innerHTML = Object.entries(S.ACTIONS)
        .map(([k, a]) => `<option value="${k}">${esc(a.label)}</option>`)
        .join("");
    const byId = new Map(products.map((p) => [p.id, p]));
    const moves = (await POSDB.all("stockMoves"))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 40);
    $("stockMoves").innerHTML = moves.length
      ? moves
          .map(
            (m) =>
              `<div class="sale-row"><div><strong>${esc(m.productName || byId.get(m.productId)?.name || "Product")}</strong><small>${esc(new Date(m.createdAt).toLocaleString())} · ${esc(S.REASONS[m.reason] || m.reason)}${m.note ? " · " + esc(m.note) : ""} · ${m.syncStatus === "synced" ? "Backed up" : m.syncStatus === "rejected" ? "Refused by the cloud" : "Not yet backed up"}</small></div><strong>${esc(S.deltaText(m.delta))}</strong></div>`,
          )
          .join("")
      : '<p class="empty">No stock changes recorded yet.</p>';
    preview();
    await renderTake();
    await renderHistory();
  }

  /* ---------- everything that changed the selected product's stock ---------- */
  async function renderHistory() {
    const id = form().product.value;
    if (!id)
      return ($("productHistoryList").innerHTML =
        '<p class="empty">Choose a product.</p>');
    const [moves, sales, refunds] = await Promise.all([
      POSDB.all("stockMoves"),
      POSDB.all("sales"),
      typeof RefundCore !== "undefined" ? POSDB.all("refunds") : [],
    ]);
    const returns = [];
    for (const r of refunds)
      if (typeof RefundCore !== "undefined")
        for (const u of RefundCore.restockUnits(r))
          if (u.productId === id)
            returns.push({
              id: r.id,
              productId: id,
              units: u.units,
              at: r.createdAt,
              number: r.number,
            });
    const h = S.history(id, moves, sales, returns).slice(0, 60);
    $("productHistoryList").innerHTML = h.length
      ? h
          .map(
            (e) =>
              `<div class="sale-row"><div><strong>${esc(e.text)}</strong><small>${esc(new Date(e.at).toLocaleString())}${e.note ? " · " + esc(e.note) : ""}${e.device ? " · device " + esc(e.device) : ""}</small></div><strong>${esc(S.deltaText(e.delta))}</strong></div>`,
          )
          .join("")
      : '<p class="empty">Nothing recorded for this product yet.</p>';
  }

  /* ---------- stock take ---------- */
  const counts = {};
  /* The stock on record at the moment each count was typed. What is sold between counting and "Apply" comes off the count. */
  const recorded = {};
  async function noteRecord(e) {
    const id = e.target.dataset && e.target.dataset.take;
    if (!id) return;
    const p = await POSDB.get("products", id);
    if (p) recorded[id] = Number(p.stock) || 0;
  }
  const counted = () =>
    products.map((p) =>
      p.id in recorded ? { ...p, stock: recorded[p.id] } : p,
    );
  function readCounts() {
    for (const i of document.querySelectorAll("#takeTable [data-take]"))
      counts[i.dataset.take] = i.value;
    return counts;
  }
  async function renderTake() {
    const q = $("takeFilter").value.toLowerCase().trim();
    const list = products
      .filter(
        (p) =>
          !p.archived &&
          (!q || (p.name + " " + (p.sku || "")).toLowerCase().includes(q)),
      )
      .slice(0, 200);
    readCounts();
    // The same products in the same order: only the numbers on record change, so nobody loses the box they are typing in.
    const rows = [...document.querySelectorAll("#takeTable tbody tr")];
    if (
      rows.length === list.length &&
      list.length &&
      rows.every((r, i) => r.querySelector("[data-take]").dataset.take === list[i].id)
    ) {
      rows.forEach((r, i) => {
        r.cells[0].textContent = list[i].name;
        r.cells[1].textContent = Number(list[i].stock) || 0;
        r.querySelector("[data-take]").setAttribute(
          "aria-label",
          "Counted " + list[i].name,
        );
      });
      return;
    }
    const typing = document.activeElement?.dataset?.take;
    $("takeTable").innerHTML = list.length
      ? `<table><thead><tr><th>Product</th><th>On record</th><th>Counted</th></tr></thead><tbody>${list
          .map(
            (p) =>
              `<tr><td>${esc(p.name)}</td><td>${Number(p.stock) || 0}</td><td><input type="number" inputmode="numeric" min="0" step="1" data-take="${esc(p.id)}" value="${esc(counts[p.id] ?? "")}" aria-label="Counted ${esc(p.name)}"></td></tr>`,
          )
          .join("")}</tbody></table>`
      : '<p class="empty">No products to count.</p>';
    const box =
      typing &&
      [...document.querySelectorAll("#takeTable [data-take]")].find(
        (i) => i.dataset.take === typing,
      );
    if (box) {
      const v = box.value;
      box.focus({ preventScroll: true });
      box.value = ""; // set again after the focus, so the cursor stands behind the number
      box.value = v;
    }
  }
  /* Scanned in the stock take: its row, ready for the number. */
  async function countByCode(code) {
    const hit = ScanCore.findByCode(products, code);
    const p = hit && hit.product;
    if (!p || p.archived)
      return toast(
        p
          ? p.name + " is archived and is not counted."
          : "No product has the barcode " + code + ".",
      );
    $("takeFilter").value = p.name;
    await renderTake();
    const box = [...document.querySelectorAll("#takeTable [data-take]")].find(
      (i) => i.dataset.take === p.id,
    );
    if (!box) return;
    box.focus({ preventScroll: true });
    box.select();
    box.scrollIntoView({ block: "center" });
    if (hit.pack)
      toast(
        "This is the barcode of a pack (" +
          hit.pack.name +
          "). Count single units of " +
          p.name +
          ".",
      );
  }
  function takeResult() {
    readCounts();
    return S.stockTake(counted(), counts);
  }
  function showTake() {
    const t = takeResult();
    $("takeSummary").textContent = !t.rows.length
      ? "Nothing counted yet."
      : (t.errors ? t.errors + " count(s) are not whole numbers. " : "") +
        t.rows.filter((r) => r.variance).length +
        " product(s) differ: short " +
        t.shortUnits +
        ", over " +
        t.overUnits +
        (t.varianceValueAtCost
          ? ", worth " + Number(t.varianceValueAtCost).toFixed(2) + " at cost"
          : "") +
        ".";
    return t;
  }
  async function applyTake() {
    const t = showTake();
    if (!t.rows.length) return toast("Enter at least one count.");
    const dev = (await POSDB.get("settings", "deviceCode"))?.value;
    const r = S.stockTakeMoves(counted(), counts, {
      idFor: () => uid(),
      note: "Stock take " + new Date().toLocaleDateString(),
      deviceId: dev,
    });
    if (!r.ok) return toast(r.error);
    if (!r.moves.length)
      return toast("Every count matches the record. Nothing to change.");
    if (
      !confirm(
        "Change the stock of " +
          r.moves.length +
          " product(s) to the counted numbers?",
      )
    )
      return;
    for (const m of r.moves) {
      await POSDB.put("stockMoves", m.move); // the movement is saved before the stock changes
      await POSDB.addStock(m.move.productId, m.move.delta);
    }
    // Applied: the boxes are empty again. Left in, a second Apply would put back what was sold since.
    for (const i of document.querySelectorAll("#takeTable [data-take]"))
      i.value = "";
    for (const k of Object.keys(counts)) {
      delete counts[k];
      delete recorded[k];
    }
    if (window.Audit)
      Audit.log(
        "product-bulk",
        "Stock take: " + r.moves.length + " product(s) counted",
      );
    toast("Stock take applied to " + r.moves.length + " product(s).");
    if (typeof refresh === "function") await refresh();
    await render();
    $("takeSummary").textContent = "";
  }

  async function init() {
    if (!$("view-stock")) return;
    $("stockForm").addEventListener("input", preview);
    $("stockProduct").addEventListener("change", renderHistory);
    $("takeFilter").addEventListener("input", renderTake);
    $("takeFilter").addEventListener("keydown", (e) => {
      // A scanner types the code and ends with Enter.
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (ScanCore.findByCode(products, e.target.value)) countByCode(e.target.value);
    });
    $("takeTable").addEventListener("input", noteRecord);
    $("takeCheck").addEventListener("click", showTake);
    $("takeApply").addEventListener("click", applyTake);
    $("takeCsv").addEventListener("click", () => {
      const t = takeResult();
      if (!t.rows.length) return toast("Enter at least one count.");
      const url = URL.createObjectURL(
        new Blob(["﻿" + S.stockTakeCsv(t)], { type: "text/csv;charset=utf-8" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download =
        "stock-take-" + new Date().toISOString().slice(0, 10) + ".csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    });
    $("stockForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const formEl = e.currentTarget; // currentTarget is null after an await
      const f = formEl.elements;
      const p = await POSDB.get("products", f.product.value); // re-read: a sale may just have changed it
      const r = S.buildMove(p, f.action.value, f.qty.value, {
        id: uid(),
        note: f.note.value,
      });
      if (!r.ok) return toast(r.error);
      const dev = (await POSDB.get("settings", "deviceCode"))?.value;
      if (dev) r.value.deviceId = dev; // which till made the change
      await POSDB.put("stockMoves", r.value);
      await POSDB.addStock(p.id, r.value.delta); // stock only: the catalogue timestamp is untouched
      formEl.elements.qty.value = "";
      formEl.elements.note.value = "";
      toast(p.name + " is now " + r.newStock + " in stock.");
      if (typeof refresh === "function") await refresh();
      await render();
      if (typeof POSSynchroniser !== "undefined" && navigator.onLine)
        POSSynchroniser.run().catch(() => {});
    });
    await render();
  }
  return { countByCode, init, render };
})();
window.StockUI = StockUI;
