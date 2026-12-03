/* TillUI — the compact till: the ☰ menu drawer, the category rail beside the product grid, and the payment sheet.
 * The drawer and the sheet are .modal elements, so the shared dialog handling (focus stays inside, returns to the control
 * that opened it) comes from a11y.js. Pure helpers live in till.js (TillCore). */
const TillUI = (() => {
  const $ = (id) => document.getElementById(id);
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
  const isOpen = (id) => !$(id).classList.contains("hidden");

  /* ---------- ☰ menu ---------- */
  function openMenu() {
    $("drawer").classList.remove("hidden");
    $("menuButton").setAttribute("aria-expanded", "true");
  }
  function closeMenu() {
    $("drawer").classList.add("hidden");
    $("menuButton").setAttribute("aria-expanded", "false");
  }
  function setBusinessName(name) {
    $("topBusiness").textContent = String(name == null ? "" : name).trim();
  }

  /* ---------- categories ---------- */
  let current = TillCore.ALL;
  const category = () => current;
  // Redraws the rail from the products. A category that no longer exists falls back to "All products".
  function renderCategories(products) {
    const cats = TillCore.categories(products);
    if (!cats.some((c) => c.key === current)) current = TillCore.ALL;
    const grid = document.querySelector(".till-grid");
    if (grid) grid.classList.toggle("no-cats", cats.length <= 1);
    $("catList").innerHTML = cats
      .map(
        (c) =>
          `<button type="button" class="cat-btn${c.key === current ? " active" : ""}" data-cat="${esc(c.key)}" aria-pressed="${c.key === current}"><span>${esc(c.label)}</span><small>${c.count}</small></button>`,
      )
      .join("");
  }
  function setCategory(key) {
    current = key || TillCore.ALL;
    if (typeof renderProducts === "function") renderProducts();
  }

  /* ---------- phone: the cart is a bottom sheet opened from a bar (on bigger screens the bar is not shown) ---------- */
  const cartOpen = () => $("cartPanel").classList.contains("open");
  function openCart() {
    $("cartPanel").classList.add("open");
    $("cartBackdrop").classList.remove("hidden");
  }
  function closeCart() {
    $("cartPanel").classList.remove("open");
    $("cartBackdrop").classList.add("hidden");
  }
  // Called whenever the cart is redrawn: the bar shows the count and total; an empty cart closes the sheet.
  function renderCartBar(count, total) {
    $("cartBarCount").textContent = count + (count === 1 ? " item" : " items");
    $("cartBarTotal").textContent = total;
    if (!count) closeCart();
  }

  /* ---------- payment sheet ---------- */
  function openPay() {
    if ($("payOpen").disabled) return;
    $("paySheet").classList.remove("hidden");
  }
  function closePay() {
    $("paySheet").classList.add("hidden");
  }

  async function init() {
    $("menuButton").addEventListener("click", openMenu);
    $("drawerClose").addEventListener("click", closeMenu);
    $("drawer").addEventListener("click", (e) => {
      // A tap on the dark area, or on a screen in the list, closes the menu (the screen itself is opened by app.js).
      if (e.target === $("drawer") || e.target.closest("[data-view]"))
        closeMenu();
    });
    $("catList").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cat]");
      if (b) setCategory(b.dataset.cat);
    });
    $("cartBarOpen").addEventListener("click", openCart);
    $("cartClose").addEventListener("click", closeCart);
    $("cartBackdrop").addEventListener("click", closeCart);
    $("payOpen").addEventListener("click", openPay);
    $("payClose").addEventListener("click", closePay);
    $("paySheet").addEventListener("click", (e) => {
      if (e.target === $("paySheet")) closePay();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (isOpen("paySheet")) closePay();
      else if (isOpen("drawer")) closeMenu();
      else if (cartOpen()) closeCart();
    });
    try {
      setBusinessName((await POSDB.get("settings", "businessName"))?.value);
    } catch (e) {
      /* the name is only decoration */
    }
  }

  return {
    init,
    openMenu,
    closeMenu,
    isOpen: () => isOpen("drawer"),
    setBusinessName,
    renderCategories,
    category,
    setCategory,
    openPay,
    closePay,
    openCart,
    closeCart,
    renderCartBar,
  };
})();
window.TillUI = TillUI;
