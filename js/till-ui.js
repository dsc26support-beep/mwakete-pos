/* TillUI — the compact till shell: the ☰ menu drawer and the business name in the top bar.
 * The drawer is a .modal, so the shared dialog handling (focus stays inside, returns to the ☰ button on close) comes from
 * a11y.js. Pure helpers live in till.js (TillCore). */
const TillUI = (() => {
  const $ = (id) => document.getElementById(id);
  const isOpen = () => !$("drawer").classList.contains("hidden");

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

  async function init() {
    $("menuButton").addEventListener("click", openMenu);
    $("drawerClose").addEventListener("click", closeMenu);
    $("drawer").addEventListener("click", (e) => {
      // A tap on the dark area, or on a screen in the list, closes the menu (the screen itself is opened by app.js).
      if (e.target === $("drawer") || e.target.closest("[data-view]"))
        closeMenu();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen()) closeMenu();
    });
    try {
      setBusinessName((await POSDB.get("settings", "businessName"))?.value);
    } catch (e) {
      /* the name is only decoration */
    }
  }

  return { init, openMenu, closeMenu, isOpen, setBusinessName };
})();
window.TillUI = TillUI;
