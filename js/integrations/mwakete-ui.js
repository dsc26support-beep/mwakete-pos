/* Setup screen for the optional Mwakete Marketplace link: sign in, send sales, read products and orders.
 * The password is used once and never stored. Kept on this device: the 7-day sign-in token, the connection ID and the
 * connection secret (setting "mwConnection"; never exported in a backup, never restored from one). */
const MwaketeUI = (() => {
  const $ = (id) => document.getElementById(id);
  const KEY = "mwConnection";
  const TICK_MS = 20000;
  let link = null;
  let conn = null; // {token, store, connectionId, secret, connectedAt}
  let pending = null; // {pendingToken} while a sign-in code is awaited
  let timer = null;
  let busy = false;

  function makeLink() {
    if (link) return link;
    const cfg = (typeof window !== "undefined" && window.MWAKETE_CONFIG) || {};
    link = MwaketeIntegration.create({
      webAppUrl: cfg.webAppUrl,
      core: MwaketeCore,
    });
    return link;
  }
  const readConn = async () =>
    (await POSDB.get("settings", KEY))?.value || null;
  const saveConn = (c) => POSDB.put("settings", { key: KEY, value: c });
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };

  async function render() {
    const outbox = await POSDB.all(MwaketeSync.OUTBOX);
    const sum = MwaketeSync.summary(outbox);
    const connected = !!(conn && conn.connectionId && conn.secret);
    const signedIn = !!(conn && conn.token);
    let text = "Not connected";
    if (connected) {
      text = signedIn
        ? "Connected" + (conn.store ? " to " + conn.store : "")
        : "Connected, sign in again to refresh";
      const bits = [];
      if (sum.pending) bits.push(sum.pending + " waiting to send");
      if (sum.attention + sum.rejected)
        bits.push(sum.attention + sum.rejected + " need you");
      if (bits.length) text += " (" + bits.join(", ") + ")";
    } else if (signedIn) text = "Signed in, no connection ID yet";
    $("mwStatus").textContent = text;
    $("mwForm").classList.toggle("hidden", signedIn && connected);
    $("mwActions").classList.toggle("hidden", !(signedIn || connected));
    $("mwCodeRow").classList.toggle("hidden", !pending);
    $("mwSync").disabled = busy;
    renderQueue(outbox);
    await renderLists();
  }

  function renderQueue(outbox) {
    const box = $("mwQueue");
    box.textContent = "";
    for (const r of outbox
      .filter((x) => x.status === "attention" || x.status === "rejected")
      .slice(0, 20)) {
      const row = el("div", null, "row");
      row.append(
        el(
          "span",
          (r.kind === "sale" ? "Sale " : "Credit note ") +
            r.refId +
            ": " +
            (r.message || "Needs attention"),
        ),
      );
      const b = el("button", "Retry", "button secondary");
      b.type = "button";
      b.addEventListener("click", async () => {
        await MwaketeSync.retry(POSDB, r.id, Date.now());
        await tick(true);
      });
      row.append(b);
      box.append(row);
    }
  }

  async function renderLists() {
    const box = $("mwLists");
    box.textContent = "";
    const cat = (await POSDB.get("settings", "mwCatalogue")) || null;
    const ord = (await POSDB.get("settings", "mwOrders")) || null;
    if (cat) {
      box.append(
        el(
          "p",
          "Products matched: " +
            cat.matched.length +
            ", not matched: " +
            cat.unmatched.length,
        ),
      );
      const ul = el("ul");
      for (const u of cat.unmatched.slice(0, 30))
        ul.append(
          el(
            "li",
            u.name +
              (u.label ? " (" + u.label + ")" : "") +
              " SKU " +
              (u.sku || "none"),
          ),
        );
      if (ul.children.length) box.append(ul);
    }
    if (ord) {
      box.append(el("p", "Marketplace orders: " + ord.orders.length));
      const ul = el("ul");
      for (const o of ord.orders.slice(0, 30))
        ul.append(
          el(
            "li",
            o.orderId +
              " " +
              o.status +
              " " +
              o.total.toFixed(2) +
              " " +
              o.summary,
          ),
        );
      if (ul.children.length) box.append(ul);
    }
  }

  // One round: send what is waiting, and (when signed in) refresh products and orders.
  async function tick(force) {
    if (busy || !conn || !conn.connectionId || !conn.secret) return;
    if (!navigator.onLine) return;
    if (!force && typeof document !== "undefined" && document.hidden) return;
    busy = true;
    try {
      await MwaketeSync.drain({
        db: POSDB,
        link: makeLink(),
        core: MwaketeCore,
        conn,
      });
      if (force && conn.token) {
        try {
          await MwaketeSync.refresh({
            db: POSDB,
            link: makeLink(),
            core: MwaketeCore,
            token: conn.token,
          });
        } catch (e) {
          if (e && e.code === "auth") {
            conn = { ...conn, token: "" };
            await saveConn(conn);
            toast("Your Mwakete sign-in has expired. Sign in again.");
          } else
            toast(
              "Mwakete products and orders were not refreshed: " + e.message,
            );
        }
      }
    } catch (e) {
      toast("Mwakete: " + ((e && e.message) || "not completed"));
    } finally {
      busy = false;
      await render();
    }
  }

  async function finishSignIn(session, id, secret) {
    const prev = conn || {};
    const keepSame = prev.connectionId && (!id || id === prev.connectionId);
    const next = {
      token: session.token,
      store:
        session.owner && session.owner.StoreName
          ? String(session.owner.StoreName).slice(0, 60)
          : prev.store || "",
      connectionId: id || prev.connectionId || "",
      secret: secret || prev.secret || "",
      connectedAt: keepSame && prev.connectedAt ? prev.connectedAt : Date.now(),
    };
    if (next.connectionId && next.secret) {
      // Prove the ID and secret before keeping them: a ping sends no sale.
      const r = await makeLink().ping(next);
      if (r.state !== "synced") {
        await makeLink().signOut(session.token);
        throw new Error(
          "Mwakete did not accept the connection ID and secret: " +
            (r.message || "no reason given"),
        );
      }
    }
    conn = next;
    await saveConn(conn);
  }

  async function onConnect(ev) {
    ev.preventDefault();
    if (busy) return;
    busy = true;
    $("mwConnect").disabled = true;
    try {
      const id = $("mwConnId").value.trim();
      const secret = $("mwSecret").value.trim();
      if (!!id !== !!secret && !(conn && conn.connectionId))
        throw new Error(
          "Enter both the connection ID and the secret, or leave both empty.",
        );
      let session;
      if (pending) {
        session = await makeLink().verifyCode(
          pending.pendingToken,
          $("mwCode").value,
        );
      } else {
        session = await makeLink().signIn(
          $("mwEmail").value.trim(),
          $("mwPassword").value,
        );
        if (session.twoFactor) {
          pending = { pendingToken: session.pendingToken };
          $("mwPassword").value = "";
          toast("Enter the sign-in code Mwakete sent you.");
          return;
        }
      }
      await finishSignIn(session, id, secret);
      pending = null;
      for (const f of ["mwPassword", "mwSecret", "mwCode"]) $(f).value = "";
      toast("Connected to Mwakete.");
    } catch (e) {
      if (!pending) $("mwPassword").value = "";
      toast(e.message);
    } finally {
      busy = false;
      $("mwConnect").disabled = false;
      await render();
    }
    await tick(true);
  }

  async function init() {
    conn = await readConn();
    $("mwForm").addEventListener("submit", onConnect);
    $("mwSync").addEventListener("click", () => tick(true));
    $("mwSignOut").addEventListener("click", async () => {
      if (conn && conn.token) await makeLink().signOut(conn.token);
      if (conn) {
        conn = { ...conn, token: "" };
        await saveConn(conn);
      }
      pending = null;
      await render();
      toast("Signed out of Mwakete. Sales still send.");
    });
    $("mwDisconnect").addEventListener("click", async () => {
      if (conn && conn.token) await makeLink().signOut(conn.token);
      conn = null;
      pending = null;
      await POSDB.remove("settings", KEY);
      await POSDB.remove("settings", "mwCatalogue");
      await POSDB.remove("settings", "mwOrders");
      await render();
      toast("Disconnected from Mwakete.");
    });
    window.addEventListener("online", () => tick(false));
    timer = setInterval(() => tick(false), TICK_MS);
    await render();
    tick(false);
  }
  return { init, render, tick };
})();
if (typeof window !== "undefined") window.MwaketeUI = MwaketeUI;
