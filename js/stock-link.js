/* StockLink — one stock count for the mwakete.com store and every till linked to it.
 *
 * A till never sends a count. It sends what changed on it since the last answer ("2 fewer") and gets the
 * current counts back (marketplace action posStockSync, apps-script/PosStockSync.gs). Changes from several
 * tills and from online orders add up; none overwrites another.
 *
 * On each linked product:
 *   mwaketeStockBase   the online count this till last received
 *   mwaketeSend        {id, delta}: a change on its way. Saved before it is sent and sent again with the same
 *                      id until answered; the store counts an id once, so a lost answer is harmless.
 *                      Without one, the online count wins (owner, 31 December 2026) and the person is told.
 *   mwaketeHeld        units held online for orders that are not fulfilled yet
 * The POS keeps one stock per product, so each variety of an online product is its own POS product.
 *
 * StockLinkCore is pure (unit-tested in Node); StockLink does the talking. */
const StockLinkCore = (() => {
  const MAX_CHANGES = 200; // the store takes at most this many at a time
  const whole = (n) => Math.max(0, Math.floor(Number(n) || 0));
  const has = (n) => Number.isFinite(n);
  const code = (s) =>
    String(s || "")
      .trim()
      .toLowerCase();

  /* The store's answer -> listings in the shape posImportRecord expects. */
  function listings(items) {
    const count = {};
    for (const i of items || [])
      count[i.productId] = (count[i.productId] || 0) + 1;
    return (items || []).map((i) => {
      const many = count[i.productId] > 1;
      return {
        recordId: "mw_" + i.productId + (many ? "_" + i.variantId : ""),
        mwaketeProductId: String(i.productId),
        mwaketeVariantId: String(i.variantId),
        name: many && i.label ? i.name + " - " + i.label : i.name,
        price: Number(i.price) || 0,
        stock: whole(i.stock),
        stockTracked: i.stock !== null && i.stock !== undefined,
        held: whole(i.held),
        barcode: i.sku || i.barcode || "",
        category: i.category || "",
        image: i.imageUrl || "",
        variantCount: 1,
        siblings: count[i.productId],
        ...(i.categoryAsk ? { categoryAsk: i.categoryAsk } : {}), // js/category-ask.js
      };
    });
  }

  /* What this till still has to tell the store about one product. Returns the record to save, or null. */
  function prepare(p, newId) {
    if (!p.mwaketeVariantId || p.mwaketeSend || p.mwaketeStockPending)
      return null;
    if (!has(p.mwaketeStockBase)) return null;
    const delta = whole(p.stock) - p.mwaketeStockBase;
    return delta ? { ...p, mwaketeSend: { id: newId(), delta } } : null;
  }

  /* Put the store's answer on one product. sentIds: the change ids the answer already includes.
   * Whatever was sold here since the change was saved stays on top of the answer and goes out next round. */
  function settle(p, m, sentIds) {
    const send = p.mwaketeSend;
    if (send && !sentIds.has(send.id)) return null; // the answer may or may not include it: wait for its own
    const next = {
      ...p,
      mwaketeProductId: m.mwaketeProductId,
      mwaketeVariantId: m.mwaketeVariantId,
    };
    const pending = p.mwaketeStockPending; // left by an app before v67, which sent whole counts
    delete next.mwaketeSend;
    delete next.mwaketeStockPending;
    delete next.mwaketeStockAdopt; // from an earlier version
    if (m.held) next.mwaketeHeld = m.held;
    else delete next.mwaketeHeld;
    if (!m.stockTracked) {
      // "Not counted" online: nothing to share. If counting is switched on later, that count is used.
      delete next.mwaketeStockBase;
      return next;
    }
    const here = Number(p.stock) || 0;
    let base = p.mwaketeStockBase;
    if (pending && has(pending.count)) {
      const arrived =
        !has(pending.from) ||
        (pending.count < pending.from
          ? m.stock <= pending.count
          : m.stock > pending.from);
      base = arrived ? pending.count : pending.from;
    }
    if (has(base))
      next.stock = Math.max(0, m.stock + here - base - (send ? send.delta : 0));
    else next.stock = m.stock; // no count agreed yet: the store's is the true one
    next.mwaketeStockBase = m.stock;
    return next;
  }

  /* p = the POS record before the answer. What to tell the person when the store's count takes the place of this till's:
   * { name, here, online }, or null. A copy from the cloud account (it has the listing's own id) never had its own count. */
  function replaced(p, m) {
    const copy = !p.mwaketeProductId && p.id === m.recordId;
    if (copy || !m.stockTracked || has(p.mwaketeStockBase)) return null;
    if (p.mwaketeStockPending || whole(p.stock) === m.stock) return null;
    return { name: String(p.name || ""), here: whole(p.stock), online: m.stock };
  }

  /* Is there a linked product, counted online, without a count agreed with the store? Then its list is needed again. */
  function unsettled(products, items) {
    const counted = new Set(
      (items || [])
        .filter((i) => i.stock !== null && i.stock !== undefined)
        .map((i) => String(i.productId)),
    );
    return (products || []).some(
      (p) =>
        p.mwaketeProductId &&
        !has(p.mwaketeStockBase) &&
        counted.has(String(p.mwaketeProductId)),
    );
  }

  /* Should this till say that its sales do not reach the online stock? Only a till with products from mwakete.com.
   *   "off"     it is neither linked nor connected
   *   "paused"  it was connected and is not any more (a store with two-step sign-in cannot reconnect by itself)
   *   refused   it is linked, but mwakete.com does not take its changes: a word of refusal()
   *   ""        nothing to say */
  function alone({
    products,
    sharing,
    refused,
    pushing,
    wanted,
    online,
    waited,
  }) {
    // A linked till sends nothing the one-way way either, so a refused link counts, pushing or not.
    const stopped = sharing && refused;
    if (!stopped && (sharing || pushing)) return "";
    const theirs = (products || []).some(
      (p) =>
        p && !p.archived && (p.mwaketeProductId || /^mw_/.test(String(p.id))),
    );
    if (!theirs) return "";
    if (stopped) return refused;
    if (!wanted) return "off";
    return online && waited > 60000 ? "paused" : "";
  }

  /* Why mwakete.com refused, when it stays refused until a person does something. "" for anything that passes by itself:
   * no internet, too many requests, a fault there. link: "code", "secret" or "" (connected with the store's sign-in). */
  function refusal(res, link) {
    const code = res && res.code;
    if (code === "invalid_signature") return link === "code" ? "removed" : "key";
    if (code === "paused") return "stopped";
    if (code === "not_enabled")
      return res.scope === "store" ? "store" : "closed"; // this store only, or all of mwakete.com
    if (code === "stale_timestamp") return "clock";
    if (!link && /not authenticated/i.test((res && res.error) || ""))
      return "paused"; // the store's sign-in has run out
    return "";
  }

  /* Which POS product stands for which online variety.
   * Returns { pairs: [[posId, listing]], creates: [listing], archives: [posId] }.
   * all = also create products this till does not have yet. */
  function match(products, list, all) {
    const live = (products || []).filter(Boolean);
    const byVariant = new Map();
    const byProduct = new Map();
    const free = new Map(); // not linked yet, by id
    const codes = new Map(); // barcode or SKU -> not-linked products with it
    for (const p of live) {
      if (p.mwaketeVariantId) byVariant.set(String(p.mwaketeVariantId), p);
      if (p.mwaketeProductId) {
        const k = String(p.mwaketeProductId);
        byProduct.set(k, [...(byProduct.get(k) || []), p]);
      } else {
        free.set(p.id, p);
        if (!p.archived)
          for (const c of new Set([code(p.barcode), code(p.sku)]))
            if (c) codes.set(c, [...(codes.get(c) || []), p]);
      }
    }
    const online = new Map(); // how many varieties carry a code
    for (const m of list)
      if (m.barcode)
        online.set(code(m.barcode), (online.get(code(m.barcode)) || 0) + 1);
    const out = { pairs: [], creates: [], archives: [] };
    const used = new Set();
    for (const m of list) {
      const mine = byProduct.get(m.mwaketeProductId) || [];
      const whole = mine.find((p) => !p.mwaketeVariantId); // one record for the whole product
      let p =
        byVariant.get(m.mwaketeVariantId) ||
        (m.siblings === 1 ? whole : null) ||
        free.get(m.recordId);
      if (!p && m.barcode && online.get(code(m.barcode)) === 1) {
        const c = codes.get(code(m.barcode)) || [];
        if (c.length === 1) p = c[0];
      }
      if (p && !used.has(p.id)) {
        used.add(p.id);
        out.pairs.push([p.id, m]);
      } else if (!p && (all || mine.length)) out.creates.push(m);
      // A product that has varieties: each is now its own POS product, so the old single one is put away.
      if (m.siblings > 1 && whole && !out.archives.includes(whole.id))
        out.archives.push(whole.id);
    }
    return out;
  }

  const plain = (s) =>
    String(s || "")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
  /* Which of the products match() would create are really new on this till.
   *   skip   products the shop removed here: they stay away
   *   pairs  a product here with the same name and price, both the only one: it is the same product, so it is linked
   *   clash  the same name but another price, or more than one: a person has to look, nothing is added twice */
  function newOnes(products, list, plan, skip) {
    const gone = new Set((skip || []).map(String));
    const taken = new Set(plan.pairs.map(([id]) => id));
    const here = new Map();
    for (const p of products || [])
      if (p && !p.mwaketeProductId && !p.archived && !taken.has(p.id))
        here.set(plain(p.name), [...(here.get(plain(p.name)) || []), p]);
    const online = {};
    for (const m of list)
      online[plain(m.name)] = (online[plain(m.name)] || 0) + 1;
    const out = { creates: [], pairs: [], clash: [] };
    for (const m of plan.creates) {
      if (gone.has(m.mwaketeVariantId)) continue;
      const same = here.get(plain(m.name)) || [];
      if (!same.length) out.creates.push(m);
      else if (
        same.length === 1 &&
        online[plain(m.name)] === 1 &&
        Number(same[0].price) === m.price
      )
        out.pairs.push([same[0].id, m]);
      else out.clash.push(m.name);
    }
    return out;
  }

  return {
    MAX_CHANGES,
    listings,
    prepare,
    settle,
    replaced,
    unsettled,
    alone,
    refusal,
    match,
    newOnes,
    plain,
  };
})();

const StockLink = (() => {
  const EVERY_MS = 15000; // how often an open till asks for online changes
  const BUSY_MS = 5000; // ... while someone is using it
  const SOON_MS = 600; // after a sale or stock change here
  const TIMEOUT_MS = 25000;
  const FLAG = "mwaketeStockLink"; // this device shares stock through the link (read by mwakete-push.js)
  const $ = (id) => document.getElementById(id);
  const val = async (k) => (await POSDB.get("settings", k))?.value;
  const ls = (k, v) => {
    try {
      if (v === undefined) return localStorage.getItem(k);
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch (e) {
      /* storage blocked */
    }
    return null;
  };
  const newId = () =>
    crypto.randomUUID
      ? crypto.randomUUID()
      : "c-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);

  let started = false;
  let running = null; // the round in progress
  let again = false;
  let timer = null;
  let failures = 0;
  let cache = { key: "", rev: "", items: null };
  let lastOk = 0;
  let touched = 0; // last tap or key on this page
  let lastError = "";
  let refused = ""; // why mwakete.com does not take changes from this till, until it does again
  let clash = []; // online products not added because a product here has the same name
  let addLater = 0; // when to look for new products again although the store's list is the same

  /* Products come from the owner's cloud account on a staff till, so only the owner's (or a till without one) adds them. */
  const mayAdd = async () =>
    (await val("mwaketeAutoAdd")) !== false &&
    (typeof CloudUI === "undefined" || (await CloudUI.ownsProducts()));
  /* Another till may have added the product already: the cloud account is read before anything is added here,
   * or the shop would have it twice. */
  async function cloudFirst() {
    if (
      typeof FirebaseBackend === "undefined" ||
      !FirebaseBackend.isSignedIn() ||
      !FirebaseBackend.isVerified()
    )
      return true;
    try {
      for (let i = 0; i < 100 && POSSynchroniser.running; i++)
        await new Promise((r) => setTimeout(r, 200));
      if (POSSynchroniser.running) return false;
      await POSSynchroniser.run();
      return true;
    } catch (e) {
      return false;
    }
  }
  /* A product removed on this till is not added again by itself. */
  async function forget(p) {
    if (!p || !p.mwaketeProductId || !p.mwaketeVariantId) return;
    const cur = (await val("mwaketeRemoved")) || [];
    await POSDB.put("settings", {
      key: "mwaketeRemoved",
      value: [...new Set([...cur, String(p.mwaketeVariantId)])].slice(-2000),
    });
  }

  /* The store's count took the place of this till's: kept until somebody has read it. */
  async function tell(list) {
    const cur = (await val("mwaketeStockReplaced")) || [];
    await POSDB.put("settings", {
      key: "mwaketeStockReplaced",
      value: [...cur, ...list].slice(-200),
    });
    if (window.Audit)
      Audit.log(
        "product-bulk",
        "Online stock count used for " +
          list.length +
          " product(s): " +
          list.slice(0, 5).map(replacedText).join("; "),
      );
    toast(
      "The online stock count is used for " +
        list.length +
        " product(s). See Business setup, Mwakete store.",
    );
  }
  const replacedText = (r) =>
    r.name + ": " + r.here + " here, " + r.online + " online";
  async function renderReplaced() {
    const box = $("stockReplaced");
    if (!box) return;
    const list = (await val("mwaketeStockReplaced")) || [];
    box.classList.toggle("hidden", !list.length);
    $("stockReplacedList").textContent =
      list.slice(0, 20).map(replacedText).join(". ") +
      (list.length > 20 ? ". And " + (list.length - 20) + " more" : "") +
      ".";
  }

  const ALONE = {
    off: "This till does not share stock with mwakete.com. Sales here do not lower your online stock.",
    paused:
      "This till is no longer connected to mwakete.com. Sales here lower your online stock only after you connect again.",
    removed:
      "This till was removed on mwakete.com. Sales here do not lower your online stock. To share stock again, unlink this till and link it with a new code.",
    key: "mwakete.com does not accept this till's link any more. Sales here do not lower your online stock. Unlink this till and link it again.",
    stopped:
      "This till is paused on mwakete.com. Sales here lower your online stock only after it is switched on again there.",
    closed:
      "POS & Integrations is switched off on mwakete.com. Sales here lower your online stock only after it is switched on again.",
    store:
      "Mwakete has switched off stock sharing for this store. Sales here lower your online stock only after it is switched on again. Ask Mwakete: admin@mwakete.com.",
    clock:
      "The date or time on this device is wrong, so stock is not shared. Sales here lower your online stock only after you correct it.",
  };
  const since = Date.now();
  /* "off", "paused" or "": see StockLinkCore.alone. */
  const isAlone = async () =>
    StockLinkCore.alone({
      products: typeof products === "undefined" ? [] : products, // the list of app.js
      sharing: !!(await source()),
      refused,
      pushing: !!((await val("mwaketeHubPush")) && (await val("apiUrl"))),
      wanted: ls("mwaketeAutoConnect") === "1", // set by mwakete-ui.js
      online: navigator.onLine !== false,
      waited: Date.now() - since,
    });
  async function renderAlone() {
    const box = $("stockAlone");
    if (!box) return;
    const why = await isAlone();
    // Shared again: the next time it stops, it is said again.
    if (lastOk && !refused && (await source()) && (await val("stockAloneHidden")))
      await POSDB.remove("settings", "stockAloneHidden");
    const show = !!why && !(await val("stockAloneHidden"));
    if (show) {
      const fix = StaffRights.can("settings");
      $("stockAloneText").textContent =
        ALONE[why] + (fix ? "" : " Tell the owner or a manager.");
      $("stockAloneGo").classList.toggle("hidden", !fix);
      $("stockAloneGo").textContent =
        why === "off" ? "Share stock" : "Open the settings";
    }
    box.classList.toggle("hidden", !show);
  }

  /* How this till proves who it is: the saved link, else the store account it is connected to. */
  async function source() {
    if (await val("stockLink")) {
      const v = BrandSyncCore.validateLink(await val("brandLink"));
      if (v.ok) return { key: "link:" + v.value.connectionId, link: v.value };
    }
    const token =
      window.MwaketeUI && MwaketeUI.ownerToken && MwaketeUI.ownerToken();
    return token ? { key: "owner", token } : null;
  }

  async function ask(src, changes, answers) {
    const more = answers.length ? { answers } : {};
    const rev = cache.key === src.key && cache.items ? cache.rev : "";
    let url = MwaketeIntegration.MWAKETE_API_URL;
    let body;
    if (src.link) {
      url = src.link.url;
      const payload = JSON.stringify({ type: "stock", changes, rev, ...more });
      const timestamp = Date.now();
      const { connectionId, secret, key } = src.link;
      const text = BrandSyncCore.signedText(connectionId, timestamp, payload);
      const signature = await BrandSyncCore.sign(
        crypto.subtle,
        key || secret,
        text,
      );
      body = {
        action: "posStockSync",
        connectionId,
        timestamp,
        payload,
        signature,
      };
    } else
      body = { action: "posStockSyncOwner", token: src.token, changes, rev, ...more };
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res;
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(body),
        credentials: "omit",
        signal: ctrl.signal,
      });
      res = await r.json();
    } catch (e) {
      throw new Error(
        "Could not reach mwakete.com. Stock changes are kept and sent later.",
      );
    } finally {
      clearTimeout(t);
    }
    if (!res || res.ok !== true) {
      const old = /^Unknown action/.test((res && res.error) || "");
      const err = new Error(
        old
          ? "mwakete.com needs its update before stock can be shared this way."
          : BrandSyncCore.errorText(res, !!(src.link && src.link.key)),
      );
      err.refused = StockLinkCore.refusal(
        res,
        src.link ? (src.link.key ? "code" : "secret") : "",
      );
      throw err;
    }
    return res;
  }

  /* One conversation with the store. Returns { added, changed, missing }. */
  async function talk(src, all) {
    const changes = [];
    for (const p of await POSDB.all("products")) {
      if (changes.length >= StockLinkCore.MAX_CHANGES) {
        again = true;
        break;
      }
      let rec = p;
      if (StockLinkCore.prepare(p, newId))
        rec =
          (await POSDB.update("products", p.id, (cur) =>
            StockLinkCore.prepare(cur, newId),
          )) || (await POSDB.get("products", p.id));
      if (rec && rec.mwaketeSend && rec.mwaketeVariantId)
        changes.push({
          id: rec.mwaketeSend.id,
          variantId: rec.mwaketeVariantId,
          delta: rec.mwaketeSend.delta,
        });
    }
    const answers = await CategoryAsk.toSend();
    const res = await ask(src, changes, answers);
    if (res.answered) await CategoryAsk.sent(answers);
    const fresh = !res.unchanged;
    if (fresh) cache = { key: src.key, rev: res.rev, items: res.items || [] };
    const out = { added: 0, changed: 0, missing: [] };
    const auto = !all && (await mayAdd());
    const late = auto && addLater && Date.now() > addLater;
    const open = StockLinkCore.unsettled(
      await POSDB.all("products"),
      cache.items,
    );
    if (!fresh && !changes.length && !all && !late && !open) return out;
    if (late) addLater = 0;

    const list = StockLinkCore.listings(cache.items);
    const sent = new Set(changes.map((c) => c.id));
    if (all) await POSDB.remove("settings", "mwaketeRemoved"); // asked for by hand: everything comes back
    const removed = (await val("mwaketeRemoved")) || [];
    let products = await POSDB.all("products");
    let plan = StockLinkCore.match(products, list, all || auto);
    let fits = StockLinkCore.newOnes(products, list, plan, removed);
    if (auto && fits.creates.length + fits.pairs.length) {
      if (await cloudFirst()) {
        addLater = 0;
        products = await POSDB.all("products");
        plan = StockLinkCore.match(products, list, true);
        fits = StockLinkCore.newOnes(products, list, plan, removed);
      } else {
        addLater = Date.now() + 60000;
        fits.creates = [];
        fits.pairs = [];
      }
    }
    plan.creates = fits.creates;
    plan.pairs.push(...fits.pairs);
    if (all || auto) clash = fits.clash;
    const I = MwaketeIntegration;
    const told = [];
    const said = await CategoryAsk.waiting();
    for (const [id, listing] of plan.pairs) {
      await POSDB.update("products", id, (cur) => {
        const m = CategoryAskCore.forTill(listing, cur, said[listing.mwaketeProductId], I.sameCategory);
        const s = StockLinkCore.settle(cur, m, sent);
        if (!s) return null;
        const r = StockLinkCore.replaced(cur, m);
        if (r) told.push(r);
        const next = I.catalogueDiffers(s, m) ? I.posImportRecord(m, s) : s;
        if (JSON.stringify(next) === JSON.stringify(cur)) return null;
        out.changed++;
        return next;
      });
    }
    if (told.length) await tell(told);
    for (const m of plan.creates) {
      if (await POSDB.get("products", m.recordId)) continue;
      const rec = I.posImportRecord(m, null);
      if (m.held) rec.mwaketeHeld = m.held;
      await POSDB.put("products", rec);
      out.added++;
    }
    for (const id of plan.archives)
      await POSDB.update("products", id, (cur) => {
        const next = { ...cur, archived: true };
        for (const k of Object.keys(next))
          if (/^mwakete/.test(k)) delete next[k];
        if (next.updatedAt) next.updatedAt = Date.now();
        out.changed++;
        return next;
      });
    const online = new Set(list.map((m) => m.mwaketeProductId));
    out.missing = products
      .filter(
        (p) =>
          p.mwaketeProductId &&
          !p.archived &&
          !online.has(String(p.mwaketeProductId)),
      )
      .map((p) => p.name);
    if (out.added || out.changed) {
      if (typeof refreshProducts === "function") await refreshProducts();
      if (window.CatalogueUI && CatalogueUI.render) await CatalogueUI.render();
    }
    // Sold while we were talking, or a first count to send up: go round once more.
    if (
      (await POSDB.all("products")).some((p) => StockLinkCore.prepare(p, newId))
    )
      again = true;
    return out;
  }

  /* Runs until there is nothing left to say. Never two at a time on one page.
   * Returns the totals, or null when this till shares no stock. Throws a readable error. */
  async function round(opts) {
    while (running) await running.catch(() => {});
    const job = (async () => {
      const src = await source();
      if (!src) return null;
      const sum = { added: 0, changed: 0, missing: [] };
      for (let i = 0; i < 20; i++) {
        again = false;
        const r = await talk(src, !!(opts && opts.all) && i === 0);
        sum.added += r.added;
        sum.changed += r.changed;
        sum.missing = r.missing;
        if (!again) break;
      }
      return sum;
    })();
    running = job;
    try {
      const r = await job;
      failures = 0;
      lastError = "";
      refused = "";
      if (r) lastOk = Date.now();
      return r;
    } catch (e) {
      failures++;
      lastError = e.message;
      if (e.refused) refused = e.refused; // no internet says nothing about it
      throw e;
    } finally {
      if (running === job) running = null;
      plan();
      await render().catch(() => {});
    }
  }

  // The next look at the store: 5 s in use, 15 s idle, slower while it cannot be reached (at most every 5 minutes).
  function plan(ms) {
    clearTimeout(timer);
    timer = setTimeout(
      tick,
      ms ||
        Math.min(
          300000,
          (Date.now() - touched < 60000 ? BUSY_MS : EVERY_MS) *
            2 ** Math.min(failures, 6),
        ),
    );
  }
  function tick() {
    if (document.visibilityState !== "visible" || navigator.onLine === false)
      return plan();
    round().catch(() => {});
  }
  const soon = () => plan(SOON_MS);
  /* Adding was switched on: products that were passed over until now are looked at too. */
  function lookAgain() {
    addLater = 1;
    soon();
  }

  async function render() {
    await renderReplaced();
    await renderAlone();
    await CategoryAsk.render();
    if (window.OnlineOrders) OnlineOrders.look().catch(() => {}); // the held number may have changed
    const box = $("stockLinkOn");
    if (!box) return;
    const on = !!(await val("stockLink"));
    box.checked = on;
    ls(FLAG, on && (await val("brandLink")) ? "1" : null);
    $("stockLinkImport").classList.toggle("hidden", !on);
    $("stockLinkState").textContent = !on
      ? "Off. Stock on this till is its own."
      : lastError ||
        (lastOk
          ? "Shared with mwakete.com and your other tills. Last checked " +
            BrandSyncCore.ago(lastOk) +
            "." +
            clashText()
          : "Checking mwakete.com\u2026");
  }

  const clashText = () =>
    clash.length
      ? " Not added, because a product here has the same name: " +
        clash.slice(0, 3).join(", ") +
        (clash.length > 3 ? " and " + (clash.length - 3) + " more" : "") +
        ". Give both the same barcode to link them."
      : "";

  async function onToggle(e) {
    const on = e.target.checked;
    if (
      on &&
      !confirm(
        "Share stock with your mwakete.com store? Products here with the same barcode or SKU as one online are linked, and take the online count. Check your online stock numbers first.",
      )
    )
      return render();
    if (on) return turnOn();
    await POSDB.put("settings", { key: "stockLink", value: false });
    // Sales covered by this link are not sent again by "Send in-store sales".
    await POSDB.put("settings", {
      key: "mwaketeHubPushSince",
      value: Date.now(),
    });
    lastError = "";
    await render();
  }
  async function turnOn() {
    await POSDB.put("settings", { key: "stockLink", value: true });
    lastError = "";
    await render();
    try {
      await round();
      toast("Stock is now shared with mwakete.com.");
    } catch (err) {
      toast(err.message);
    }
  }
  async function onImport() {
    const b = $("stockLinkImport");
    b.disabled = true;
    try {
      const r = await round({ all: true });
      if (r) toast(r.added + " product(s) added from mwakete.com.");
    } catch (e) {
      toast(e.message);
    } finally {
      b.disabled = false;
    }
  }

  /* Called by the app once the database is open. */
  function start() {
    if (started) return;
    started = true;
    if ($("stockLinkOn")) {
      $("stockLinkOn").addEventListener("change", onToggle);
      $("stockLinkImport").addEventListener("click", onImport);
    }
    if ($("stockAloneHide"))
      $("stockAloneHide").addEventListener("click", async () => {
        await POSDB.put("settings", { key: "stockAloneHidden", value: true });
        await renderAlone();
      });
    if ($("stockReplacedOk"))
      $("stockReplacedOk").addEventListener("click", async () => {
        await POSDB.remove("settings", "mwaketeStockReplaced");
        await renderReplaced();
      });
    document.addEventListener("pos:stock", soon);
    for (const e of ["pointerdown", "keydown"])
      document.addEventListener(e, () => (touched = Date.now()), {
        passive: true,
        capture: true,
      });
    window.addEventListener("online", soon);
    document.addEventListener(
      "visibilitychange",
      () => document.visibilityState === "visible" && soon(),
    );
    plan(2000);
    render().catch(() => {});
  }

  return {
    start,
    round,
    render,
    turnOn,
    forget,
    clashText,
    cloudFirst,
    lookAgain,
    isAlone,
    soon,
    items: () => cache.items || [],
  };
})();
if (typeof window !== "undefined") window.StockLink = StockLink;
if (typeof module !== "undefined") module.exports = StockLinkCore;
