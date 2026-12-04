/* Phone home screen (screens up to 699px wide): a grid of big buttons instead of the product grid.
 * It adds no new features: each button clicks something that already exists (a menu screen, Held sales, the camera
 * scanner, set-up). A button shows only when the thing it opens is available (edition, role, browser camera).
 * On wider screens the home screen is never shown and the till is exactly as before (css/till.css). */
const PhoneHomeUI = (() => {
  const $ = (id) => document.getElementById(id);
  const sale = () => $("view-sale");
  let returnHome = false; // the camera was started from the home screen, so Done goes back there

  const tab = (v) =>
    document.querySelector('#drawer .tab[data-view="' + v + '"]');
  const tabOn = (v) => {
    const t = tab(v);
    return (
      !!t &&
      !t.classList.contains("hidden") &&
      !t.classList.contains("role-hidden")
    );
  };
  const view = (v) => () => tab(v).click();

  const TILES = [
    {
      id: "scan",
      label: "Scan",
      icon: "\u{1F4F7}",
      wide: true,
      on: () =>
        !!$("scanCamera") && !$("scanCamera").classList.contains("hidden"),
      go: () => {
        returnHome = true;
        setMode("till");
        $("scanCamera").click();
      },
    },
    {
      id: "sale",
      label: "Quick sale",
      icon: "\u{1F6D2}",
      on: () => true,
      go: () => setMode("till"),
    },
    {
      id: "held",
      label: "Held sales",
      icon: "⏸",
      on: () => !!$("resumeSale"),
      go: () => $("resumeSale").click(),
    },
    {
      id: "products",
      label: "Products",
      icon: "\u{1F4E6}",
      on: () => tabOn("products"),
      go: view("products"),
    },
    {
      id: "sales",
      label: "Sales history",
      icon: "\u{1F9FE}",
      on: () => tabOn("sales"),
      go: view("sales"),
    },
    {
      id: "customers",
      label: "Customers",
      icon: "\u{1F465}",
      on: () => tabOn("customers"),
      go: view("customers"),
    },
    {
      id: "reports",
      label: "Reports",
      icon: "\u{1F4CA}",
      on: () => tabOn("reports"),
      go: view("reports"),
    },
    {
      id: "stock",
      label: "Stock",
      icon: "\u{1F4CB}",
      on: () => tabOn("stock"),
      go: view("stock"),
    },
    {
      id: "setup-shop",
      label: "Set up shop",
      icon: "✨",
      on: () =>
        !!$("setupCard") && !$("setupCard").classList.contains("hidden"),
      go: () => $("setupStart").click(),
    },
    {
      id: "setup",
      label: "Settings",
      icon: "⚙",
      on: () => tabOn("setup"),
      go: view("setup"),
    },
    {
      id: "help",
      label: "Help",
      icon: "❓",
      on: () => tabOn("help"),
      go: view("help"),
    },
  ];

  function setMode(m) {
    sale().dataset.phone = m;
  }

  function render() {
    const box = $("phoneTiles");
    const want = TILES.filter((t) => t.on());
    const key = want.map((t) => t.id).join(",");
    if (box.dataset.key === key) return; // nothing changed: leave the buttons (and focus) alone
    box.dataset.key = key;
    box.textContent = "";
    for (const t of want) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tile" + (t.wide ? " tile-wide" : "");
      b.dataset.go = t.id;
      const i = document.createElement("span");
      i.className = "tile-icon";
      i.setAttribute("aria-hidden", "true");
      i.textContent = t.icon;
      const l = document.createElement("span");
      l.className = "tile-label";
      l.textContent = t.label;
      b.append(i, l);
      box.append(b);
    }
  }

  // The "Next" button of the scan screen mirrors the cart total and the Pay button.
  function syncScanBar() {
    $("scanBarTotal").textContent = $("total").textContent;
    $("scanNext").disabled = $("payOpen").disabled;
  }

  async function init() {
    render();
    $("phoneTiles").addEventListener("click", (e) => {
      const b = e.target.closest("[data-go]");
      const t = b && TILES.find((x) => x.id === b.dataset.go);
      if (t) t.go();
    });
    $("phoneBack").addEventListener("click", () => setMode("home"));
    // The menu's Quick sale opens the till itself; any other screen leaves the home/till choice as it is.
    document.addEventListener("click", (e) => {
      if (e.target.closest('#drawer .tab[data-view="sale"]')) setMode("till");
    });
    document.addEventListener("scan:closed", () => {
      if (returnHome) setMode("home");
      returnHome = false;
    });
    $("scanNext").addEventListener("click", () => {
      if (!$("payOpen").disabled) $("payOpen").click();
    });
    // Buttons follow the edition, the role and the camera: re-check when any of those switches change.
    const again = () => render();
    const mo = new MutationObserver(again);
    mo.observe($("drawer"), {
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
    mo.observe($("setupCard"), {
      attributes: true,
      attributeFilter: ["class"],
    });
    if ($("scanCamera"))
      mo.observe($("scanCamera"), {
        attributes: true,
        attributeFilter: ["class"],
      });
    const sync = new MutationObserver(syncScanBar);
    sync.observe($("total"), {
      childList: true,
      characterData: true,
      subtree: true,
    });
    sync.observe($("payOpen"), {
      attributes: true,
      attributeFilter: ["disabled"],
    });
    syncScanBar();
  }
  return { init, render, setMode };
})();
if (typeof window !== "undefined") window.PhoneHomeUI = PhoneHomeUI;
