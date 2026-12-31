/* Install, update and backlog messages. Logic lives in pwa.js (PwaCore).
 * An update never reloads the page by itself: the cashier chooses when, so a sale in progress is not lost. */
const PwaUI = (() => {
  const P = PwaCore,
    $ = (id) => document.getElementById(id);
  const LINK = "https://mwakete-pos.web.app";
  let deferred = null;
  const hadController = !!(
    navigator.serviceWorker && navigator.serviceWorker.controller
  );

  // Listen from the moment this script loads, not at the end of start-up, so an early update is not missed.
  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (P.updateReady(hadController, !!navigator.serviceWorker.controller))
        $("updateBar").classList.remove("hidden");
    });
  }

  const env = () => ({
    standalone:
      window.matchMedia && matchMedia("(display-mode: standalone)").matches,
    navStandalone: navigator.standalone === true,
    ua: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints || 0,
    canPrompt: !!deferred,
  });
  function renderInstall() {
    const a = P.installPanel(env(), flag.get());
    $("installText").textContent = a.text;
    $("installBtn").classList.toggle("hidden", !a.button);
    $("installVersion").textContent =
      (typeof Diagnostics !== "undefined" && Diagnostics.APP_VERSION) || "";
  }

  /* Phones and tablets: the "App Install" tab on the right edge, as on mwakete.com. It stays until the app is
   * installed, or for this visit until the person hides it. Nothing pops up over a sale. */
  const small = () => matchMedia("(max-width: 1024px)").matches;
  const FLAG = "posInstalled";
  const flag = {
    get: () => {
      try {
        return localStorage.getItem(FLAG) === "1";
      } catch {
        return false;
      }
    },
    set: (on) => {
      try {
        if (on) localStorage.setItem(FLAG, "1");
        else localStorage.removeItem(FLAG);
      } catch {}
    },
  };
  let tabHidden = false;
  function renderTab() {
    const t = tabHidden ? null : P.installTab(env(), flag.get());
    $("installTab").classList.toggle("hidden", !t);
    if (!t) $("installHint").classList.add("hidden");
    return t;
  }
  async function onTab() {
    if (deferred) {
      const d = deferred;
      deferred = null; // a prompt can be used once
      d.prompt();
      const choice = await d.userChoice.catch(() => null);
      if (choice && choice.outcome === "accepted") tabHidden = true;
      renderInstall();
      renderTab();
      return;
    }
    const t = renderTab();
    // After "Cancel" in the browser's prompt, or where there is none: the steps.
    $("installHint").textContent = (t && t.hint) || P.installAdvice(env()).text;
    $("installHint").classList.toggle("hidden");
  }

  /* Computers: the mid-screen "Install Mwakete POS?" pop-up. Shown on every visit until the app is installed;
   * "Not now" only closes it for this visit. Never shown inside the installed app. */
  let popupShown = false;
  function hidePopup() {
    $("installPopup").classList.add("hidden");
  }
  /* The Install button in Business setup: the browser's own window, or the steps where it offers none. */
  async function onInstall() {
    if (!deferred) return showSteps();
    const d = deferred;
    deferred = null; // a prompt can be used once
    d.prompt();
    await d.userChoice.catch(() => {});
    renderInstall();
  }
  function showSteps() {
    popupShown = true;
    $("installPopupTitle").textContent = "Install Mwakete POS";
    $("installPopupText").textContent =
      "Already installed? Then open it from your desktop or Start menu. If not:";
    $("installPopupSteps").replaceChildren(
      ...P.installSteps(env()).map((s) => {
        const li = document.createElement("li");
        li.textContent = s;
        return li;
      }),
    );
    $("installPopupSteps").classList.remove("hidden");
    $("installPopupGo").classList.add("hidden");
    $("installPopupLater").textContent = "Got it";
    $("installPopup").classList.remove("hidden");
    $("installPopupLater").focus();
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(LINK);
      toast("Link copied. Paste it in an email or a message.");
    } catch {
      toast("Could not copy. The link is " + LINK);
    }
  }
  function showPopup() {
    if (small()) return void renderTab();
    const m = P.installPopup(env());
    if (!m) return;
    popupShown = true;
    $("installPopupSteps").classList.add("hidden");
    $("installPopupTitle").textContent = m.title;
    $("installPopupText").textContent = m.text;
    $("installPopupGo").textContent = m.goLabel || "";
    $("installPopupGo").classList.toggle("hidden", !m.goLabel);
    $("installPopupLater").textContent = m.laterLabel;
    $("installPopup").classList.remove("hidden");
    ($("installPopupGo").classList.contains("hidden")
      ? $("installPopupLater")
      : $("installPopupGo")
    ).focus();
  }

  /* "3 waiting to sync" under the sync status. Counts every record kind that syncs. */
  async function renderBacklog() {
    const names = [
      "sales",
      "payments",
      "refunds",
      "registers",
      "stockMoves",
      "suppliers",
      "purchaseOrders",
      "quotes",
    ];
    const stores = {};
    for (const n of names) {
      try {
        stores[n] = await POSDB.all(n);
      } catch {
        stores[n] = [];
      }
    }
    const signedIn =
      typeof FirebaseBackend !== "undefined" && FirebaseBackend.isSignedIn();
    const b = P.backlog(stores);
    $("pendingCount").textContent = P.backlogText(
      b,
      navigator.onLine,
      signedIn,
    );
    return b;
  }

  /* ---------- sync history (last 20 finished runs, kept on this device) ---------- */
  let syncLog = [];
  const MAX_LOG = 20;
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
  function renderSyncLog() {
    const box = $("syncHistory");
    if (!box) return;
    box.innerHTML = syncLog.length
      ? syncLog
          .slice()
          .reverse()
          .map(
            (e) =>
              `<div class="resource-row"><div><strong>${esc(e.title)}</strong><small>${esc(new Date(e.at).toLocaleString())} · ${esc(e.detail)}</small></div></div>`,
          )
          .join("")
      : '<p class="empty">No sync has finished on this device yet.</p>';
  }
  async function logSync(title, detail) {
    const last = syncLog[syncLog.length - 1];
    // the same message twice in a row (automatic retries) is shown once
    if (
      last &&
      last.title === title &&
      last.detail === String(detail).slice(0, 200) &&
      Date.now() - last.at < 60000
    )
      return;
    syncLog.push({
      at: Date.now(),
      title: String(title).slice(0, 40),
      detail: String(detail).slice(0, 200),
    });
    if (syncLog.length > MAX_LOG) syncLog = syncLog.slice(-MAX_LOG);
    try {
      await POSDB.put("settings", { key: "syncLog", value: syncLog });
    } catch {}
    renderSyncLog();
  }

  async function init() {
    syncLog = (await POSDB.get("settings", "syncLog"))?.value || [];
    renderSyncLog();
    $("syncHistoryClear")?.addEventListener("click", async () => {
      syncLog = [];
      await POSDB.put("settings", { key: "syncLog", value: [] });
      renderSyncLog();
      toast("Sync history cleared.");
    });
    renderInstall();
    renderBacklog();
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferred = e;
      flag.set(false); // the browser only offers this when the app is not installed
      renderInstall();
      // The browser is ready to install: ask now (or turn the "steps" pop-up into an Install one).
      if (!popupShown || !$("installPopup").classList.contains("hidden"))
        showPopup();
    });
    window.addEventListener("appinstalled", () => {
      deferred = null;
      flag.set(true);
      tabHidden = true;
      renderInstall();
      renderTab();
      hidePopup();
      toast("Installed.");
    });
    $("installTabGo").addEventListener("click", onTab);
    $("installTabHide").addEventListener("click", () => {
      tabHidden = true;
      renderTab();
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#installTab, #installHint"))
        $("installHint").classList.add("hidden");
    });
    $("installPopupLater").addEventListener("click", hidePopup);
    $("installPopup").addEventListener("keydown", (e) => {
      if (e.key === "Escape") hidePopup();
    });
    $("installPopupGo").addEventListener("click", async () => {
      if (!deferred) return;
      hidePopup();
      deferred.prompt();
      await deferred.userChoice.catch(() => {});
      deferred = null;
      renderInstall();
    });
    // iPhone/iPad and Android never get a one-tap prompt from some browsers: show the steps instead,
    // after giving a browser that does offer install a moment to say so.
    setTimeout(() => {
      if (!popupShown && !deferred) showPopup();
    }, 2500);
    $("installBtn").addEventListener("click", onInstall);
    $("installCopy").addEventListener("click", copyLink);
    window.addEventListener("online", renderBacklog);
    window.addEventListener("offline", renderBacklog);

    $("updateReload").addEventListener("click", () => location.reload());
    $("updateLater").addEventListener("click", () =>
      $("updateBar").classList.add("hidden"),
    );

    // Ask the browser not to clear this app's data when space runs low (granted quietly where allowed).
    try {
      if (navigator.storage && navigator.storage.persist)
        navigator.storage.persist();
    } catch {}
  }
  // refresh() runs often; the backlog count is recalculated at most a few times a second.
  let t;
  const render = () =>
    new Promise((res) => {
      clearTimeout(t);
      t = setTimeout(() => res(renderBacklog()), 400);
    });
  return {
    init,
    render: () => (render(), Promise.resolve()),
    now: renderBacklog,
    logSync,
  };
})();
if (typeof window !== "undefined") window.PwaUI = PwaUI;
