/* Business setup: every part is a drop-down with its name and a short status, so the page stays short.
 * The store section starts open. Other screens open the part they need with SetupUI.open(id). */
const SetupUI = (() => {
  const $ = (id) => document.getElementById(id);
  const val = async (k) => (await POSDB.get("settings", k))?.value;

  async function cloudStatus() {
    if (typeof FirebaseBackend === "undefined" || !FirebaseBackend.isSignedIn())
      return ["Not signed in", "todo"];
    if (!FirebaseBackend.isVerified()) return ["Verify your email", "todo"];
    return ["Signed in", "ok"];
  }
  async function mwaketeStatus() {
    const alone = window.StockLink && (await StockLink.isAlone());
    if (alone)
      return [
        { paused: "Connect again", removed: "Link again", key: "Link again" }[
          alone
        ] || "Stock not shared",
        "todo",
      ];
    const linked = window.BrandSyncUI && (await BrandSyncUI.linked());
    if (linked) return ["This till is linked", "ok"];
    return $("mwStatus").textContent === "Connected"
      ? ["Connected", "ok"]
      : ["Optional, not linked", ""];
  }
  /* id of the section -> [text, "ok" | "todo" | ""] */
  const STATUS = {
    storePanel: async () => {
      const name = await val("businessName");
      return name ? [name, "ok"] : ["Add your business name", "todo"];
    },
    tierPanel: async () => [
      TierCore.TIERS[await TierCore.getTier(POSDB)]?.title || "",
      "",
    ],
    supportPanel: async () => {
      const n = await Diagnostics.recent();
      return n
        ? [n + (n === 1 ? " recent problem" : " recent problems"), "todo"]
        : ["No problems", "ok"];
    },
    cloudPanel: cloudStatus,
    mwaketePanel: mwaketeStatus,
    printerPanel: async () =>
      $("printerSet").classList.contains("hidden")
        ? ["No printer", ""]
        : ["Printer set", "ok"],
    taxPanel: async () => [
      ((await val("taxRate")) ?? WholesaleCore.DEFAULT_TAX_RATE) + "%",
      "",
    ],
    securityPanel: async () =>
      $("pinState").textContent.startsWith("A PIN")
        ? ["PIN set", "ok"]
        : ["No PIN set", ""],
    auditPanel: async () => {
      const t = $("auditState").textContent; // written by security-ui.js after it checked the log
      if (/^Warning/.test(t)) return ["Was changed", "todo"];
      const n = parseInt(t, 10);
      return [Number.isNaN(n) ? "" : n + (n === 1 ? " entry" : " entries"), ""];
    },
    backupPanel: async () => {
      const at = await val("lastBackupAt");
      return at
        ? ["Last backup " + new Date(at).toLocaleDateString(), "ok"]
        : ["No backup yet", "todo"];
    },
    syncPanel: async () => [$("pendingCount").textContent, ""],
    installPanel: async () => [
      "Version " + $("installVersion").textContent,
      "",
    ],
    advancedPanel: async () =>
      (await val("googleUrlCleared"))
        ? ["Address removed", "todo"]
        : (await val("apiUrl"))
          ? ["Google backend set", ""]
          : ["Rarely needed", ""],
  };

  async function render() {
    for (const [id, get] of Object.entries(STATUS)) {
      const el = document.querySelector("#" + id + " > summary .setup-status");
      if (!el) continue;
      const [text, kind] = await get();
      if (el.textContent !== text) el.textContent = text;
      el.className = "setup-status" + (kind ? " " + kind : "");
    }
    $("googleCleared").classList.toggle(
      "hidden",
      !(await val("googleUrlCleared")),
    );
  }

  /* Show Business setup with this section open. */
  function open(id) {
    document.querySelector('.tab[data-view="setup"]')?.click();
    const d = $(id);
    if (!d) return;
    if (d.classList.contains("role-hidden"))
      return toast("Only the owner or a manager can change that.");
    d.open = true;
    d.scrollIntoView({ block: "start" });
  }

  /* Mwakete's own address was sometimes pasted into the box for a business's private Google backend.
   * It cannot store this shop's records, so it is taken out, and the switch that depends on it is turned off. */
  async function clearWrongAddress() {
    if (!GoogleBackend.isMarketplace(await val("apiUrl"))) return;
    await POSDB.remove("settings", "apiUrl");
    await POSDB.put("settings", { key: "mwaketeHubPush", value: false });
    await POSDB.put("settings", { key: "googleUrlCleared", value: true });
  }

  async function init() {
    // A wrong value inside a closed section must be seen, or the browser refuses to save without saying why.
    document.addEventListener(
      "invalid",
      (e) => {
        const d = e.target.closest("details.setup-sec");
        if (d) d.open = true;
      },
      true,
    );
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-open-setup]");
      if (b) open(b.dataset.openSetup);
    });
    // The parts write their own status texts; the headings follow them.
    let timer;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => render().catch(() => {}), 50);
    };
    document.addEventListener("pos:problem", soon);
    const watch = new MutationObserver(soon);
    for (const id of [
      "cloudStatus",
      "mwStatus",
      "brandLinkState",
      "stockLinkState",
      "printerState",
      "pinState",
      "auditState",
      "backupLast",
      "pendingCount",
      "installVersion",
      "tierChoices",
      "brandName",
    ])
      if ($(id))
        watch.observe($(id), {
          childList: true,
          characterData: true,
          subtree: true,
        });
    for (const id of ["settingsForm", "taxForm"])
      $(id).addEventListener("submit", () => setTimeout(soon, 200));
    await render();
  }
  return { init, render, open, clearWrongAddress };
})();
window.SetupUI = SetupUI;
