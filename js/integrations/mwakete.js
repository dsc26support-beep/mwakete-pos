/* Mwakete Marketplace link: the transport to Mwakete's own backend (an Apps Script web app).
 * Contract and sources: docs/MWAKETE_INTEGRATION.md. Nothing here runs unless a web-app address is configured, and
 * nothing is sent unless the seller signs in or enters a connection. No secret, password or token is ever written to a
 * file or a log by this module; callers decide what to keep (the app keeps only the session token and the connection).
 *
 * Why POST text/plain: Apps Script web apps cannot answer a CORS preflight, so every call is a "simple" request whose JSON
 * body is sent as text/plain. Answers are {ok:true,...} or {ok:false,error,code} with HTTP 200, so we branch on `ok`. */
const MwaketeIntegration = (() => {
  // Only the Apps Script web-app address shape is accepted, so a typo or a lookalike address can never receive a login.
  const URL_RE =
    /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,200}\/exec$/;
  const PAGE = 100; // Mwakete's own maximum page size
  const MAX_PAGES = 50; // 5,000 variants-bearing products is far beyond a small shop; stop rather than loop forever

  const fail = (code, message) => Object.assign(new Error(message), { code });

  function create(cfg) {
    const url = cfg && cfg.webAppUrl;
    if (!URL_RE.test(String(url || "")))
      throw fail(
        "config",
        "Mwakete is not configured: the web-app address is missing or not a Mwakete script address.",
      );
    const doFetch =
      (cfg && cfg.fetchImpl) ||
      (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    if (!doFetch) throw fail("config", "No way to reach the network.");
    const MwaketeCore =
      (cfg && cfg.core) ||
      (typeof globalThis.MwaketeCore !== "undefined" &&
        globalThis.MwaketeCore) ||
      (typeof require === "function" ? require("../mwakete-core.js") : null);

    // One call. `body` is the whole JSON object including `action`. Never logs the body (it can hold a password).
    async function post(body) {
      let res;
      try {
        res = await doFetch(url, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(body),
        });
      } catch {
        throw fail("network", "Could not reach Mwakete. Check the connection.");
      }
      if (!res || (res.status && res.status >= 500))
        throw fail("retry", "Mwakete is busy. Try again.");
      let data;
      try {
        data = await res.json();
      } catch {
        throw fail(
          "bad_answer",
          "Mwakete gave an answer this POS cannot read.",
        );
      }
      if (!data || typeof data !== "object")
        throw fail(
          "bad_answer",
          "Mwakete gave an answer this POS cannot read.",
        );
      return data;
    }
    // Calls that need the seller's session; an expired session is its own, clear error.
    async function authed(action, token, extra) {
      if (!token) throw fail("auth", "Not signed in to Mwakete.");
      const data = await post({ action, token, ...(extra || {}) });
      if (data.ok === false) {
        const msg = String(data.error || "");
        if (/session|sign in|log ?in|expired|unauthor/i.test(msg))
          throw fail(
            "auth",
            "Your Mwakete sign-in has expired. Sign in again.",
          );
        throw fail("rejected", msg || "Mwakete refused the request.");
      }
      return data;
    }
    const signedIn = (d) => ({
      token: String(d.token),
      owner: d.owner || null,
    });

    return {
      configured: true,

      // Step 1 and 2 of Mwakete sign-in: the shopper account, then the store that account owns.
      // The shopper token is used once and thrown away; the password is never kept.
      async signIn(email, password) {
        if (!email || !password)
          throw fail("input", "Enter your Mwakete email and password.");
        const a = await post({
          action: "customerPasswordLogin",
          email: String(email),
          password: String(password),
          sharedDevice: true,
        });
        if (a.ok === false || !a.token)
          throw fail(
            "rejected",
            String(a.error || "Email or password is incorrect."),
          );
        const b = await post({
          action: "ownerFromCustomer",
          customerToken: a.token,
        });
        if (b.ok === false)
          throw fail(
            "rejected",
            String(b.error || "This account cannot open a store."),
          );
        if (b.noStore)
          throw fail(
            "no_store",
            "This Mwakete account does not have a store yet.",
          );
        if (b.twoFactorRequired && b.pendingToken)
          return { twoFactor: true, pendingToken: String(b.pendingToken) };
        if (!b.token)
          throw fail(
            "bad_answer",
            "Mwakete gave an answer this POS cannot read.",
          );
        return signedIn(b);
      },
      async verifyCode(pendingToken, code) {
        const d = await post({
          action: "verifyLoginCode",
          pendingToken,
          code: String(code || "").trim(),
        });
        if (d.ok === false || !d.token)
          throw fail("rejected", String(d.error || "That code is not right."));
        return signedIn(d);
      },
      async signOut(token) {
        try {
          if (token) await post({ action: "logoutOwner", token });
        } catch {
          /* the app forgets the token either way */
        }
        return { connected: false };
      },

      // Read-only: the seller's own products with their variants (SKU, price, stock).
      async listProducts(token) {
        const out = [];
        for (let page = 0; page < MAX_PAGES; page++) {
          const d = await authed("listOwnerProducts", token, {
            limit: PAGE,
            offset: page * PAGE,
          });
          out.push(...(Array.isArray(d.products) ? d.products : []));
          if (!d.hasMore) break;
        }
        return out;
      },
      // Read-only: marketplace orders, reduced to what a till needs (no customer name, phone, email or address).
      async listOrders(token) {
        const d = await authed("listOwnerOrders", token, {
          limit: PAGE,
          offset: 0,
        });
        return (Array.isArray(d.orders) ? d.orders : []).map((o) =>
          MwaketeCore.publicOrder(o),
        );
      },

      // Signed sales / returns. `conn` = {connectionId, secret}. Returns {state, message} from MwaketeCore.classify.
      async push(conn, event, now, subtle) {
        if (!conn || !conn.connectionId || !conn.secret)
          throw fail(
            "config",
            "Enter the connection ID and secret from Mwakete first.",
          );
        const body = await MwaketeCore.envelope(conn, event, now, subtle);
        const answer = await post(body);
        return MwaketeCore.classify(answer);
      },
      async ping(conn, now, subtle) {
        const r = await this.push(conn, { type: "ping" }, now, subtle);
        return r;
      },
    };
  }

  return { create, URL_RE: URL_RE };
})();
if (typeof module !== "undefined") module.exports = MwaketeIntegration;
