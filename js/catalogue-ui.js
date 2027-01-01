/* Product list screen: search/filter, availability badges, edit dialog (description, cost, unit, picture, archive),
 * bulk edits, stock valuation and out-of-stock alerts. Logic lives in catalogue.js (CatalogueCore).
 * Cost price and pictures stay on this device; they are never sent to the cloud. */
const CatalogueUI = (() => {
  const K = CatalogueCore,
    $ = (id) => document.getElementById(id);
  const fmt = (n) => Number(n || 0).toFixed(2);
  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const MAX_ROWS = 200;
  let all = [];
  let editing = null;
  let pendingImage; // undefined = untouched, string = new picture
  const selected = new Set();

  const opts = () => ({
    q: $("prodFilterText").value,
    category: $("prodFilterCat").value,
    availability: $("prodFilterAvail").value,
  });

  function renderFilters() {
    const cur = $("prodFilterCat").value;
    $("prodFilterCat").innerHTML =
      '<option value="">All categories</option><option value="__none__">No category</option>' +
      K.categories(all)
        .map((c) => `<option value="${esc(c)}">${esc(c)}</option>`)
        .join("");
    $("prodFilterCat").value = [...$("prodFilterCat").options].some(
      (o) => o.value === cur,
    )
      ? cur
      : "";
  }

  /* The category box offers the Mwakete MARKETPLACE categories first (so a POS item tags onto the same list
   * shoppers browse, and the Integration Hub can match it), then any other wording this shop already uses. */
  const marketplace = () =>
    window.MarketplaceCategories ? MarketplaceCategories.pickable() : [];
  function renderCategoryList() {
    const mkt = marketplace().map((c) => c.label);
    $("categoryList").innerHTML = [
      ...mkt,
      ...K.categories(all).filter((c) => !mkt.includes(c)),
    ]
      .map((c) => `<option value="${esc(c)}"></option>`)
      .join("");
  }

  const suggestion = (f) =>
    window.CategorySuggest
      ? CategorySuggest.suggest(f.name.value, {
          products: all.filter((p) => p !== editing),
          categories: marketplace(),
        })
      : "";
  /* What is saved: the box, or the suggestion shown in it while it is empty (owner, 1 January 2027). */
  const categoryOf = (f) => f.category.value.trim() || suggestion(f);
  const EXAMPLE = "e.g. Food & Groceries";
  /* The suggestion is a button inside the empty category box. Tapped, it fills the box; tap beside it to type your
   * own, and it makes way. */
  function suggestCategory(form) {
    const f = form.elements;
    const b = form.querySelector("[data-suggest-category]");
    const label =
      f.category.value.trim() || document.activeElement === f.category
        ? ""
        : suggestion(f);
    b.hidden = !label;
    b.dataset.suggestCategory = label;
    b.textContent = label;
    if (label) b.setAttribute("aria-label", label + ": use this category");
    f.category.placeholder = label ? "" : EXAMPLE;
  }
  function bindSuggest(form) {
    const f = form.elements;
    let timer;
    f.name.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => suggestCategory(form), 150);
    });
    ["input", "focus", "blur"].forEach((e) =>
      f.category.addEventListener(e, () => suggestCategory(form)),
    );
    form
      .querySelector("[data-suggest-category]")
      .addEventListener("click", (e) => {
        f.category.value = e.currentTarget.dataset.suggestCategory;
        suggestCategory(form);
        f.category.focus();
      });
  }

  function renderSummary() {
    const out = all.filter((p) => K.availability(p) === "out").length;
    const low = all.filter((p) => K.availability(p) === "low").length;
    $("stockAlerts").textContent =
      out || low
        ? `${out} out of stock · ${low} low stock (counts are kept on this device).`
        : "No stock alerts.";
    const v = K.valuation(all);
    $("stockValue").textContent =
      `Stock on hand: ${v.units} unit(s) worth ${fmt(v.retailValue)} at selling price` +
      (v.costedProducts
        ? `; ${fmt(v.costValue)} at cost` +
          (v.missingCost
            ? ` (${v.missingCost} stocked product(s) have no cost price and are left out of the cost figure).`
            : ".")
        : ". Add cost prices to see stock value at cost.");
  }

  function renderTable() {
    const list = K.filter(all, opts());
    const shown = list.slice(0, MAX_ROWS);
    for (const id of [...selected])
      if (!all.some((p) => p.id === id)) selected.delete(id);
    $("productTable").innerHTML = list.length
      ? `<table class="product-list"><thead><tr><th><span class="sr-only">Select</span></th><th>Product</th><th>SKU / barcode</th><th>Price</th><th>Stock</th><th>Status</th><th></th></tr></thead><tbody>${shown
          .map((p) => {
            const a = K.availability(p);
            return `<tr><td class="p-sel" data-owner-only><input type="checkbox" data-sel="${esc(p.id)}" aria-label="Select ${esc(p.name)}"${selected.has(p.id) ? " checked" : ""}></td><td class="p-name">${K.validImage(p.image) ? `<img class="thumb" src="${esc(p.image)}" alt="" loading="lazy">` : ""}${esc(p.name)}${p.unit && p.unit !== "each" ? ` <small>per ${esc(p.unit)}</small>` : ""}</td><td class="p-sku${p.sku ? "" : " p-none"}">${esc(p.sku || "—")}</td><td class="p-price">${fmt(p.price)}</td><td class="p-stock">${esc(p.stock)}<span class="p-unit"> in stock</span></td><td class="p-status">${a === "available" ? "" : `<span class="badge ${a}">${K.AVAIL_LABEL[a]}</span>`}</td><td class="p-act" data-owner-only><div class="p-buttons"><div class="p-remove"><button class="remove-button" type="button" data-ask-remove aria-expanded="false" aria-label="Remove ${esc(p.name)}">Remove</button><button class="remove-x" type="button" data-delete="${esc(p.id)}" aria-label="Confirm: remove ${esc(p.name)}" hidden>×</button></div><button class="edit-button" type="button" data-edit="${esc(p.id)}" aria-label="Edit ${esc(p.name)}">Edit</button></div></td></tr>`;
          })
          .join(
            "",
          )}</tbody></table>${list.length > MAX_ROWS ? `<p class="hint">Showing the first ${MAX_ROWS} of ${list.length} products. Use <strong>Export products</strong> below to see them all.</p>` : ""}`
      : all.length
        ? '<p class="empty">No products match these filters.</p>'
        : '<p class="empty">No products added yet.</p>';
  }

  /* Without a list it draws the last one again. It must never empty the page: the callers after a sync pass none. */
  function render(products) {
    all = products || all;
    renderFilters();
    renderCategoryList();
    renderSummary();
    renderTable();
  }

  /* ---------- picture ---------- */
  const SHARP_SIDE = 1000; // for the online store
  /* { url: the small photo for this till, sharp: the larger one for the online store }, or null. */
  function readPhoto(file) {
    return new Promise((resolve) => {
      const fr = new FileReader();
      fr.onerror = () => resolve(null);
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(null);
        img.onload = () => {
          try {
            const s = K.thumbSize(img.width, img.height);
            const c = document.createElement("canvas");
            c.width = s.w;
            c.height = s.h;
            c.getContext("2d").drawImage(img, 0, 0, s.w, s.h);
            let q = 0.7;
            let url = c.toDataURL("image/jpeg", q);
            while (!K.validImage(url) && q > 0.2) {
              q -= 0.15;
              url = c.toDataURL("image/jpeg", q);
            }
            if (!K.validImage(url)) return resolve(null);
            const b = K.thumbSize(img.width, img.height, SHARP_SIDE);
            const big = document.createElement("canvas");
            big.width = b.w;
            big.height = b.h;
            const x = big.getContext("2d");
            x.fillStyle = "#fff"; // behind a see-through picture
            x.fillRect(0, 0, b.w, b.h);
            x.drawImage(img, 0, 0, b.w, b.h);
            resolve({ url, sharp: big.toDataURL("image/jpeg", 0.8) });
          } catch {
            resolve(null);
          }
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  const unitOptions = () =>
    K.UNITS.map((u) => `<option value="${u}">${u}</option>`).join("");
  // Selling below the cost the owner entered is allowed, but never by accident.
  const costOk = (p) =>
    !K.belowCost(p.price, p.costPrice) ||
    confirm(
      "The price " +
        fmt(p.price) +
        " is below the cost " +
        fmt(p.costPrice) +
        ". Save it anyway?",
    );

  /* ---------- add form ---------- */
  /* Puts the category, picture and "More details" of the Add form on a new product. Returns null if something is wrong. */
  async function completeNew(product, form) {
    const f = form.elements;
    const r = K.applyEdit(product, {
      category: categoryOf(f),
      costPrice: f.costPrice.value,
      barcode: f.barcode.value,
      reorderLevel: f.reorderLevel.value,
      description: f.description.value,
      qtyBreaks: f.qtyBreaks.value,
      minQty: f.minQty.value,
      ...(f.unit.value === "each" ? {} : { unit: f.unit.value }),
    });
    if (!r.ok) {
      toast(r.error);
      return null;
    }
    if (!costOk(r.product)) return null;
    const file = f.imageFile.files && f.imageFile.files[0];
    if (file) {
      const photo = await readPhoto(file);
      if (!photo) {
        toast("That picture could not be used. Try a smaller photo.");
        return null;
      }
      r.product.image = photo.url;
      await Photos.keepSharp(r.product.id, photo.url, photo.sharp);
    }
    return r.product;
  }
  function afterAdd(form) {
    $("productMore").open = false;
    suggestCategory(form);
  }

  /* ---------- edit dialog ---------- */
  function openEdit(id) {
    const p = all.find((x) => x.id === id);
    if (!p) return;
    editing = p;
    pendingImage = undefined;
    const f = $("productEditForm").elements;
    f.name.value = p.name || "";
    f.price.value = p.price;
    f.costPrice.value = p.costPrice ?? "";
    f.category.value = p.category || "";
    f.reorderLevel.value = p.reorderLevel ?? "";
    f.unit.innerHTML = unitOptions();
    f.unit.value = p.unit || "each";
    f.description.value = p.description || "";
    f.archived.checked = !!p.archived;
    f.barcode.value = p.barcode || "";
    f.qtyBreaks.value = K.breaksText(p.qtyBreaks);
    f.minQty.value = p.minQty ?? "";
    f.clearImage.checked = false;
    ProductCode.opened(p);
    f.imageFile.value = "";
    const h = (p.priceHistory || []).slice(-5).reverse();
    $("productHistory").textContent = h.length
      ? "Recent price changes: " +
        h
          .map(
            (e) =>
              new Date(e.at).toLocaleDateString() +
              " " +
              fmt(e.from) +
              " → " +
              fmt(e.to),
          )
          .join("; ")
      : "No price changes recorded yet.";
    suggestCategory($("productEditForm"));
    if (window.WholesaleUI) WholesaleUI.showEditTrade(p);
    $("productEditPanel").classList.remove("hidden");
    f.name.focus();
  }
  async function saveEdit(e) {
    e.preventDefault();
    if (!editing) return;
    const form = e.currentTarget; // captured before any await
    const f = form.elements;
    const input = {
      name: f.name.value,
      price: f.price.value,
      costPrice: f.costPrice.value,
      sku: f.sku.value,
      category: categoryOf(f),
      reorderLevel: f.reorderLevel.value,
      unit: f.unit.value,
      description: f.description.value,
      archived: f.archived.checked,
      qtyBreaks: f.qtyBreaks.value,
      minQty: f.minQty.value,
      barcode: f.barcode.value,
    };
    const r = K.applyEdit(editing, input);
    if (!r.ok) return toast(r.error);
    if (!(await ProductCode.check(form))) return;
    const next = window.WholesaleUI
      ? WholesaleUI.readEditTrade(r.product)
      : r.product;
    if (!next) return;
    // Special prices and fixed pack prices count too.
    const lowest = window.WholesaleUI
      ? WholesaleCore.lowestUnitPrice(next)
      : next.price;
    if (!costOk({ ...next, price: lowest })) return;
    let photo = null;
    if (f.clearImage.checked) delete next.image;
    else if (f.imageFile.files && f.imageFile.files[0]) {
      photo = await readPhoto(f.imageFile.files[0]);
      if (!photo)
        return toast("That picture could not be used. Try a smaller photo.");
      next.image = photo.url;
    }
    if (!(await POSDB.saveProduct(editing, next)))
      return toast("This product was removed. Nothing was saved.");
    if (photo) await Photos.keepSharp(next.id, photo.url, photo.sharp);
    if (window.Audit)
      Audit.log(
        "product-edit",
        next.name +
          (next.price !== editing.price
            ? ": price " + fmt(editing.price) + " to " + fmt(next.price)
            : ""),
      );
    $("productEditPanel").classList.add("hidden");
    const before = editing;
    editing = null;
    await refresh();
    toast("Product saved on this device.");
    await OnlineArchive.changed([before], [next]);
  }

  /* ---------- bulk ---------- */
  async function applyBulk() {
    const type = $("bulkType").value;
    const raw = $("bulkValue").value;
    const change = { type };
    if (type === "percent") change.value = Number(raw);
    else if (type === "category" || type === "unit") change.value = raw.trim();
    const r = K.bulk(all, [...selected], change);
    if (!r.ok) return toast(r.error);
    if (!r.changed.length) return toast("Nothing changed.");
    if (!confirm("Change " + r.changed.length + " product(s)?")) return;
    const before = new Map(all.map((p) => [p.id, p]));
    for (const p of r.changed) await POSDB.saveProduct(before.get(p.id), p);
    if (window.Audit)
      Audit.log(
        "product-bulk",
        r.changed.length + " product(s): " + type + (raw ? " " + raw : ""),
      );
    selected.clear();
    $("prodSelectAll").checked = false;
    await refresh();
    toast(r.changed.length + " product(s) updated.");
    await OnlineArchive.changed([...before.values()], r.changed);
  }

  /* Remove only shows its X; the X is what deletes (app.js asks first). One X is open at a time. */
  function showRemoveX(button) {
    for (const b of $("productTable").querySelectorAll("[data-ask-remove]")) {
      const open = b === button && b.nextElementSibling.hidden;
      b.nextElementSibling.hidden = !open;
      b.setAttribute("aria-expanded", String(open));
    }
  }

  function bind() {
    for (const id of ["prodFilterText", "prodFilterCat", "prodFilterAvail"])
      $(id).addEventListener("input", renderTable);
    $("productTable").addEventListener("click", (e) => {
      const b = e.target.closest("[data-edit]");
      if (b) openEdit(b.dataset.edit);
      const r = e.target.closest("[data-ask-remove]");
      if (r) showRemoveX(r);
    });
    $("productTable").addEventListener("change", (e) => {
      const c = e.target.closest("[data-sel]");
      if (!c) return;
      if (c.checked) selected.add(c.dataset.sel);
      else selected.delete(c.dataset.sel);
    });
    $("prodSelectAll").addEventListener("change", (e) => {
      const on = e.target.checked;
      for (const p of K.filter(all, opts()).slice(0, MAX_ROWS))
        on ? selected.add(p.id) : selected.delete(p.id);
      renderTable();
    });
    $("productEditForm").addEventListener("submit", saveEdit);
    $("productEditCancel").addEventListener("click", () =>
      $("productEditPanel").classList.add("hidden"),
    );
    const add = $("productForm");
    add.elements.unit.innerHTML = unitOptions();
    bindSuggest(add);
    bindSuggest($("productEditForm"));
    // A wrong value inside the closed "More details" must be seen, or the browser refuses to save without saying why.
    add.addEventListener(
      "invalid",
      (e) => {
        const d = e.target.closest("details");
        if (d) d.open = true;
      },
      true,
    );
    $("bulkApply").addEventListener("click", applyBulk);
    $("stockReportCsv").addEventListener("click", () => {
      const url = URL.createObjectURL(
        new Blob(["﻿" + K.stockReportCsv(all)], {
          type: "text/csv;charset=utf-8",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download =
        "stock-report-" + new Date().toISOString().slice(0, 10) + ".csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    });
    // Print only the product list and its totals.
    $("stockReportPrint").addEventListener("click", () => {
      document.body.classList.add("print-products");
      const done = () => {
        document.body.classList.remove("print-products");
        window.removeEventListener("afterprint", done);
      };
      window.addEventListener("afterprint", done);
      window.print();
    });
    $("bulkType").addEventListener("change", () => {
      const t = $("bulkType").value;
      $("bulkValue").classList.toggle(
        "hidden",
        t === "archive" || t === "restore",
      );
      $("bulkValue").placeholder =
        t === "percent"
          ? "e.g. 10 or -5"
          : t === "unit"
            ? "each, kg, L…"
            : "Value";
    });
  }
  async function init() {
    bind();
  }
  return {
    picked: () => [...selected], init, render, completeNew, afterAdd, openEdit };
})();
if (typeof window !== "undefined") window.CatalogueUI = CatalogueUI;
