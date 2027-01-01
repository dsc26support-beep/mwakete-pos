let products = [],
  cart = [];
const $ = (id) => document.getElementById(id);
const money = (n) => Number(n || 0).toFixed(2);
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2400);
}
function uid() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : "pos-" + Date.now() + "-" + Math.random().toString(16).slice(2);
}
/* One screen that fails (a damaged record) must not take the others with it: selling, the PIN lock, backup and "Erase this
 * till" come after it. The till says which part it is, and Diagnostics keeps the reason. Nothing is removed. */
const broken = new Set();
function showBroken() {
  const names = [...new Set([...broken].map((k) => k.split("|")[0]))];
  $("brokenText").textContent =
    "Not working now: " +
    names.join(", ") +
    ". The rest of the till works, and nothing was deleted. Please send the Diagnostics to support.";
  $("brokenParts").classList.toggle("hidden", !names.length);
}
async function part(name, draw, step = "") {
  const key = name + "|" + step;
  try {
    await draw();
    if (!step && broken.delete(key)) showBroken(); // a start that failed is not done again: that stays
  } catch (e) {
    if (broken.has(key)) return; // said and noted already
    broken.add(key);
    showBroken();
    Diagnostics.log({
      message: "Could not open: " + (e && e.message ? e.message : e),
      where: name + (step ? ", " + step : ""),
    });
  }
}
/* Products only: used after a background sync, so a half-typed settings form is left alone. */
async function refreshProducts() {
  products = await POSDB.all("products");
  await part("Quick sale", renderProducts);
  await part("Products", renderProductTable);
  const open = document.querySelector(".tab.active[data-view]");
  if (open) await drawPage(open.dataset.view);
}
/* Pages that keep their own list of products. They are drawn when opened, and again when products change while they are
 * open, so they never show an old name, price or count. The others are drawn by refresh(). */
async function drawPage(view) {
  if (view === "stock" && window.StockUI) await part("Stock", () => StockUI.render());
  if (view === "quotes" && window.QuotesUI) await part("Quotes", () => QuotesUI.render());
  if (view === "purchasing" && window.PurchasingUI) await part("Purchasing", () => PurchasingUI.render());
  if ((view === "reports" || view === "products") && window.RetailUI)
    await part("Customers and reports", () => RetailUI.render());
  if (view === "reports" && window.AnalyticsUI) await part("Reports", () => AnalyticsUI.render());
}
async function refresh() {
  products = await POSDB.all("products");
  await part("Quick sale", renderProducts);
  await part("Cart", renderCart);
  await part("Products", renderProductTable);
  await part("Sales history", renderSales);
  await part("Business setup", showSettings);
  if (window.RetailUI) await part("Customers and reports", () => RetailUI.render());
  if (window.AnalyticsUI) await part("Reports", () => AnalyticsUI.render());
  if (window.SecurityUI) await part("Screen lock and activity log", () => SecurityUI.render());
  if (window.PwaUI) await part("Sync history", () => PwaUI.render());
  if (window.BrandUI) await part("Store name and logo", () => BrandUI.render());
  if (window.BrandSyncUI) await part("Link to mwakete.com", () => BrandSyncUI.render());
  if (window.StockLink) await part("Shared stock", () => StockLink.render());
  if (window.RegisterUI) await part("Cash Box", () => RegisterUI.render());
  if (window.StockUI) await part("Stock", () => StockUI.render());
  if (window.QuotesUI) await part("Quotes", () => QuotesUI.render());
  if (window.PurchasingUI) await part("Purchasing", () => PurchasingUI.render());
}
async function showSettings() {
  const settings = await POSDB.all("settings");
  const map = Object.fromEntries(settings.map((x) => [x.key, x.value]));
  const box = $("settingsForm").elements;
  FormFill.set(box.businessName, map.businessName || "");
  FormFill.set(box.apiUrl, map.apiUrl || "");
  FormFill.set(box.mwaketeHubPush, !!map.mwaketeHubPush);
  FormFill.set(box.cashRounding, String(map.cashRounding || 0));
  FormFill.set(box.stockGuard, map.stockGuard === "block" ? "block" : "warn");
  stockGuard = map.stockGuard === "block" ? "block" : "warn";
  const accepted = OnboardingCore.enabledMethods(map.payMethods);
  for (const m of OnboardingCore.METHODS)
    if (m !== "cash")
      FormFill.set(box["m_" + m], accepted.includes(m));
  FormFill.set(box.productPhotos, map.productPhotos !== false);
  if (Photos.use(map.productPhotos !== false)) {
    renderProducts();
    renderCart();
  }
}
const MAX_GRID = 150, // product cards drawn at the till
  MAX_ROWS = 200, // rows drawn in the product list
  MAX_SALES = 100; // sales drawn in the history
const MAX_QTY = 9999; // most of one item in a single sale
let stockGuard = "warn"; // "block" refuses a sale that needs more than the stock counted on this device
/* Quantity discounts: the line keeps the price it started at (basePrice); the unit price follows the quantity. */
function repriceLine(line) {
  const p = products.find((x) => x.id === (line.productId || line.id));
  if (!p || !p.qtyBreaks || !p.qtyBreaks.length || line.packId) return;
  if (line.basePrice === undefined) line.basePrice = line.price;
  const r = CatalogueCore.priceForQty(line.basePrice, p.qtyBreaks, line.qty);
  line.price = r.price;
  if (r.pct) line.breakPct = r.pct;
  else delete line.breakPct;
}
// Stock counts live on each device and can be out of date, so this warns and never blocks a sale.
function stockWarn(p, line) {
  if (!p || !line) return;
  const need = line.qty * (line.packUnits || 1);
  const held = Number(p.mwaketeHeld) || 0; // promised to online orders
  if (Number.isFinite(Number(p.stock)) && need > Number(p.stock))
    toast("Only " + p.stock + " of " + p.name + " in stock on this device.");
  else if (held && need > Number(p.stock) - held)
    toast(held + " of " + p.name + " are held for online orders.");
}
function renderProducts() {
  const q = $("productSearch").value.toLowerCase().trim(),
    // Archived products are hidden from the till (they stay in the list and in old sales).
    items = products.filter(
      (p) =>
        !p.archived &&
        (
          p.name +
          " " +
          (p.sku || "") +
          " " +
          (p.barcode || "") +
          " " +
          (p.description || "")
        )
          .toLowerCase()
          .includes(q),
    );
  // A long product list is drawn in part (the search still looks through ALL of them), so a low-cost phone stays quick.
  const shown = items.slice(0, MAX_GRID);
  $("productGrid").innerHTML =
    shown
      .map((p) => ({ p, photo: Photos.html(p) }))
      .map(
        ({ p, photo }) =>
          `<button class="product-card${photo ? " with-photo" : ""}" data-add="${esc(p.id)}">${photo}<strong>${esc(p.name)}</strong><span>${money(p.price)}</span><small>${p.stock > 0 ? esc(p.stock) + " in stock" + (p.mwaketeHeld ? ", " + esc(p.mwaketeHeld) + " held online" : "") : '<span class="badge out">Out of stock</span>'}</small></button>`,
      )
      .join("") +
    (items.length > shown.length
      ? `<p class="hint" style="grid-column:1/-1">Showing ${shown.length} of ${items.length}. Type in the search box to find the rest.</p>`
      : "");
  $("emptyProducts").classList.toggle("hidden", products.length > 0);
  if (window.WholesaleUI) WholesaleUI.afterProducts();
}
function renderCart() {
  cart.forEach(repriceLine);
  $("cartCount").textContent = cart.reduce((n, x) => n + x.qty, 0);
  $("cartItems").innerHTML = cart.length
    ? cart
        .map(
          (x) =>
            `<div class="cart-line">${Photos.html(products.find((p) => p.id === (x.productId || x.id)) || x, "small")}<div class="cart-text"><strong>${esc(x.name)}</strong><small>${money(x.price)} × ${x.qty}${x.breakPct ? " (" + x.breakPct + "% quantity discount)" : ""}</small></div><div class="qty"><button data-dec="${esc(x.id)}" aria-label="Decrease">−</button><b>${money(x.price * x.qty)}</b><button data-inc="${esc(x.id)}" aria-label="Increase">+</button></div></div>`,
        )
        .join("")
    : '<p class="empty">Your cart is empty.</p>';
  const total = cart.reduce((n, x) => n + x.price * x.qty, 0);
  $("subtotal").textContent = money(total);
  $("total").textContent = money(total);
  $("checkout").disabled = !cart.length;
  if (window.RetailUI) RetailUI.afterCart(cart);
  if (window.CheckoutUI) CheckoutUI.afterCart(cart);
  $("checkout").textContent = CheckoutCore.finishLabel(
    $("paymentMethod").value,
  );
  saveDraft();
}
/* Crash recovery: the unfinished sale in the cart is kept on the device, so a dead battery or a closed tab does not lose it.
 * It is cleared by the same code path that empties the cart (a completed sale or "Clear"). */
let draftTimer;
// Nothing is written until the saved draft has been read at start-up: the first (empty) cart render must never
// overwrite the draft before it is restored, however long start-up takes on a slow phone.
let draftReady = false;
function saveDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    if (!draftReady) return;
    const value = cart.map((x) => ({
      id: x.id,
      productId: x.productId || x.id,
      name: x.name,
      sku: x.sku,
      price: x.price,
      qty: x.qty,
      listId: x.listId || "",
      ...(x.packId ? { packId: x.packId, packUnits: x.packUnits } : {}),
      ...(x.taxExempt ? { taxExempt: true } : {}),
      ...(x.basePrice !== undefined ? { basePrice: x.basePrice } : {}),
    }));
    Promise.resolve(POSDB.put("settings", { key: "cartDraft", value })).catch(
      () => {},
    );
  }, 50);
}
async function restoreDraft() {
  const d = (await POSDB.get("settings", "cartDraft"))?.value;
  draftReady = true; // the draft is in memory now, so saving may begin
  if (!Array.isArray(d) || !d.length || cart.length) return;
  const prods = await POSDB.all("products");
  const byId = new Map(prods.map((p) => [p.id, p]));
  const keep = d.filter(
    (l) =>
      l &&
      byId.has(l.productId) &&
      Number.isInteger(l.qty) &&
      l.qty > 0 &&
      Number.isFinite(l.price) &&
      l.price >= 0,
  );
  if (!keep.length) return;
  cart = keep.map((l) => ({ ...byId.get(l.productId), ...l })); // current stock and tax flag, the line's own price and quantity
  renderCart();
  toast("Your unfinished sale was restored.");
}
function renderProductTable() {
  if (window.CatalogueUI) return CatalogueUI.render(products);
  $("productTable").innerHTML = products.length
    ? `<table><thead><tr><th>Product</th><th>SKU / barcode</th><th>Price</th><th>Stock</th><th></th></tr></thead><tbody>${products
        .slice(0, MAX_ROWS)
        .map(
          (p) =>
            `<tr><td>${esc(p.name)}</td><td>${esc(p.sku || "—")}</td><td>${money(p.price)}</td><td>${p.stock}</td><td><button class="text-button" data-delete="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">Remove</button></td></tr>`,
        )
        .join(
          "",
        )}</tbody></table>${products.length > MAX_ROWS ? `<p class="hint">Showing the first ${MAX_ROWS} of ${products.length} products. Use <strong>Export products</strong> below to see them all.</p>` : ""}`
    : '<p class="empty">No products added yet.</p>';
}
async function renderSales() {
  if (window.TxnUI) return TxnUI.render();
  const sales = (await POSDB.all("sales")).sort(
    (a, b) => b.createdAt - a.createdAt,
  );
  const refunds =
    typeof RefundCore !== "undefined" ? await POSDB.all("refunds") : [];
  const refundedText = (s) => {
    const m = refunds.length
      ? RefundCore.refundedSoFar(refunds, s.id).minor
      : 0;
    return m > 0 ? " · refunded " + money(m / 100) : "";
  };
  $("salesList").innerHTML = sales.length
    ? sales
        .slice(0, MAX_SALES)
        .map(
          (s) =>
            `<div class="sale-row" data-sale-id="${esc(s.id)}" tabindex="0" role="button"><div><strong>${esc(s.id.slice(0, 18))}</strong><small>${new Date(s.createdAt).toLocaleString()} · ${s.paymentMethod} · ${s.syncStatus}${refundedText(s)}</small></div><strong>${money(s.total)}</strong></div>`,
        )
        .join("") +
      (sales.length > MAX_SALES
        ? `<p class="hint">Showing the newest ${MAX_SALES} of ${sales.length} sales. Older sales are still saved.</p>`
        : "")
    : '<p class="empty">No sales recorded yet.</p>';
}
function esc(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
document.addEventListener("click", async (e) => {
  const add = e.target.closest("[data-add]");
  if (add) {
    const p = products.find((x) => x.id === add.dataset.add);
    if (p) {
      const line = cart.find((x) => x.id === p.id);
      if (line) {
        if (line.qty >= MAX_QTY)
          toast("Maximum " + MAX_QTY + " of one item per sale.");
        else line.qty++;
      } else
        cart.push(window.WholesaleUI ? WholesaleUI.line(p) : { ...p, qty: 1 });
      stockWarn(
        p,
        cart.find((x) => x.id === p.id),
      );
      renderCart();
    }
    return;
  }
  const inc = e.target.closest("[data-inc]");
  if (inc) {
    const x = cart.find((x) => x.id === inc.dataset.inc);
    if (x && x.qty >= MAX_QTY)
      toast("Maximum " + MAX_QTY + " of one item per sale.");
    else if (x) {
      x.qty++;
      stockWarn(
        products.find((p) => p.id === (x.productId || x.id)),
        x,
      );
    }
    renderCart();
    return;
  }
  const dec = e.target.closest("[data-dec]");
  if (dec) {
    const x = cart.find((x) => x.id === dec.dataset.dec);
    if (x && --x.qty <= 0) cart = cart.filter((y) => y.id !== x.id);
    renderCart();
    return;
  }
  const del = e.target.closest("[data-delete]");
  if (del) {
    const gone = products.find((x) => x.id === del.dataset.delete);
    // The cloud lets only the owner remove a product; for staff it is archived, which every till takes over.
    if (gone && gone.cloudSyncedAt && StaffRights.role() !== "owner") {
      if (
        !confirm(
          "Only the owner can remove " +
            gone.name +
            " for good. Archive it instead? It is then no longer sold.",
        )
      )
        return;
      await POSDB.update("products", gone.id, (cur) => ({
        ...cur,
        archived: true,
        updatedAt: Date.now(),
      }));
      if (window.Audit) Audit.log("product-edit", gone.name + " archived");
      await refresh();
      toast(gone.name + " is archived.");
      await OnlineArchive.putAway([gone]);
      return;
    }
    if (
      !confirm(
        "Remove " +
          (gone ? gone.name : "this product") +
          "? This cannot be undone. Past sales are kept.",
      )
    )
      return;
    await POSDB.remove("products", del.dataset.delete);
    await StockLink.forget(gone);
    if (window.Audit)
      Audit.log("product-remove", gone ? gone.name : del.dataset.delete);
    // A product that reached the cloud leaves a removal marker, so the delete can be sent on the next sync.
    if (gone && gone.cloudSyncedAt) {
      const cur =
        (await POSDB.get("settings", "productTombstones"))?.value || [];
      await POSDB.put("settings", {
        key: "productTombstones",
        value: [
          ...cur.filter((t) => t.id !== gone.id),
          { id: gone.id, at: Date.now() },
        ],
      });
    }
    await refresh();
    toast("Product removed");
    if (gone) await OnlineArchive.putAway([gone]);
    return;
  }
  const tab = e.target.closest("[data-view]");
  if (tab) {
    document
      .querySelectorAll(".tab")
      .forEach((x) => x.classList.toggle("active", x === tab));
    document
      .querySelectorAll(".view")
      .forEach((x) => x.classList.add("hidden"));
    $("view-" + tab.dataset.view).classList.remove("hidden");
    drawPage(tab.dataset.view).catch(() => {});
  }
});
let addingProduct = false; // a second tap while the picture is read must not add the product twice
$("productForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (addingProduct) return;
  addingProduct = true;
  try {
    await addProduct(e.target);
  } finally {
    addingProduct = false;
  }
});
async function addProduct(form) {
  const f = new FormData(form),
    name = String(f.get("name")).trim(),
    price = Number(f.get("price")),
    stock = Number(f.get("stock"));
  if (
    !name ||
    !Number.isFinite(price) ||
    price < 0 ||
    !Number.isInteger(stock) ||
    stock < 0
  )
    return toast("Check product details.");
  if (!(await ProductCode.check(form))) return;
  const ex = window.RetailUI ? RetailUI.productExtras(f) : {};
  if (!ex) return;
  let product = {
    id: uid(),
    name,
    price,
    stock,
    sku: String(f.get("sku") || "").trim(),
    updatedAt: Date.now(),
    ...ex,
  };
  if (window.CatalogueUI)
    product = await CatalogueUI.completeNew(product, form);
  if (!product) return;
  if (await MwaketeUI.wantsNew()) product.mwaketeNew = true; // goes online by itself (MwaketeUI.publishNew)
  await POSDB.put("products", product);
  if (product.mwaketeNew) MwaketeUI.soon();
  form.reset();
  await refresh();
  if (window.CatalogueUI) CatalogueUI.afterAdd(form);
  toast("Product saved on this device.");
}
async function doCheckout() {
  if (!cart.length) return;
  if (typeof CloudUI !== "undefined" && !CloudUI.canSell())
    return toast("Your staff role cannot make sales.");
  if (stockGuard === "block") {
    for (const line of cart) {
      const p = products.find((x) => x.id === (line.productId || line.id));
      const need = line.qty * (line.packUnits || 1);
      if (p && need > (Number(p.stock) || 0))
        return toast(
          "Only " +
            (Number(p.stock) || 0) +
            " of " +
            p.name +
            " in stock on this device. Change the quantity or count the stock.",
        );
    }
  }
  const method = $("paymentMethod").value;
  if (
    !window.CheckoutUI &&
    method !== "cash" &&
    method !== "account" &&
    !confirm("Has the money arrived?")
  )
    return;
  const total = cart.reduce((n, x) => n + x.price * x.qty, 0),
    sale = {
      id: uid(),
      createdAt: Date.now(),
      currency: OnboardingCore.CURRENCY,
      items: cart.map((x) => ({
        productId: x.productId || x.id,
        name: x.name,
        sku: x.sku,
        unitPrice: x.price,
        quantity: x.qty,
        ...(x.packId ? { packId: x.packId, packUnits: x.packUnits } : {}),
      })),
      total,
      paymentMethod: method,
      paymentVerified: method === "cash",
      syncStatus: "pending",
    };
  if (window.RetailUI && !(await RetailUI.decorateSale(sale, cart))) return;
  if (window.CheckoutUI && !CheckoutUI.apply(sale)) return;
  if (window.TxnCore) {
    sale.receiptNo = await TxnCore.nextReceiptNumber(POSDB);
    const dev = (await POSDB.get("settings", "deviceCode"))?.value;
    if (dev) sale.deviceId = dev; // which till made the sale (device codes are random, not personal)
  }
  await POSDB.put("sales", sale);
  for (const line of cart) {
    const p = products.find((x) => x.id === (line.productId || line.id));
    if (p) {
      const units = line.qty * (line.packUnits || 1);
      // The saved record is the truth: an online sale may have changed it since this screen was drawn.
      await POSDB.update("products", p.id, (cur) => ({
        ...cur,
        stock: Math.max(0, (Number(cur.stock) || 0) - units),
      }));
    }
  }
  cart = [];
  await refresh();
  toast("Sale saved. Receipt: " + (sale.receiptNo || sale.id));
  if (window.CheckoutUI) CheckoutUI.afterSale(sale);
  if (window.RetailUI) RetailUI.afterSale(sale);
  if (window.QuotesUI) await QuotesUI.afterSale(sale);
}
let checkingOut = false; // a second tap while a sale is being saved must not make a second sale
$("checkout").addEventListener("click", async () => {
  if (checkingOut) return;
  checkingOut = true;
  $("checkout").disabled = true;
  try {
    await doCheckout();
  } finally {
    checkingOut = false;
    renderCart();
  }
});
$("clearCart").addEventListener("click", () => {
  cart = [];
  renderCart();
});
$("productSearch").addEventListener("input", renderProducts);
$("paymentMethod").addEventListener("change", renderCart);
$("settingsForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.currentTarget);
  const oldName = String(
    (await POSDB.get("settings", "businessName"))?.value || "",
  );
  await POSDB.put("settings", {
    key: "businessName",
    value: String(f.get("businessName")).trim(),
  });
  if (window.BrandSyncUI && oldName !== String(f.get("businessName")).trim())
    await BrandSyncUI.touch("name");
  if (window.BrandUI) await part("Store name and logo", () => BrandUI.render());
  await POSDB.put("settings", {
    key: "currency",
    value: OnboardingCore.CURRENCY,
  });
  const guard = f.get("stockGuard") === "block" ? "block" : "warn";
  await POSDB.put("settings", { key: "stockGuard", value: guard });
  stockGuard = guard;
  const step = Number(f.get("cashRounding")) || 0;
  await POSDB.put("settings", {
    key: "cashRounding",
    value: [0, 0.05, 0.1].includes(step) ? step : 0,
  });
  await POSDB.put("settings", {
    key: "payMethods",
    value: OnboardingCore.METHODS.filter(
      (m) => m === "cash" || f.get("m_" + m),
    ),
  });
  if (window.CheckoutUI) {
    await CheckoutUI.loadRounding();
    await CheckoutUI.applyMethods();
  }
  const photos = !!f.get("productPhotos");
  await POSDB.put("settings", { key: "productPhotos", value: photos });
  if (Photos.use(photos)) {
    renderProducts();
    renderCart();
  }
  // Only sales made after the switch is turned on are sent: older ones are already out of the online count.
  if (
    f.get("mwaketeHubPush") &&
    !(await POSDB.get("settings", "mwaketeHubPush"))?.value
  )
    await POSDB.put("settings", {
      key: "mwaketeHubPushSince",
      value: Date.now(),
    });
  await POSDB.put("settings", {
    key: "mwaketeHubPush",
    value: !!f.get("mwaketeHubPush"),
  });
  const url = String(f.get("apiUrl") || "").trim();
  if (url)
    try {
      await GoogleBackend.configure(url);
    } catch (err) {
      toast(err.message);
      return;
    }
  else await POSDB.remove("settings", "apiUrl");
  await POSDB.remove("settings", "googleUrlCleared"); // read and dealt with
  FormFill.saved($("settingsForm"));
  if (window.SetupUI) await part("Business setup", () => SetupUI.render());
  toast("Settings saved.");
});
$("syncNow").addEventListener("click", async () => {
  if (CloudUI.needsVerify()) return CloudUI.sendVerify();
  try {
    await POSSynchroniser.run();
  } catch (e) {
    toast("Sync not completed: " + e.message);
  }
});
function connection() {
  const online = navigator.onLine;
  $("onlineDot").classList.toggle("online", online);
  $("connectionText").textContent = online
    ? "Internet available"
    : "Offline mode";
  if (!online)
    setSyncUI("Working offline", "Sales remain saved on this device.");
}
window.addEventListener("online", () => {
  connection();
  POSSynchroniser.run().catch(() => {});
});
window.addEventListener("offline", connection);
(async () => {
  await POSDB.open();
  $("year").textContent = new Date().getFullYear();
  // Refresh the Mwakete marketplace category list in the background (cached for
  // offline; bundled snapshot as a fallback). If it brings anything new, repaint
  // the product screens so the category box shows it. Never blocks startup.
  if (window.MarketplaceCategories)
    MarketplaceCategories.refresh()
      .then(() => renderProductTable())
      .catch(() => {});
  // Always AUD, also on a till set up (or restored from a backup) with another code. Past records keep what they say.
  if (
    (await POSDB.get("settings", "currency"))?.value !== OnboardingCore.CURRENCY
  )
    await POSDB.put("settings", {
      key: "currency",
      value: OnboardingCore.CURRENCY,
    });
  await part("Tax", async () => {
    if (await POSDB.get("settings", "taxRate")) return;
    const rate = WholesaleCore.rateInUse(await POSDB.all("sales"));
    if (rate) await POSDB.put("settings", { key: "taxRate", value: rate });
  });
  if (window.SetupUI)
    await part("Business setup", () => SetupUI.clearWrongAddress(), "address");
  // The edition is read first, so the right screens show from the first moment (also after an offline reload).
  await part("Business type", () => TierUI.init(), "start");
  await part("Photos", () => Photos.init(), "start");
  await refresh();
  await part("Customers and reports", () => RetailUI.init(), "start");
  await part("Price lists", () => WholesaleUI.init(), "start");
  await part("Accounts", () => InvoiceUI.init(), "start");
  await part(
    "Checkout",
    () =>
      CheckoutUI.init({
        getCart: () => cart,
        setCart: (c) => {
          cart = c;
        },
        render: renderCart,
      }),
    "start",
  );
  await part("Products", () => CatalogueUI.init(), "start");
  await part("Business setup", () => SetupUI.init(), "start");
  await part("Sales history", () => TxnUI.init(), "start");
  await part("Sending receipts", () => DeliveryUI.init(), "start");
  await part("Reports", () => AnalyticsUI.init(), "start");
  await part("Screen lock and activity log", () => SecurityUI.init(), "start");
  await part("Barcode scanning", () => ScanUI.init(), "start");
  await part("Products", () => ProductCode.init(), "start");
  await part("Labels", () => LabelsUI.init(), "start");
  await part("Sync history", () => PwaUI.init(), "start");
  await part("Set-up", () => OnboardingUI.init(), "start");
  await part("Mwakete store", () => MwaketeUI.init(), "start");
  await part("Mwakete store", () => MwaketeActions.init(), "start");
  await part("Categories to check", () => CategoryAsk.init(), "start");
  await part("Shared stock", () => StockLink.start(), "start");
  await part("Online orders", () => OnlineOrders.start(), "start");
  await part("Receipt printer", () => PrinterUI.init(), "start");
  await part("Refunds", () => RefundsUI.init(), "start");
  await part("Cash Box", () => RegisterUI.init(), "start");
  await part("Stock", () => StockUI.init(), "start");
  await part("Import and export", () => CsvUI.init(), "start");
  await part("Backup", () => BackupUI.init(), "start");
  await part("Erase this till", () => EraseUI.init(), "start");
  await part("Cloud reports", () => CloudReportUI.init(), "start");
  await part("Quotes", () => QuotesUI.init(), "start");
  await part("Purchasing", () => PurchasingUI.init(), "start");
  await part("Help", () => SupportMail.init(), "start");
  await part("Help", () => HelpCentre.init(), "start");
  await part("Links", () => PageLinks.init(), "start");
  await part("Cloud account", () => CloudUI.init(), "start");
  await part("Cart", restoreDraft, "start");
  connection();
  if ("serviceWorker" in navigator)
    navigator.serviceWorker
      .register("./service-worker.js")
      .catch(console.error);
})();
