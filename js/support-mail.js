/* Writing to support. A plain email link does nothing on a device with no email app set up, and the page cannot tell.
 * So the person picks: their email app, Gmail in the browser, or copying the address. Nothing is sent by this app. */
const SupportMail = (() => {
  const BODY_MAX = 1500; // long links are cut off by some email apps

  /* "mailto:a@b.c?subject=..&body=.." -> {to, subject, body} */
  function parse(url) {
    const m = /^mailto:([^?]*)(?:\?(.*))?$/i.exec(String(url || ""));
    if (!m) return null;
    const part = (k) => {
      const hit = (m[2] || "").split("&").find((x) => x.startsWith(k + "="));
      return hit ? decodeURIComponent(hit.slice(k.length + 1)) : "";
    };
    return {
      to: decodeURIComponent(m[1]),
      subject: part("subject"),
      body: part("body"),
    };
  }
  function links({ to, subject = "", body = "" }) {
    const e = encodeURIComponent;
    // Array.from: never cut a character in half, encodeURIComponent would throw.
    const text = Array.from(body).slice(0, BODY_MAX).join("");
    const app = [subject && "subject=" + e(subject), text && "body=" + e(text)]
      .filter(Boolean)
      .join("&");
    return {
      app: "mailto:" + to + (app ? "?" + app : ""),
      gmail:
        "https://mail.google.com/mail/?view=cm&fs=1&to=" +
        e(to) +
        (subject ? "&su=" + e(subject) : "") +
        (text ? "&body=" + e(text) : ""),
    };
  }

  /* ----- browser glue ----- */
  const $ = (id) => document.getElementById(id);
  let message = null;
  async function copy(text, done) {
    try {
      await navigator.clipboard.writeText(text);
      $("mailState").textContent = done;
      $("mailState").classList.add("done"); // blue
    } catch (_) {
      $("mailState").classList.remove("done");
      $("mailState").textContent =
        "Copying is not allowed here. Select the text and copy it yourself.";
    }
  }
  function open(m) {
    message = typeof m === "string" ? parse(m) : m;
    if (!message || !message.to) return;
    const l = links(message);
    $("mailAddress").textContent = message.to;
    $("mailApp").href = l.app;
    $("mailGmail").href = l.gmail;
    $("mailCopyText").classList.toggle("hidden", !message.body);
    $("mailState").textContent = "";
    $("mailPanel").classList.remove("hidden");
  }
  const close = () => $("mailPanel").classList.add("hidden");
  function init() {
    if (!$("mailPanel")) return;
    // Every link to the support address asks first, wherever it is in the app.
    document.addEventListener("click", (e) => {
      const a = e.target.closest && e.target.closest('a[href^="mailto:"]');
      if (!a || a.closest("#mailPanel")) return;
      const m = parse(a.getAttribute("href"));
      if (!m || m.to !== GuidesCore.SUPPORT_EMAIL) return;
      e.preventDefault();
      open(m);
    });
    $("mailCopyAddress").addEventListener("click", () =>
      copy(message.to, "Address copied."),
    );
    $("mailCopyText").addEventListener("click", () =>
      copy(message.body, "Message copied. Paste it into your email."),
    );
    $("mailClose").addEventListener("click", close);
  }
  return { parse, links, open, init };
})();
if (typeof module !== "undefined") module.exports = SupportMail;
if (typeof window !== "undefined") window.SupportMail = SupportMail;
