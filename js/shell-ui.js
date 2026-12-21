// Shell UI: desktop/tablet sidebar toggle (hamburger) and the phone bottom nav,
// floating cart bar and slide-up sheets. Everything here is decoupled from the
// app logic — it drives the existing .tab[data-view] buttons rather than
// duplicating data-view, so view switching and all other scripts keep working.
(function () {
  "use strict";
  var body = document.body;

  function clickView(v) {
    var t = document.querySelector('.tab[data-view="' + v + '"]');
    if (t) t.click();
  }

  // ---- Hamburger: collapse / expand the rail (desktop/tablet) ----
  var toggle = document.getElementById("navToggle");
  try {
    if (localStorage.getItem("navCollapsed") === "1")
      body.classList.add("nav-collapsed");
  } catch (e) {}
  function syncToggle() {
    if (toggle) {
      toggle.setAttribute(
        "aria-expanded",
        body.classList.contains("nav-collapsed") ? "false" : "true",
      );
    }
  }
  syncToggle();
  if (toggle) {
    toggle.addEventListener("click", function () {
      body.classList.toggle("nav-collapsed");
      try {
        localStorage.setItem(
          "navCollapsed",
          body.classList.contains("nav-collapsed") ? "1" : "0",
        );
      } catch (e) {}
      syncToggle();
    });
  }

  // ---- Bottom nav ----
  var bnItems = Array.prototype.slice.call(
    document.querySelectorAll(".bn-item[data-nav]"),
  );
  var primary = {};
  bnItems.forEach(function (b) {
    primary[b.getAttribute("data-nav")] = b;
    b.addEventListener("click", function () {
      closeMore();
      clickView(b.getAttribute("data-nav"));
    });
  });

  var moreBtn = document.getElementById("bnMore");
  function reflectActive() {
    var active = document.querySelector(".tab.active");
    var v = active ? active.getAttribute("data-view") : null;
    bnItems.forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-nav") === v);
    });
    if (moreBtn) moreBtn.classList.toggle("active", !!v && !primary[v]);
  }
  var tabsNav = document.querySelector(".tabs");
  if (tabsNav) {
    new MutationObserver(reflectActive).observe(tabsNav, {
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
  }
  reflectActive();

  // ---- More sheet (built from the tabs not already in the bottom bar) ----
  var moreList = document.getElementById("moreList");
  var moreBackdrop = document.getElementById("moreBackdrop");
  function buildMore() {
    if (!moreList) return;
    moreList.innerHTML = "";
    document.querySelectorAll(".tab[data-view]").forEach(function (t) {
      var v = t.getAttribute("data-view");
      if (primary[v]) return; // already a bottom-bar destination
      if (t.classList.contains("hidden")) return; // feature not enabled
      var b = document.createElement("button");
      b.type = "button";
      var ic = t.querySelector(".tab-ic");
      if (ic) b.appendChild(ic.cloneNode(true));
      var span = document.createElement("span");
      span.textContent = t.textContent.trim();
      b.appendChild(span);
      b.addEventListener("click", function () {
        closeMore();
        clickView(v);
      });
      moreList.appendChild(b);
    });
  }
  function openMore() {
    buildMore();
    body.classList.add("more-open");
    if (moreBtn) moreBtn.setAttribute("aria-expanded", "true");
  }
  function closeMore() {
    body.classList.remove("more-open");
    if (moreBtn) moreBtn.setAttribute("aria-expanded", "false");
  }
  if (moreBtn) {
    moreBtn.addEventListener("click", function () {
      if (body.classList.contains("more-open")) closeMore();
      else openMore();
    });
  }
  var moreClose = document.getElementById("moreClose");
  if (moreClose) moreClose.addEventListener("click", closeMore);
  if (moreBackdrop) moreBackdrop.addEventListener("click", closeMore);

  // ---- Floating cart bar + slide-up cart sheet ----
  var cartBar = document.getElementById("cartBar");
  var cartBackdrop = document.getElementById("cartBackdrop");
  var cartSheetClose = document.getElementById("cartSheetClose");
  var cartCountEl = document.getElementById("cartCount");
  var totalEl = document.getElementById("total");
  var barCount = document.getElementById("cartBarCount");
  var barTotal = document.getElementById("cartBarTotal");

  function openCart() {
    clickView("sale"); // the cart lives in the sale view
    body.classList.add("cart-open");
  }
  function closeCart() {
    body.classList.remove("cart-open");
  }
  function syncCartBar() {
    var n = cartCountEl ? parseInt(cartCountEl.textContent, 10) || 0 : 0;
    if (barCount) barCount.textContent = n + (n === 1 ? " item" : " items");
    if (barTotal && totalEl) barTotal.textContent = totalEl.textContent;
    if (cartBar) cartBar.classList.toggle("hidden", n <= 0);
    if (n <= 0) closeCart();
  }
  if (cartBar) cartBar.addEventListener("click", openCart);
  if (cartBackdrop) cartBackdrop.addEventListener("click", closeCart);
  if (cartSheetClose) cartSheetClose.addEventListener("click", closeCart);
  if (cartCountEl) {
    new MutationObserver(syncCartBar).observe(cartCountEl, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }
  if (totalEl) {
    new MutationObserver(syncCartBar).observe(totalEl, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }
  syncCartBar();

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      closeMore();
      closeCart();
    }
  });
})();
