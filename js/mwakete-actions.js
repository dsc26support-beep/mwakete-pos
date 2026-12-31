/* The four mwakete.com buttons under the last product (owner, 31 December 2026), for a till that is connected to the store
 * account. Each opens a popup that says what it does; only Start does it, and what came of it is shown there.
 * A button is there only while that work does not happen by itself: the two boxes under Business setup, Mwakete store.
 * The work itself stays in js/integrations/mwakete-ui.js: Start presses the same button there, and its answer is shown here. */
const MwaketeActions = (() => {
  const LIST = [
    {
      id: "seed",
      title: "Import my Mwakete products",
      text: "Adds products from your online store that are not on this till yet. You see a list first, and nothing is saved until you say yes. Products that are here already are not changed.",
      button: "mwSeed",
      said: "mwSeedStatus",
      hiddenBy: ["add"],
    },
    {
      id: "import",
      title: "Import my online catalogue",
      text: "Reads your whole online store again: it adds every product that is missing here, also ones without a barcode and ones you removed from this till, and takes over the names, prices and photos from mwakete.com.",
      button: "mwImport",
      said: "mwImportStatus",
      hiddenBy: ["add"],
    },
    {
      id: "publish",
      title: "Publish my products to Mwakete",
      text: "Puts the products and photos of this till on your online store, where customers can see and order them. A product needs a price and a category. Products that are online already are not listed twice.",
      button: "mwPublish",
      said: "mwPublishStatus",
      hiddenBy: ["publish"],
    },
    {
      id: "sync",
      title: "Sync now with Mwakete",
      text: "Looks for changes now: stock, names, prices and photos. If they differ, the ones on mwakete.com are kept.",
      button: "mwSync",
      said: "mwSyncStatus",
      hiddenBy: ["add", "publish"],
    },
  ];

  /* Which of them to show. add, publish: the two boxes. A button goes when everything it does happens by itself. */
  const visible = ({ connected, add, publish }) => {
    const on = { add, publish };
    return connected
      ? LIST.filter((a) => !a.hiddenBy.every((k) => on[k])).map((a) => a.id)
      : [];
  };

  if (typeof document === "undefined") return { visible, LIST };

  const $ = (id) => document.getElementById(id);
  let open = null; // the action in the popup
  let started = false;
  let watch = null;

  function show() {
    const ids = visible({
      connected: !!MwaketeUI.ownerToken(),
      add: $("mwAutoAdd").checked,
      publish: $("mwAutoPublish").checked,
    });
    for (const b of $("mwActions").querySelectorAll("[data-mw-action]"))
      b.hidden = !ids.includes(b.dataset.mwAction);
    $("mwActions").classList.toggle("hidden", !ids.length);
  }

  /* The popup shows what the button in Business setup says and does. */
  function mirror() {
    if (!open) return;
    const running = $(open.button).disabled;
    const choose =
      open.id === "seed" &&
      started &&
      !$("mwSeedConfirmRow").classList.contains("hidden");
    $("mwActionSaid").textContent = started ? $(open.said).textContent : "";
    $("mwActionStart").disabled = running;
    $("mwActionStart").textContent = running
      ? "Working…"
      : started
        ? "Start again"
        : "Start";
    $("mwActionStart").classList.toggle("hidden", choose);
    $("mwActionConfirm").classList.toggle("hidden", !choose);
    $("mwActionYes").disabled = $("mwSeedConfirm").disabled;
  }

  function openPopup(id) {
    open = LIST.find((a) => a.id === id);
    // Pressed before and still at it: go on showing that.
    started = $(open.button).disabled;
    $("mwActionTitle").textContent = open.title;
    $("mwActionText").textContent = open.text;
    watch = new MutationObserver(mirror);
    for (const el of [
      $(open.button),
      $(open.said),
      $("mwSeedConfirmRow"),
      $("mwSeedConfirm"),
    ])
      watch.observe(el, {
        attributes: true,
        childList: true,
        characterData: true,
        subtree: true,
      });
    mirror();
    $("mwActionPanel").classList.remove("hidden");
    $("mwActionStart").focus();
  }

  /* Closing stops nothing: what was started goes on, and its answer is in Business setup too. */
  function close() {
    if (watch) watch.disconnect();
    const last = open;
    open = watch = null;
    $("mwActionPanel").classList.add("hidden");
    const back =
      last &&
      $("mwActions").querySelector('[data-mw-action="' + last.id + '"]');
    if (back && !back.hidden) back.focus();
  }

  async function start() {
    const mine = open;
    $("mwActionStart").disabled = true;
    // The automatic check may just be reading the same listings: a press would then do nothing, without a word.
    for (let i = 0; i < 150 && MwaketeUI.busy(); i++) {
      $("mwActionSaid").textContent =
        "One moment, the automatic check is still busy…";
      await new Promise((r) => setTimeout(r, 200));
    }
    if (open !== mine) return; // closed while waiting
    if (!MwaketeUI.ownerToken()) {
      $("mwActionSaid").textContent =
        "This till is no longer connected to your store. Open Business setup, Mwakete store, and tap Connect to Mwakete.";
      return;
    }
    started = true;
    $(open.button).click();
    mirror();
  }

  function init() {
    $("mwActions").addEventListener("click", (e) => {
      const b = e.target.closest("[data-mw-action]");
      if (b) openPopup(b.dataset.mwAction);
    });
    $("mwActionStart").addEventListener("click", start);
    $("mwActionClose").addEventListener("click", close);
    $("mwActionYes").addEventListener("click", () =>
      $("mwSeedConfirm").click(),
    );
    $("mwActionNo").addEventListener("click", () => $("mwSeedCancel").click());
    $("mwActionPanel").addEventListener("click", (e) => {
      if (e.target === $("mwActionPanel")) close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && open) close();
    });
    // Connected, disconnected, or one of the two boxes changed (mwakete-ui.js).
    document.addEventListener("mwakete:changed", show);
    show();
  }

  return { visible, LIST, init, show };
})();
if (typeof window !== "undefined") window.MwaketeActions = MwaketeActions;
if (typeof module !== "undefined") module.exports = MwaketeActions;
