/* BrandSyncUI — links the POS to the owner's mwakete.com store and keeps the store name and logo in step.
 * The till is linked once, with a one-time code from mwakete.com ▸ POS & Integrations ▸ Add a till, which it swaps for
 * a key of its own; or, the older way, with a Connection ID and Secret. The link is kept on this device only and is
 * never put in a backup. The key is only used to sign requests; it is never sent. Whichever side changed last wins. Checked about every 90 seconds while the POS is
 * open and online, after every change here, and when the device comes back online. */
const BrandSyncUI = (() => {
  const C = window.BrandSyncCore;
  const EVERY_MS = 90000;
  const DEBOUNCE_MS = 2000;
  const TIMEOUT_MS = 25000;
  let busy = false;
  let ready = false; // the app has opened the database and called render()
  let started = false;
  let debounce = null;
  let lastError = "";
  const $ = (id) => document.getElementById(id);
  const val = async (k) => (await POSDB.get("settings", k))?.value;

  async function link() {
    const v = await val("brandLink");
    const c = v ? C.validateLink(v) : null;
    return c && c.ok ? c.value : null;
  }
  async function meta() {
    return Object.assign(
      {
        nameAt: 0,
        logoAt: 0,
        logoSentAt: 0,
        lastSyncAt: 0,
        note: "",
        fresh: false,
      },
      (await val("brandMeta")) || {},
    );
  }
  async function saveMeta(patch) {
    const m = Object.assign(await meta(), patch);
    await POSDB.put("settings", { key: "brandMeta", value: m });
    return m;
  }
  async function local() {
    const m = await meta();
    return {
      name: String((await val("businessName")) || "").trim(),
      nameAt: Number(m.nameAt) || 0,
      logo: window.BrandCore.safeLogo(await val("businessLogo")),
      logoAt: Number(m.logoAt) || 0,
    };
  }

  /* Called by the app whenever the name or logo is changed here. Only counts once linked, so that before the first
   * link the store's own name and logo on mwakete.com are the ones used. */
  async function touch(field) {
    if (!ready || !(await link())) return;
    // Later than any stamp we were given by mwakete.com, even if this device's clock runs a little behind it.
    const key = field + "At";
    const m = await meta();
    await saveMeta({ [key]: Math.max(Date.now(), (Number(m[key]) || 0) + 1) });
    clearTimeout(debounce);
    debounce = setTimeout(() => syncNow(), DEBOUNCE_MS);
  }

  async function render() {
    const form = $("brandLinkForm");
    if (!form) return;
    ready = true;
    const lk = await link();
    const m = await meta();
    $("brandLinkForm").classList.toggle("hidden", !!lk);
    $("pairBox").classList.toggle("hidden", !!lk);
    $("brandLinked").classList.toggle("hidden", !lk);
    const st = $("brandLinkState");
    if (!lk) {
      st.textContent =
        "Not linked. Your name and logo stay on this device only.";
    } else if (busy) {
      st.textContent = "Checking mwakete.com…";
    } else if (lastError) {
      st.textContent = lastError;
    } else {
      st.textContent =
        "Linked to mwakete.com. Last checked " +
        C.ago(m.lastSyncAt) +
        "." +
        (m.note ? " " + m.note : "");
    }
  }

  async function adoptLogo(dataUrl) {
    if (!dataUrl) {
      await POSDB.remove("settings", "businessLogo");
      return;
    }
    const small = await window.BrandUI.fitDataUrl(dataUrl);
    await POSDB.put("settings", { key: "businessLogo", value: small });
  }

  /* One round trip. Returns {ok:true} or {ok:false, error, code} or {skipped:true}. */
  async function syncNow() {
    if (busy || !ready) return { skipped: true };
    const lk = await link();
    if (!lk) return { skipped: true };
    if (!navigator.onLine) {
      lastError =
        "Offline. We will check mwakete.com when you are back online.";
      await render();
      return { ok: false, error: lastError, offline: true };
    }
    busy = true;
    await render();
    try {
      const l = await local();
      const built = C.buildPayload(l, await meta());
      const sent = {
        name: l.name,
        nameAt: l.nameAt,
        logoAt: l.logoAt,
        nameOmitted: built.nameOmitted,
      };
      const payloadText = JSON.stringify(built.payload);
      const ts = Date.now();
      const signature = await C.sign(
        crypto.subtle,
        lk.key || lk.secret,
        C.signedText(lk.connectionId, ts, payloadText),
      );
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      let res;
      try {
        const resp = await fetch(lk.url, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "posBrandSync",
            connectionId: lk.connectionId,
            timestamp: ts,
            payload: payloadText,
            signature,
          }),
          redirect: "follow",
          credentials: "omit",
          signal: ctrl.signal,
        });
        res = await resp.json();
      } finally {
        clearTimeout(timer);
      }
      if (!res || res.ok !== true) {
        lastError = C.errorText(res, !!lk.key);
        return { ok: false, error: lastError, code: res && res.code };
      }
      const p = C.plan(res, sent, await local());
      if (p.setName)
        await POSDB.put("settings", { key: "businessName", value: p.setName });
      if (p.setLogo !== undefined) {
        try {
          await adoptLogo(p.setLogo);
        } catch (e) {
          // Keep our own logo and say so; do not record the store's logo as received.
          delete p.meta.logoAt;
          delete p.meta.logoSentAt;
          p.notes.push("The logo on mwakete.com could not be copied here.");
        }
      }
      p.notes.push(...built.notes);
      await saveMeta(
        Object.assign({}, p.meta, {
          lastSyncAt: Date.now(),
          note: p.notes.join(" "),
        }),
      );
      lastError = "";
      if (window.BrandUI) await window.BrandUI.render();
      const input = document.querySelector(
        '#settingsForm [name="businessName"]',
      );
      if (p.setName && input) input.value = p.setName;
      return {
        ok: true,
        changedName: !!p.setName,
        changedLogo: p.setLogo !== undefined,
      };
    } catch (e) {
      lastError = "Could not reach mwakete.com. We will try again.";
      return { ok: false, error: lastError, network: true };
    } finally {
      busy = false;
      await render();
    }
  }

  async function onLink(e) {
    e.preventDefault();
    const form = e.currentTarget; // gone after the first await
    const err = $("brandLinkError");
    err.textContent = "";
    const f = new FormData(form);
    const v = C.validateLink({
      connectionId: f.get("connectionId"),
      secret: f.get("secret"),
      url: f.get("url"),
    });
    if (!v.ok) {
      err.textContent = v.error;
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    const prev = {
      link: await val("brandLink"),
      meta: await val("brandMeta"),
    };
    await POSDB.put("settings", { key: "brandLink", value: v.value });
    await POSDB.put("settings", {
      key: "brandMeta",
      value: {
        nameAt: 0,
        logoAt: 0,
        logoSentAt: 0,
        lastSyncAt: 0,
        note: "",
        fresh: true,
      },
    });
    lastError = "";
    const r = await syncNow();
    button.disabled = false;
    if (!r.ok) {
      // Not linked: put back what was there before and say why.
      if (prev.link)
        await POSDB.put("settings", { key: "brandLink", value: prev.link });
      else await POSDB.remove("settings", "brandLink");
      if (prev.meta)
        await POSDB.put("settings", { key: "brandMeta", value: prev.meta });
      else await POSDB.remove("settings", "brandMeta");
      lastError = "";
      err.textContent = r.error || "Could not link just now.";
      await render();
      return;
    }
    form.reset();
    toast("Linked to mwakete.com.");
    await render();
  }

  /* Swaps a one-time code from mwakete.com for this till's own key, and links it. Throws a readable error. */
  async function pair(rawCode, name, shareStock) {
    const code = C.cleanCode(rawCode);
    if (!code) throw new Error("Type the 8 letters and numbers shown on mwakete.com.");
    let res;
    try {
      const r = await fetch(C.DEFAULT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "pairPosTill", code, name: String(name || "").trim() }),
        credentials: "omit",
      });
      res = await r.json();
    } catch (e) {
      throw new Error("Could not reach mwakete.com. If it does not work again, make a new code.");
    }
    if (!res || res.ok !== true)
      throw new Error(
        /^Unknown action/.test((res && res.error) || "")
          ? "mwakete.com needs its update before tills can be linked with a code."
          : C.errorText(res),
      );
    await POSDB.put("settings", {
      key: "brandLink",
      value: {
        connectionId: res.connectionId,
        key: await C.lockKey(crypto.subtle, res.secret),
        url: C.DEFAULT_URL,
      },
    });
    await POSDB.put("settings", {
      key: "brandMeta",
      value: { nameAt: 0, logoAt: 0, logoSentAt: 0, lastSyncAt: 0, note: "", fresh: true },
    });
    lastError = "";
    await syncNow();
    await render();
    if (shareStock) await StockLink.turnOn();
    else await StockLink.render();
    return res.storeName || "your store";
  }
  async function onPair(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const err = $("pairError");
    err.textContent = "";
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const f = form.elements;
      const store = await pair(f.code.value, f.till.value, f.stock.checked);
      form.reset();
      toast("Linked to " + store + ".");
    } catch (x) {
      err.textContent = x.message;
    } finally {
      button.disabled = false;
    }
  }

  async function unlink() {
    if (
      !window.confirm(
        "Stop keeping your store name, logo and stock in step with mwakete.com? Everything here stays as it is.",
      )
    )
      return;
    await POSDB.remove("settings", "brandLink");
    await POSDB.remove("settings", "brandMeta");
    await POSDB.remove("settings", "stockLink");
    lastError = "";
    await render();
    if (window.StockLink) await StockLink.render();
    toast("Unlinked from mwakete.com.");
  }

  function start() {
    if (started) return;
    started = true;
    setInterval(() => {
      if (document.visibilityState === "visible") syncNow();
    }, EVERY_MS);
    window.addEventListener("online", () => syncNow());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") syncNow();
    });
    setTimeout(() => syncNow(), 2500);
  }

  function init() {
    const form = $("brandLinkForm");
    if (!form) return;
    form.addEventListener("submit", onLink);
    $("pairForm").addEventListener("submit", onPair);
    $("brandSyncNow").addEventListener("click", async () => {
      const r = await syncNow();
      if (r.ok) toast("Checked mwakete.com.");
    });
    $("brandUnlink").addEventListener("click", unlink);
    $("brandLinkForm").elements.url.placeholder = C.DEFAULT_URL;
    start(); // render() waits for the app to call it once the database is open
  }

  return { init, render, syncNow, touch, pair, linked: async () => !!(await link()) };
})();
window.BrandSyncUI = BrandSyncUI;
BrandSyncUI.init();
