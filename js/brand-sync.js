/* BrandSyncCore — pure helpers for keeping the store name and logo in step with mwakete.com. No DOM, no network.
 * Unit tested in Node. The rule: whichever side was changed LAST wins; where nothing has been changed yet
 * (the first time the two are linked) the name and logo on mwakete.com are used.
 * Proof of who is calling: the seller's own POS connection (Connection ID + Secret from mwakete.com ▸
 * POS & Integrations) and an HMAC-SHA256 signature over "connectionId.timestamp.payload". */
(function (root) {
  // The public web address of the mwakete.com backend (the same one mwakete.com itself uses). Not a secret.
  const DEFAULT_URL =
    "https://script.google.com/macros/s/AKfycby70Y4gCJtA5g2-4hKjdKoAxSJG22T0Tm_9bgup4fmPyid8YVdoYr23BbkB6Nh-kaSn/exec";
  const NAME_MAX = 22; // mwakete.com store names are at most 22 characters
  const MAX_SYNC_LOGO = 190000; // characters of data URL we are willing to send

  const codePoints = (s) => Array.from(String(s == null ? "" : s)).length;

  /* The web address must be an Apps Script web app on script.google.com, nothing else: the secret is signed, never sent,
   * but the logo and name still must only ever go to Google's Apps Script host. */
  function validUrl(u) {
    let x;
    try {
      x = new URL(String(u));
    } catch (e) {
      return false;
    }
    return (
      x.protocol === "https:" &&
      x.hostname === "script.google.com" &&
      !x.port &&
      !x.username &&
      !x.password &&
      !x.search &&
      !x.hash &&
      /^\/macros\/s\/[A-Za-z0-9_-]{10,200}\/exec$/.test(x.pathname)
    );
  }

  /* input: {connectionId, secret, url}. Returns {ok:true, value} or {ok:false, error}. */
  function validateLink(input) {
    const i = input || {};
    const connectionId = String(
      i.connectionId == null ? "" : i.connectionId,
    ).trim();
    const secret = String(i.secret == null ? "" : i.secret).trim();
    const url = String(
      i.url == null || String(i.url).trim() === "" ? DEFAULT_URL : i.url,
    ).trim();
    if (!/^[A-Za-z0-9_-]{4,60}$/.test(connectionId))
      return {
        ok: false,
        error: "Paste the Connection ID from mwakete.com exactly as shown.",
      };
    // A till linked with a code has its own key, which the browser will not hand out again.
    const key = i.key && i.key.type === "secret" ? i.key : null;
    if (!key && !/^[A-Za-z0-9_-]{16,128}$/.test(secret))
      return {
        ok: false,
        error: "Paste the Secret from mwakete.com exactly as shown.",
      };
    if (!validUrl(url))
      return {
        ok: false,
        error: "That mwakete.com address is not right. Leave it as it was.",
      };
    return {
      ok: true,
      value: key ? { connectionId, key, url } : { connectionId, secret, url },
    };
  }

  const signedText = (connectionId, timestamp, payloadText) =>
    connectionId + "." + timestamp + "." + payloadText;

  /* The secret as a key that can sign but can never be read back, copied or exported. */
  function lockKey(subtle, secret) {
    return subtle.importKey(
      "raw",
      new TextEncoder().encode(String(secret)),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
  }
  /* A code as typed: 8 letters and digits, any case, spaces and dashes ignored. "" when it cannot be one. */
  function cleanCode(raw) {
    const c = String(raw == null ? "" : raw)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    return c.length === 8 ? c : "";
  }

  /* subtle: crypto.subtle. secret: the text, or a key from lockKey. Returns lowercase hex. */
  async function sign(subtle, secret, text) {
    const enc = new TextEncoder();
    const key =
      typeof secret === "string" ? await lockKey(subtle, secret) : secret;
    const sig = await subtle.sign("HMAC", key, enc.encode(String(text)));
    return Array.from(new Uint8Array(sig))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  /* local: {name, nameAt, logo, logoAt}; meta: {logoSentAt}.
   * Returns {payload, nameOmitted, notes}. The logo is sent only when it changed here since the store last had it. */
  function buildPayload(local, meta) {
    const l = local || {};
    const m = meta || {};
    const notes = [];
    const payload = {
      type: "brand",
      logoAt: Number(l.logoAt) || 0,
      // On the first link we say "treat me as empty": mwakete.com's own logo is then used if it has one,
      // and ours fills in if it has none.
      hasLogo: m.fresh ? false : !!l.logo,
      wantLogo: true,
    };
    let nameOmitted = false;
    if (l.name) {
      if (codePoints(l.name) > NAME_MAX) {
        nameOmitted = true;
        notes.push(
          "Your store name is longer than mwakete.com allows (" +
            NAME_MAX +
            " letters), so it is not copied there.",
        );
      } else {
        payload.name = l.name;
        payload.nameAt = Number(l.nameAt) || 0;
      }
    }
    if ((Number(l.logoAt) || 0) > (Number(m.logoSentAt) || 0) || (m.fresh && l.logo)) {
      if (!l.logo) payload.logo = "";
      else if (l.logo.length <= MAX_SYNC_LOGO) payload.logo = l.logo;
      else
        notes.push(
          "Your logo is too large to copy to mwakete.com. Choose a simpler picture.",
        );
    }
    return { payload, nameOmitted, notes };
  }

  /* What to do with mwakete.com's reply. res: the reply; sent: {name, nameAt, logoAt, nameOmitted};
   * now: the current local {name, nameAt, logoAt} (it may have changed while we waited: then we leave that part for the next round).
   * Returns {setName (string|null), setLogo (string|undefined; "" = remove), meta (changes), notes}. */
  function plan(res, sent, now) {
    const out = { setName: null, setLogo: undefined, meta: { fresh: false }, notes: [] };
    const r = res || {};
    const nameStill =
      (now.name || "") === (sent.name || "") &&
      (Number(now.nameAt) || 0) === (Number(sent.nameAt) || 0);
    const logoStill = (Number(now.logoAt) || 0) === (Number(sent.logoAt) || 0);
    const rNameAt = Number(r.nameAt) || 0;
    const sNameAt = Number(sent.nameAt) || 0;
    if (r.nameRejected) {
      out.notes.push(
        "mwakete.com could not use your store name: " + String(r.nameRejected),
      );
    } else if (typeof r.name === "string" && r.name && nameStill) {
      if (r.name === (sent.name || "")) {
        if (rNameAt > sNameAt) out.meta.nameAt = rNameAt;
      } else if (
        rNameAt > sNameAt ||
        (rNameAt === sNameAt && !sent.nameOmitted)
      ) {
        out.setName = r.name;
        out.meta.nameAt = rNameAt;
      }
    }
    const applied = r.applied || {};
    const rLogoAt = Number(r.logoAt) || 0;
    if (applied.logo) {
      if (logoStill) {
        out.meta.logoSentAt = rLogoAt;
        out.meta.logoAt = rLogoAt;
      }
    } else if (r.logoRejected) {
      if (logoStill) out.meta.logoSentAt = Number(sent.logoAt) || 0; // do not send the same bad picture every minute
      out.notes.push(
        "mwakete.com could not use your logo: " + String(r.logoRejected),
      );
    } else if (typeof r.logo === "string" && logoStill) {
      out.setLogo = r.logo;
      out.meta.logoAt = rLogoAt;
      out.meta.logoSentAt = rLogoAt;
    } else if (r.logoNote) {
      out.notes.push(String(r.logoNote));
    }
    return out;
  }

  /* Plain-language message for an error reply from mwakete.com. */
  function errorText(res, paired) {
    const code = res && res.code;
    if (code === "invalid_signature" && paired)
      return "This till was removed on mwakete.com. Unlink it here, then link it again with a new code.";
    if (code === "invalid_signature")
      return "mwakete.com did not accept this Connection ID and Secret. Check them, or make a new secret on mwakete.com.";
    if (code === "not_enabled" && res.scope === "store")
      return "Mwakete has switched off POS & Integrations for this store. Your till goes on selling. Ask Mwakete to switch it on again.";
    if (code === "not_enabled")
      return "POS & Integrations is not switched on for mwakete.com yet.";
    if (code === "stale_timestamp")
      return "The date or time on this device is wrong. Fix it, then try again.";
    if (code === "paused") return "This connection is paused on mwakete.com.";
    if (code === "rate_limited")
      return "Too many tries. Wait a minute and try again.";
    return (res && res.error) || "mwakete.com could not do that just now.";
  }

  /* "2 minutes ago" for the status line. */
  function ago(ms, now) {
    const s = Math.max(
      0,
      Math.round(((now || Date.now()) - Number(ms || 0)) / 1000),
    );
    if (!ms) return "not yet";
    if (s < 60) return "just now";
    const m = Math.round(s / 60);
    if (m < 60) return m + (m === 1 ? " minute ago" : " minutes ago");
    const h = Math.round(m / 60);
    if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
    const d = Math.round(h / 24);
    return d + (d === 1 ? " day ago" : " days ago");
  }

  const api = {
    DEFAULT_URL,
    NAME_MAX,
    MAX_SYNC_LOGO,
    validUrl,
    validateLink,
    signedText,
    sign,
    lockKey,
    cleanCode,
    buildPayload,
    plan,
    errorText,
    ago,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.BrandSyncCore = api;
})(typeof window !== "undefined" ? window : globalThis);
