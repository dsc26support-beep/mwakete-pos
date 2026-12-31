/* Open online orders on a till, so staff can prepare them and reach the buyer (docs/ONLINE_ORDERS_PLAN.md).
 *
 * Only for a till linked with a code, and only when the owner switched it on for that till on mwakete.com
 * (posOpenOrders, PosOpenOrders.gs in the marketplace). View only: nothing here changes an order.
 *
 * Buyers' details are personal data on a device that stands on a counter:
 *  - While the list is closed, only the NUMBER of orders is kept, in memory.
 *  - Names and phones are asked for when the list opens and are gone when it closes. It closes by itself when the
 *    till locks, is unlinked, or nobody touches it for a few minutes.
 *  - Never written to the device, a backup, the cloud account, the activity log or an error message.
 * The Privacy Policy on mwakete.com says the same. Keep them in step. */
const OnlineOrdersCore = (() => {
  const EVERY_MS = 5 * 60000; // the number is looked up again after this
  const OPEN_MS = 60000; // ... and the open list after this
  const IDLE_MS = 3 * 60000; // an open list that nobody touches closes

  /* Changes when an online order is placed, completed or cancelled. */
  const heldMark = (products) =>
    (products || [])
      .filter((p) => Number(p.mwaketeHeld) > 0)
      .map((p) => p.id + ":" + Number(p.mwaketeHeld))
      .sort()
      .join("|");

  const due = (s) =>
    !s.askedAt ||
    s.mark !== s.askedMark ||
    s.now - s.askedAt >= (s.open ? OPEN_MS : EVERY_MS);

  const text = (v, max) => String(v == null ? "" : v).slice(0, max);
  /* Only the fields we show. Anything else in the reply is dropped here. */
  function read(res) {
    const list = Array.isArray(res && res.orders) ? res.orders : [];
    const orders = list.map((o) => ({
      orderId: text(o.orderId, 60),
      createdAt: text(o.createdAt, 40),
      items: (Array.isArray(o.items) ? o.items : []).map((i) => ({
        name: text(i.name, 200) || "Item",
        qty: Number(i.qty) || 0,
      })),
      collect: o.collect === true,
      paid: o.paid === true,
      firstName: text(o.firstName, 30),
      phone: text(o.phone, 30),
    }));
    return {
      total: Math.max(Number(res && res.total) || 0, orders.length),
      orders,
    };
  }

  /* What a phone can dial, or "" when it is not a number. */
  function dial(phone) {
    const s = String(phone || "").trim();
    const digits = s.replace(/\D/g, "");
    if (digits.length < 5 || digits.length > 15) return "";
    return (s.startsWith("+") ? "+" : "") + digits;
  }

  const waiting = (n) =>
    n === 0
      ? "No online orders waiting."
      : n === 1
        ? "1 online order waiting."
        : n + " online orders waiting.";

  return { EVERY_MS, OPEN_MS, IDLE_MS, heldMark, due, read, dial, waiting };
})();

const OnlineOrders = (() => {
  const C = OnlineOrdersCore;
  const TIMEOUT_MS = 25000;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, words) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (words) e.textContent = words;
    return e;
  };

  let count = null; // null: not switched on for this till, or not known yet
  let isOpen = false;
  let revealed = new Set(); // orders whose phone is shown
  let askedAt = 0;
  let askedMark = "";
  let askedFor = ""; // the link that was asked for
  let busy = false;
  let visit = 0; // a reply that comes after the list was closed is thrown away
  let touched = 0;

  const locked = () => !$("lockScreen").classList.contains("hidden");

  /* The link of a till that has its own key (linked with a code), else null. */
  async function link() {
    const saved = (await POSDB.get("settings", "brandLink"))?.value;
    const v = BrandSyncCore.validateLink(saved);
    return v.ok && v.value.key ? v.value : null;
  }

  async function ask(l) {
    if (navigator.onLine === false) return { ok: false, code: "no_internet" };
    const payload = JSON.stringify({ type: "orders" });
    const timestamp = Date.now();
    const signature = await BrandSyncCore.sign(
      crypto.subtle,
      l.key,
      BrandSyncCore.signedText(l.connectionId, timestamp, payload),
    );
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(l.url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "posOpenOrders",
          connectionId: l.connectionId,
          timestamp,
          payload,
          signature,
        }),
        credentials: "omit",
        signal: ctrl.signal,
      });
      return await r.json();
    } catch (e) {
      return { ok: false, code: "no_internet" };
    } finally {
      clearTimeout(t);
    }
  }

  function renderLine() {
    $("onlineOrders").classList.toggle("hidden", count === null);
    const words = count === null ? "" : C.waiting(count);
    // Only when it changed: a screen reader reads this line aloud.
    if ($("onlineOrdersText").textContent !== words)
      $("onlineOrdersText").textContent = words;
  }

  function phoneRow(o) {
    const row = el("div", "online-order-phone");
    const who = o.firstName || "the buyer";
    if (!o.phone) {
      row.append(el("span", "muted", "No phone number given."));
    } else if (!revealed.has(o.orderId)) {
      const b = el("button", "button secondary", "Show phone");
      b.type = "button";
      b.setAttribute("aria-label", "Show phone of " + who);
      b.addEventListener("click", () => {
        revealed.add(o.orderId);
        const next = phoneRow(o);
        row.replaceWith(next);
        (next.querySelector("a") || $("onlineOrdersClose")).focus();
      });
      row.append(b);
    } else {
      row.append(el("strong", "", o.phone));
      const to = C.dial(o.phone);
      if (to) {
        const a = el("a", "button primary", "Call");
        a.href = "tel:" + to;
        a.setAttribute("aria-label", "Call " + who);
        row.append(a);
      }
    }
    return row;
  }
  function card(o) {
    const box = el("li", "online-order");
    const at = new Date(o.createdAt);
    box.append(el("h4", "", o.firstName || "No name"));
    box.append(
      el(
        "p",
        "muted",
        "Order " +
          o.orderId +
          (isNaN(at)
            ? ""
            : ", " +
              at.toLocaleString([], {
                dateStyle: "medium",
                timeStyle: "short",
              })),
      ),
    );
    const items = el("ul", "online-order-items");
    for (const i of o.items) items.append(el("li", "", i.qty + " × " + i.name));
    box.append(items);
    box.append(
      el(
        "p",
        "",
        (o.collect ? "Pick-up" : "Delivery") +
          ". " +
          (o.paid ? "Paid." : "Not paid yet."),
      ),
    );
    box.append(phoneRow(o));
    return box;
  }
  function renderList(data) {
    const list = $("onlineOrdersList");
    const inList = list.contains(document.activeElement);
    list.replaceChildren(...data.orders.map(card));
    for (const id of [...revealed])
      if (!data.orders.some((o) => o.orderId === id)) revealed.delete(id);
    $("onlineOrdersNote").textContent =
      data.total > data.orders.length
        ? "The " + data.orders.length + " oldest of " + data.total + " orders."
        : C.waiting(data.total);
    if (inList) $("onlineOrdersClose").focus();
  }
  /* Nothing about a buyer stays on the page. */
  function wipe(note) {
    $("onlineOrdersList").replaceChildren();
    $("onlineOrdersNote").textContent = note || "";
  }

  const problem = (res) =>
    res.code === "no_internet"
      ? "The list needs internet. Check the connection, then open it again. You can go on selling."
      : res.code === "orders_off"
        ? "Online orders are switched off for this till. The owner can switch them on at mwakete.com, POS & Integrations."
        : BrandSyncCore.errorText(res, true);

  async function load(l, mark) {
    busy = true;
    const v = visit;
    askedAt = Date.now();
    askedMark = mark;
    askedFor = l.connectionId;
    try {
      const res = await ask(l);
      const now = await link();
      if (!now || now.connectionId !== l.connectionId) return; // unlinked while we waited
      const good = !!res && res.ok === true;
      const data = good ? C.read(res) : null;
      if (good) count = data.total;
      // Not reached or too busy: the last number may still be right. Anything else is a no.
      else if (!res || !["no_internet", "rate_limited"].includes(res.code))
        count = null;
      renderLine();
      if (!isOpen || v !== visit) return;
      if (good) renderList(data);
      else wipe(problem(res || {}));
    } finally {
      busy = false;
    }
  }

  /* Called often (after every stock check). Asks mwakete.com only when there is a reason to. */
  async function look() {
    if (isOpen && Date.now() - touched > C.IDLE_MS) close();
    const l = await link();
    if (!l || l.connectionId !== askedFor) {
      // Unlinked, or linked to another store: nothing of the old one stays.
      askedAt = 0;
      count = null;
      if (isOpen && !l) close();
      renderLine();
      if (!l) return;
    }
    if (busy || locked() || navigator.onLine === false) return;
    if (document.visibilityState === "hidden") return;
    const mark = C.heldMark(typeof products === "undefined" ? [] : products);
    if (C.due({ askedAt, askedMark, mark, open: isOpen, now: Date.now() }))
      await load(l, mark);
  }

  async function open() {
    if (locked()) return;
    isOpen = true;
    visit++;
    touched = Date.now();
    revealed = new Set();
    wipe("Loading…");
    $("onlineOrdersPanel").classList.remove("hidden");
    $("onlineOrdersClose").focus();
    const l = await link();
    if (!l) return close();
    await load(l, C.heldMark(products));
  }
  function close() {
    isOpen = false;
    visit++;
    revealed = new Set();
    wipe();
    $("onlineOrdersPanel").classList.add("hidden");
  }

  /* Called by the app once the database is open. */
  function start() {
    $("onlineOrdersOpen").addEventListener("click", open);
    $("onlineOrdersClose").addEventListener("click", close);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen) close();
    });
    for (const e of ["pointerdown", "keydown"])
      document.addEventListener(e, () => (touched = Date.now()), {
        passive: true,
        capture: true,
      });
    // The till was locked, by hand or by itself: the list goes at once.
    new MutationObserver(() => locked() && isOpen && close()).observe(
      $("lockScreen"),
      { attributes: true, attributeFilter: ["class"] },
    );
    const again = () => look().catch(() => {});
    setInterval(again, 15000);
    again();
  }

  return { start, look, close };
})();
if (typeof window !== "undefined") window.OnlineOrders = OnlineOrders;
if (typeof module !== "undefined") module.exports = OnlineOrdersCore;
