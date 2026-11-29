/* Wholesale Purchasing screen: suppliers, purchase orders (draft -> ordered), partial deliveries, close / cancel.
 * Logic lives in purchasing.js (PurchasingCore). Receiving goods adds stock ATOMICALLY (POSDB.transact).
 * The ledger behind it is NOT production-ready (no verified sign-in) and stays off until the owner enables it.
 * Relies on app.js globals `toast` and `refresh`.
 */
const PurchasingUI = (() => {
  const P = PurchasingCore,
    T = TierCore,
    $ = (id) => document.getElementById(id);
  let tier = T.DEFAULT_TIER,
    draftLines = [],
    editingId = null,
    openPoId = null,
    showReceive = false,
    saving = false,
    lastText = "";
  const newId = () =>
    crypto.randomUUID
      ? crypto.randomUUID()
      : "po-" + Date.now() + "-" + Math.random().toString(16).slice(2);
  const on = () => T.has(tier, "purchaseOrders");

  async function loadAll() {
    const [suppliers, products, orders, receipts, events] = await Promise.all([
      P.listSuppliers(POSDB),
      POSDB.all("products"),
      POSDB.all("purchaseOrders"),
      POSDB.all("receipts"),
      POSDB.all("poEvents"),
    ]);
    return { suppliers, products, orders, receipts, events };
  }

  /* ----- rendering ----- */
  function renderDraft() {
    $("poDraftLines").innerHTML = draftLines.length
      ? draftLines.map(P.draftLineRow).join("")
      : '<p class="empty">No products added yet.</p>';
    $("poDraftTotal").innerHTML = draftLines.length
      ? "Order total: <strong>" + P.money(P.poTotal(draftLines)) + "</strong>"
      : "";
    $("poFormTitle").textContent = editingId
      ? "Edit draft purchase order"
      : "New purchase order";
  }
  function productChanged(products) {
    const p = products.find((x) => x.id === $("poProduct").value);
    const packSel = $("poPack");
    packSel.innerHTML =
      '<option value="">Single units</option>' +
      ((p && p.packs) || [])
        .map(
          (k) =>
            `<option value="${P.esc(k.id)}">${P.esc(k.name)} of ${P.esc(k.units)}</option>`,
        )
        .join("");
    $("poPackLabel").classList.toggle(
      "hidden",
      !(p && p.packs && p.packs.length),
    );
    $("poCost").placeholder =
      p && p.lastCost !== undefined
        ? "Last cost " + P.money(p.lastCost)
        : "0.00";
  }

  async function render() {
    tier = await T.getTier(POSDB);
    if (!on()) return;
    const { suppliers, products, orders, receipts, events } = await loadAll();
    $("supplierList").innerHTML = suppliers.length
      ? suppliers.map(P.supplierRow).join("")
      : '<p class="empty">No suppliers yet.</p>';
    const keepS = $("poSupplier").value,
      keepP = $("poProduct").value;
    $("poSupplier").innerHTML =
      '<option value="">Choose supplier…</option>' +
      suppliers
        .map((s) => `<option value="${P.esc(s.id)}">${P.esc(s.name)}</option>`)
        .join("");
    if (suppliers.some((s) => s.id === keepS)) $("poSupplier").value = keepS;
    $("poProduct").innerHTML =
      '<option value="">Choose product…</option>' +
      products
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(
          (p) =>
            `<option value="${P.esc(p.id)}">${P.esc(p.name)} (stock ${P.esc(p.stock)})</option>`,
        )
        .join("");
    if (products.some((p) => p.id === keepP)) $("poProduct").value = keepP;
    productChanged(products);
    renderDraft();
    const sorted = orders
      .slice()
      .sort(
        (a, b) => (b.orderedAt || b.createdAt) - (a.orderedAt || a.createdAt),
      );
    $("poList").innerHTML = sorted.length
      ? sorted.map((o) => P.poRow(o, P.poState(o, receipts, events))).join("")
      : '<p class="empty">No purchase orders yet.</p>';
    const rejected = [...orders, ...receipts, ...events].filter(
      (r) => r.syncStatus === "rejected",
    ).length;
    $("poRejectedBox").classList.toggle("hidden", !rejected);
    $("poRejectedCount").textContent = rejected;
    if (openPoId) await showPo(openPoId, false);
  }

  /* ----- the order window ----- */
  async function showPo(id, focus = true) {
    const po = await POSDB.get("purchaseOrders", id);
    if (!po) {
      $("poPanel").classList.add("hidden");
      openPoId = null;
      return;
    }
    openPoId = id;
    const [receipts, events, name] = await Promise.all([
      POSDB.all("receipts"),
      POSDB.all("poEvents"),
      POSDB.get("settings", "businessName"),
    ]);
    const st = P.poState(po, receipts, events);
    lastText = P.buildPoText(po, st, { name: name?.value || "Mwakete POS" });
    let html = `<pre class="receipt">${P.esc(lastText)}</pre>`;
    const act = [];
    if (po.status === "draft") {
      act.push(
        ["data-po-order", "Mark as ordered", "primary"],
        ["data-po-edit", "Edit", "secondary"],
        ["data-po-delete", "Delete draft", "secondary"],
      );
    } else {
      if (P.canReceive(po, st))
        act.push(["data-po-receive", "Receive goods", "primary"]);
      if (P.canClose(po, st))
        act.push(["data-po-close", "Close order", "secondary"]);
      if (P.canCancel(po, st))
        act.push(["data-po-cancel", "Cancel order", "secondary"]);
    }
    if (showReceive && po.status === "ordered" && P.canReceive(po, st)) {
      html += `<div class="recv-box"><h3>Receive goods</h3><p class="hint">Enter how many of each product arrived in this delivery. Stock goes up when you save.</p>${P.receiveRows(po, st)}<label class="field-label">Note (optional)<input id="poRecvNote" maxlength="200" placeholder="e.g. first lorry"></label><button class="button primary" type="button" data-po-save-receipt>Save delivery</button></div>`;
    }
    $("poBody").innerHTML = html;
    $("poActions").innerHTML = act
      .map(
        ([a, t, k]) =>
          `<button class="button ${k}" type="button" ${a}>${t}</button>`,
      )
      .join("");
    $("poPanel").classList.remove("hidden");
    if (focus) $("poHide").focus();
  }
  function hidePo() {
    openPoId = null;
    showReceive = false;
    $("poPanel").classList.add("hidden");
  }

  /* ----- actions ----- */
  async function addSupplier(form) {
    const f = form.elements;
    const r = await P.addSupplier(
      POSDB,
      { name: f.name.value, phone: f.phone.value, notes: f.notes.value },
      newId(),
    );
    if (!r.ok) return toast(r.error);
    form.reset();
    await render();
    toast("Supplier saved on this device.");
  }

  async function addLine() {
    const products = await POSDB.all("products");
    const v = P.validateLine(
      {
        productId: $("poProduct").value,
        qty: $("poQty").value,
        unitCost: $("poCost").value,
        packId: $("poPack").value,
      },
      products,
    );
    if (!v.ok) return toast(v.error);
    draftLines.push(v.line);
    $("poQty").value = "";
    $("poCost").value = "";
    renderDraft();
  }

  async function saveOrder(order) {
    if (saving) return;
    saving = true;
    try {
      const suppliers = await P.listSuppliers(POSDB);
      const supplier = suppliers.find((s) => s.id === $("poSupplier").value);
      const existing = editingId
        ? await POSDB.get("purchaseOrders", editingId)
        : null;
      const currency = (await POSDB.get("settings", "currency"))?.value || "";
      const d = P.buildDraft({
        id: editingId || newId(),
        supplier,
        lines: draftLines,
        notes: $("poNotes").value,
        currency,
        existing,
      });
      if (!d.ok) return toast(d.error);
      let po = d.po;
      if (order) {
        const m = P.markOrdered(po, await P.nextNumber(POSDB));
        if (!m.ok) return toast(m.error);
        po = m.po;
      }
      const linesAtStart = draftLines,
        editingAtStart = editingId;
      await POSDB.put("purchaseOrders", po);
      // Clear the form only if the user has not started another edit while this save was finishing.
      if (draftLines === linesAtStart && editingId === editingAtStart) {
        draftLines = [];
        editingId = null;
        $("poNotes").value = "";
      }
      await render();
      toast(
        order
          ? "Order " + po.number + " placed. Not confirmed until you sync."
          : "Draft saved on this device.",
      );
      if (order) await showPo(po.id);
    } finally {
      saving = false;
    }
  }

  async function markDraftOrdered(id) {
    const po = await POSDB.get("purchaseOrders", id);
    if (!po || po.status !== "draft") return;
    if (!confirm("Place this order? Its lines cannot be changed afterwards."))
      return;
    const m = P.markOrdered(po, await P.nextNumber(POSDB));
    if (!m.ok) return toast(m.error);
    await POSDB.put("purchaseOrders", m.po);
    await render();
    toast("Order " + m.po.number + " placed. Not confirmed until you sync.");
  }

  async function saveDelivery() {
    if (saving || !openPoId) return;
    saving = true;
    try {
      const input = {
        lines: [...document.querySelectorAll("#poBody [data-recv-line]")].map(
          (i) => ({ lineId: i.dataset.recvLine, qty: i.value }),
        ),
        note: $("poRecvNote").value,
      };
      const po0 = await POSDB.get("purchaseOrders", openPoId);
      const v0 = P.validateReceipt(
        po0,
        await POSDB.all("receipts"),
        await POSDB.all("poEvents"),
        input,
      );
      if (!v0.ok) return toast(v0.error);
      if (
        v0.value.overReceipt &&
        !confirm(
          "MORE THAN ORDERED\n\n" +
            v0.value.over
              .map((o) => o.name + ": " + o.by + " more than outstanding")
              .join("\n") +
            "\n\nSave this delivery anyway? It is flagged as an over-receipt.",
        )
      )
        return;
      const confirmedOver = v0.value.overReceipt;
      let added = 0,
        missing = [];
      // ONE transaction: the delivery record and every stock increase are saved together or not at all.
      await POSDB.transact(
        ["purchaseOrders", "receipts", "poEvents", "products"],
        async (tx) => {
          const po = await tx.get("purchaseOrders", openPoId);
          const v = P.validateReceipt(
            po,
            await tx.all("receipts"),
            await tx.all("poEvents"),
            input,
          );
          if (!v.ok) throw new Error(v.error);
          if (v.value.overReceipt && !confirmedOver)
            throw new Error(
              "This order changed while you were entering the delivery. Check the quantities and try again.",
            );
          const rec = P.buildReceipt(po, v.value, newId());
          const out = P.applyReceiptToProducts(
            await tx.all("products"),
            po,
            rec,
          );
          missing = out.missing;
          await tx.put("receipts", rec);
          for (const p of out.updates) await tx.put("products", p);
          added = rec.lines.reduce((n, l) => n + l.qty, 0);
        },
      );
      showReceive = false;
      if (typeof refresh === "function") await refresh();
      await render();
      toast(
        "Delivery saved: stock +" +
          added +
          " units." +
          (missing.length
            ? " Not in the catalogue any more: " +
              missing.join(", ") +
              " (stock not changed)."
            : "") +
          " Not confirmed until you sync.",
      );
    } catch (e) {
      toast(e.message || "Could not save the delivery. Nothing was changed.");
    } finally {
      saving = false;
    }
  }

  async function orderEvent(type) {
    if (!openPoId) return;
    const po = await POSDB.get("purchaseOrders", openPoId);
    const st = P.poState(
      po,
      await POSDB.all("receipts"),
      await POSDB.all("poEvents"),
    );
    const allowed =
      type === "closed" ? P.canClose(po, st) : P.canCancel(po, st);
    if (!allowed) return toast("That is not possible for this order any more.");
    const msg =
      type === "closed"
        ? "Close this order? Goods still outstanding will not be expected. This cannot be undone."
        : "Cancel this order? Nothing has been received. This cannot be undone.";
    if (!confirm(msg)) return;
    await POSDB.put("poEvents", {
      id: newId(),
      poId: po.id,
      type,
      createdAt: Date.now(),
      syncStatus: "pending",
    });
    showReceive = false;
    await render();
    toast(
      "Order " +
        (type === "closed" ? "closed" : "cancelled") +
        ". Not confirmed until you sync.",
    );
  }

  async function retryRejected() {
    if (
      !confirm(
        "Mark rejected purchasing records as pending and try again? Fix the cause first (for example turn the ledger on in your Apps Script).",
      )
    )
      return;
    for (const store of ["purchaseOrders", "receipts", "poEvents"])
      for (const r of await POSDB.all(store))
        if (r.syncStatus === "rejected") {
          const { syncError, ...rest } = r;
          await POSDB.put(store, { ...rest, syncStatus: "pending" });
        }
    await render();
    toast("Marked pending. Press Sync now.");
  }

  /* ----- wiring ----- */
  async function init() {
    $("supplierForm").addEventListener("submit", (e) => {
      e.preventDefault();
      addSupplier(e.currentTarget);
    });
    $("poProduct").addEventListener("change", async () =>
      productChanged(await POSDB.all("products")),
    );
    $("poAddLine").addEventListener("click", addLine);
    $("poSaveDraft").addEventListener("click", () => saveOrder(false));
    $("poSaveOrder").addEventListener("click", () => saveOrder(true));
    $("poClear").addEventListener("click", () => {
      draftLines = [];
      editingId = null;
      $("poNotes").value = "";
      renderDraft();
    });
    $("poHide").addEventListener("click", hidePo);
    $("poPrint").addEventListener("click", () => window.print());
    $("poCopy").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(lastText);
        toast("Purchase order copied.");
      } catch {
        prompt("Copy this purchase order:", lastText);
      }
    });
    document.addEventListener("click", async (e) => {
      const t = e.target;
      const row = t.closest(".sale-row[data-po-id]");
      if (row) {
        showReceive = false;
        return showPo(row.dataset.poId);
      }
      const rm = t.closest("[data-remove-supplier]");
      if (rm) {
        if (
          confirm(
            "Remove this supplier from this device? Existing orders keep the supplier's name.",
          )
        ) {
          await P.removeSupplier(POSDB, rm.dataset.removeSupplier);
          render();
        }
        return;
      }
      const rl = t.closest("[data-remove-line]");
      if (rl) {
        draftLines.splice(Number(rl.dataset.removeLine), 1);
        return renderDraft();
      }
      if (t.closest("[data-po-receive]")) {
        showReceive = true;
        return showPo(openPoId, false);
      }
      if (t.closest("[data-po-save-receipt]")) return saveDelivery();
      if (t.closest("[data-po-close]")) return orderEvent("closed");
      if (t.closest("[data-po-cancel]")) return orderEvent("cancelled");
      if (t.closest("[data-po-order]")) return markDraftOrdered(openPoId);
      if (t.closest("[data-po-delete]")) {
        if (confirm("Delete this draft?")) {
          await POSDB.remove("purchaseOrders", openPoId);
          hidePo();
          await render();
        }
        return;
      }
      if (t.closest("[data-po-edit]")) {
        const po = await POSDB.get("purchaseOrders", openPoId);
        if (!po || po.status !== "draft") return;
        draftLines = po.lines.map((l) => ({ ...l }));
        editingId = po.id;
        $("poSupplier").value = po.supplierId;
        $("poNotes").value = po.notes || "";
        hidePo();
        renderDraft();
        $("poFormPanel").scrollIntoView({ behavior: "smooth" });
        return;
      }
      if (t.closest("[data-retry-rejected-po]")) return retryRejected();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("poPanel").classList.contains("hidden"))
        hidePo();
    });
    await render();
  }
  return { init, render };
})();
window.PurchasingUI = PurchasingUI;
