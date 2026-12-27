/* Checkout screen: cash received + change due, payment reference, split payment, hold / resume sales.
 * Logic lives in checkout.js (CheckoutCore). Nothing here verifies a digital payment. */
const CheckoutUI = (() => {
  const C = CheckoutCore,
    $ = (id) => document.getElementById(id),
    fmt = (n) => Number(n || 0).toFixed(2);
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
  let held = [];
  let rounding = 0; // cash rounding step from the settings: 0, 0.05 or 0.1
  let hooks = { getCart: () => [], setCart: () => {}, render: () => {} };

  // The visible total already includes any discount, so read it from the screen.
  const cartTotal = () => Number($("total").textContent) || 0;

  const splitActive = () => $("paymentMethod").value === "split";
  const typed = (id) => ($(id).value === "" ? "" : Number($(id).value));
  /* The split typed on screen, worked out against a total. */
  const splitPlan = (total) =>
    C.splitTwo(
      total,
      {
        method: $("splitFirst").value,
        amount: typed("splitAmount"),
        reference: $("splitFirstRef").value,
      },
      { method: $("splitRest").value, reference: $("splitRestRef").value },
      typed("cashTendered"),
    );
  function lines(total) {
    if (splitActive()) return splitPlan(total);
    const method = $("paymentMethod").value;
    return {
      lines: [
        method === "cash"
          ? { method, tendered: typed("cashTendered") }
          : { method, reference: $("payRef").value },
      ],
    };
  }

  /* Shows the fields the chosen method needs, what is left to pay on a split, and the change due. */
  function updateChange() {
    const method = $("paymentMethod").value;
    const split = splitActive();
    const first = $("splitFirst").value;
    const rest = $("splitRest").value;
    const usesCash =
      method === "cash" || (split && (first === "cash" || rest === "cash"));
    const show = (id, on) => $(id).classList.toggle("hidden", !on);
    show("tenderRow", usesCash);
    show("refRow", !split && method !== "cash" && method !== "account");
    show("splitBox", split);
    show("splitFirstRef", first !== "cash");
    show("splitRestRef", rest !== "cash");
    const out = $("changeDue");
    const total = cartTotal();
    out.textContent = "";
    $("splitLeft").textContent = "";
    if (!hooks.getCart().length) return;
    let cash = total; // the part of the sale paid in cash
    if (split) {
      const p = splitPlan(total);
      $("splitLeft").textContent = p.ok
        ? "Left to pay: " + fmt(p.rest)
        : $("splitAmount").value === ""
          ? "Left to pay: " + fmt(total)
          : p.error;
      if (!p.ok) return;
      cash = p.cashDue;
    }
    if (!usesCash) return;
    const t = $("cashTendered").value;
    const due = C.roundCash(cash, rounding);
    if (t === "") {
      out.textContent =
        due !== cash
          ? "Cash due " +
            fmt(due) +
            " (rounded from " +
            fmt(cash) +
            "). No change due."
          : "Exact amount. No change due.";
      return;
    }
    const r = C.changeDue(due, Number(t));
    out.textContent = r.ok
      ? "Change due: " + fmt(r.change)
      : r.short !== undefined
        ? "Short by " + fmt(r.short)
        : r.error;
  }

  /* The two split methods are never the same: picking the other one's method swaps them. */
  let splitWas = {};
  function rememberSplit() {
    splitWas = {
      splitFirst: $("splitFirst").value,
      splitRest: $("splitRest").value,
    };
  }
  function splitMethodChanged(id) {
    const other = id === "splitFirst" ? "splitRest" : "splitFirst";
    if ($(id).value === $(other).value) $(other).value = splitWas[id];
    // A reference belongs to the method it was typed for.
    $("splitFirstRef").value = "";
    $("splitRestRef").value = "";
    rememberSplit();
    updateChange();
  }

  /* Called by app.js after the sale's final total is known. Returns false to cancel the sale. */
  function apply(sale) {
    if (sale.paymentMethod === "account") return true;
    const l = lines(sale.total);
    if (l.error) {
      toast(l.error);
      return false;
    }
    const r = C.build(sale.total, l.lines, { rounding });
    if (!r.ok) {
      toast(r.error);
      return false;
    }
    if (
      r.paymentMethod !== "cash" &&
      !r.payments.every((p) => p.method === "cash") &&
      !confirm(
        "This records a payment method only. It does NOT verify that a digital payment succeeded. Continue?",
      )
    )
      return false;
    sale.paymentMethod = r.paymentMethod;
    sale.paymentVerified = r.paymentVerified;
    sale.payments = r.payments;
    if (r.tendered !== undefined) {
      sale.tendered = r.tendered;
      sale.change = r.change;
    }
    if (r.rounding !== undefined) sale.rounding = r.rounding;
    return true;
  }
  function afterSale(sale) {
    $("cashTendered").value = "";
    $("payRef").value = "";
    $("splitAmount").value = "";
    $("splitFirstRef").value = "";
    $("splitRestRef").value = "";
    if (splitActive()) $("paymentMethod").value = "cash"; // a split is for one sale only
    updateChange();
    if (sale && sale.change > 0) toast("Change due: " + fmt(sale.change));
    // Lets other screens offer "send the receipt" for the sale that was just made.
    if (sale)
      document.dispatchEvent(
        new CustomEvent("pos:sale", { detail: { id: sale.id } }),
      );
  }

  /* ---------- hold / resume ---------- */
  async function loadHeld() {
    const v = (await POSDB.get("settings", "heldSales"))?.value;
    held = Array.isArray(v) ? v : [];
    $("heldCount").textContent = held.length;
  }
  async function saveHeld() {
    await POSDB.put("settings", { key: "heldSales", value: held });
    $("heldCount").textContent = held.length;
  }
  async function hold() {
    const cart = hooks.getCart();
    const cust =
      window.RetailUI && $("saleCustomer") ? $("saleCustomer").value : "";
    const m = C.makeHold(cart, {
      id:
        "h" + Date.now().toString(36) + Math.random().toString(16).slice(2, 6),
      customerId: cust,
    });
    if (!m.ok) return toast(m.error);
    const a = C.addHold(held, m.hold);
    if (!a.ok) return toast(a.error);
    held = a.list;
    await saveHeld();
    if ($("saleCustomer")) $("saleCustomer").value = ""; // the next sale is for someone else
    hooks.setCart([]);
    hooks.render();
    toast("Sale put on hold (" + held.length + " held).");
  }
  function renderHeld() {
    $("heldList").innerHTML = held.length
      ? held
          .map(
            (h) =>
              `<div class="cart-line"><div><strong>${esc(h.label || new Date(h.createdAt).toLocaleTimeString())}</strong><small>${h.items.length} item(s) · ${fmt(h.total)}</small></div><div class="row-actions"><button class="button secondary" type="button" data-resume="${esc(h.id)}">Resume</button><button class="button secondary" type="button" data-discard="${esc(h.id)}">Discard</button></div></div>`,
          )
          .join("")
      : '<p class="empty">No sales are on hold.</p>';
  }
  function openHeld() {
    renderHeld();
    $("heldPanel").classList.remove("hidden");
    const b = $("heldList").querySelector("button") || $("heldClose");
    b.focus();
  }
  async function resume(id) {
    if (hooks.getCart().length) {
      toast("Finish or hold the sale in the cart first.");
      return;
    }
    const h = held.find((x) => x.id === id);
    if (!h) return;
    const prods = await POSDB.all("products");
    const r = C.resumeLines(h, prods);
    held = C.removeHold(held, id);
    await saveHeld();
    // The customer comes back with the sale (Walk-in if they were removed meanwhile).
    const sel = $("saleCustomer");
    if (sel)
      sel.value = [...sel.options].some((o) => o.value === h.customerId)
        ? h.customerId
        : "";
    hooks.setCart(r.lines);
    hooks.render();
    $("heldPanel").classList.add("hidden");
    const notes = [];
    if (r.dropped.length)
      notes.push("Removed (no longer sold): " + r.dropped.join(", "));
    if (r.repriced && r.repriced.length)
      notes.push(
        "New price: " +
          r.repriced
            .map((x) => x.name + " " + x.from + " → " + x.to)
            .join(", "),
      );
    toast(notes.length ? "Sale resumed. " + notes.join(". ") : "Sale resumed.");
  }

  function bind() {
    $("paymentMethod").addEventListener("change", updateChange);
    $("cashTendered").addEventListener("input", updateChange);
    $("splitAmount").addEventListener("input", updateChange);
    for (const id of ["splitFirst", "splitRest"])
      $(id).addEventListener("change", () => splitMethodChanged(id));
    $("holdSale").addEventListener("click", hold);
    $("resumeSale").addEventListener("click", openHeld);
    $("heldClose").addEventListener("click", () =>
      $("heldPanel").classList.add("hidden"),
    );
    $("heldList").addEventListener("click", async (e) => {
      const r = e.target.closest("[data-resume]");
      const d = e.target.closest("[data-discard]");
      if (r) await resume(r.dataset.resume);
      if (d && confirm("Discard this held sale? It cannot be recovered.")) {
        held = C.removeHold(held, d.dataset.discard);
        await saveHeld();
        renderHeld();
      }
    });
  }
  /* Offer only the payment methods this business accepts (set in the set-up card). Older installs offer all of them. */
  async function loadRounding() {
    const v = Number((await POSDB.get("settings", "cashRounding"))?.value) || 0;
    rounding = C.STEPS.includes(v) ? v : 0;
    updateChange();
  }
  async function applyMethods() {
    const on = OnboardingCore.enabledMethods(
      (await POSDB.get("settings", "payMethods"))?.value,
    );
    for (const id of ["paymentMethod", "splitFirst", "splitRest"])
      for (const o of $(id).options) {
        if (o.value === "account") continue;
        // A split needs two accepted methods.
        const allowed =
          o.value === "split" ? on.length > 1 : on.includes(o.value);
        o.disabled = !allowed;
        o.hidden = !allowed;
      }
    for (const id of ["paymentMethod", "splitRest", "splitFirst"]) {
      const s = $(id);
      const taken = id === "splitFirst" ? $("splitRest").value : "";
      if (s.selectedOptions[0]?.disabled || s.value === taken)
        s.value =
          [...s.options].find((o) => !o.disabled && o.value !== taken)?.value ||
          "cash";
    }
    rememberSplit();
    updateChange();
  }
  async function init(h) {
    hooks = { ...hooks, ...h };
    bind();
    await loadRounding();
    await applyMethods();
    await loadHeld();
    updateChange();
  }
  function afterCart(cart) {
    $("holdSale").disabled = !cart.length;
    updateChange();
  }
  return {
    init,
    apply,
    afterSale,
    afterCart,
    updateChange,
    applyMethods,
    loadRounding,
  };
})();
if (typeof window !== "undefined") window.CheckoutUI = CheckoutUI;
