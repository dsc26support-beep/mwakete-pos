/* PageLinks: in helper texts and guides, the name of another page is a link to it.
 * The texts stay plain sentences. find() decides which words are the name of a page, and the browser part turns them into
 * links wherever such a text appears, also when the app writes a new one. */
const PageLinks = (() => {
  // A page name is often an ordinary word too ("Stock is counted..."), so these need a word before them that says "go there".
  const LEAD =
    "\\b(?:[Ii]n|[Oo]pen|[Oo]n|[Ss]ee|[Uu]nder|[Tt]o|[Ff]rom|[Tt]ap|then|and|or|[Uu]se)\\s+(?:the\\s+)?|, ";
  const plain = (name) => new RegExp("()(" + name + ")(?![\\w-])", "g");
  const led = (name) =>
    new RegExp(
      "(^|" +
        LEAD +
        ")(" +
        name +
        ")(?= (?:tab|screen|page)\\b)" +
        "|(" +
        LEAD +
        ")(" +
        name +
        ")(?![\\w-]| [A-Z&]| tabs)",
      "g",
    );
  /* to: "view:<data-view>", "setup:<section id>" or an https address. The first rules win where two overlap. */
  const RULES = [
    [
      "https://mwakete.com/owner/integrations.html",
      plain("POS & Integrations"),
    ],
    ["setup:advancedPanel", plain("Advanced: Google connection")],
    ["setup:supportPanel", plain("Diagnostics for support")],
    ["setup:securityPanel", plain("This device and screen lock")],
    ["setup:auditPanel", plain("Activity log")],
    ["setup:syncPanel", plain("Sync history")],
    ["setup:printerPanel", plain("Receipt printer")],
    ["setup:installPanel", plain("Install the app(?= in Business setup)")],
    ["setup:storePanel", led("Your store")],
    ["setup:tierPanel", plain("Business type")],
    ["setup:mwaketePanel", led("Mwakete store")],
    ["setup:mwaketePanel", plain("your Mwakete store")],
    ["setup:cloudPanel", plain("Cloud account|(?:a|your) cloud account")],
    ["setup:backupPanel", led("Backup")],
    ["setup:taxPanel", led("TAX")],
    ["view:sale", plain("Quick sale")],
    ["view:sales", plain("Sales history")],
    ["view:pricelists", plain("Price lists")],
    ["view:products", led("Products")],
    ["view:customers", led("Customers")],
    ["view:accounts", led("Accounts")],
    ["view:reports", led("Reports")],
    ["view:register", led("Register")],
    ["view:quotes", led("Quotes")],
    ["view:stock", led("Stock")],
    ["view:purchasing", led("Purchasing")],
    ["view:help", led("Help & guides|Help")],
    ["view:setup", plain("Business setup")],
    ["https://mwakete.com/privacy.html", plain("mwakete\\.com/privacy\\.html")],
    ["https://mwakete.com/terms.html", plain("mwakete\\.com/terms\\.html")],
    // Not an email address, and not "mwakete.com's".
    ["https://mwakete.com", /(^|[\s(“"])(mwakete\.com)(?!['’\w/])/gi],
  ];
  const SENTENCE = /[^.!?]+(?:[.!?](?!\s|$)[^.!?]*)*[.!?]*\s*/g;

  /* The page names in a text: [{start, end, to}]. In each sentence a page is linked once, and "Business setup" is not
   * linked when one of its sections is. here: the places the reader is at already; no link to those. */
  function find(text, here = []) {
    const out = [];
    for (const m of String(text).matchAll(SENTENCE)) {
      const hits = [];
      for (const [to, re] of RULES) {
        if (here.includes(to) || hits.some((h) => h.to === to)) continue;
        for (const w of m[0].matchAll(re)) {
          const lead = w[1] ?? w[3] ?? "";
          const name = w[2] ?? w[4];
          const start = w.index + lead.length;
          const end = start + name.length;
          if (hits.some((h) => start < h.end && end > h.start)) continue;
          hits.push({ start, end, to });
          break;
        }
      }
      const section = hits.some((h) => h.to.startsWith("setup:"));
      const deep = hits.some((h) => h.to.startsWith("https://mwakete.com/"));
      for (const h of hits)
        if (
          !(section && h.to === "view:setup") &&
          !(deep && h.to === "https://mwakete.com")
        )
          out.push({
            start: h.start + m.index,
            end: h.end + m.index,
            to: h.to,
          });
    }
    return out.sort((a, b) => a.start - b.start);
  }

  /* ----- browser glue ----- */
  const $ = (id) => document.getElementById(id);
  // Helper texts, messages and guide steps. Not buttons, form labels or dialogs: a link there would get in the way.
  const TEXTS =
    ".hint,.muted,.empty,.notice p,.steps li,#syncDetail,#officialLinks small";
  const SKIP = "a,button,label,summary,select,.modal";
  const tabOf = (view) =>
    document.querySelector('.tab[data-view="' + view + '"]');

  function placesOf(el) {
    const here = [];
    const view = el.closest('[id^="view-"]');
    if (view) here.push("view:" + view.id.slice(5));
    const section = el.closest("details.setup-sec");
    if (section) here.push("setup:" + section.id);
    return here;
  }
  function anchor(to) {
    const a = document.createElement("a");
    a.className = "page-link";
    if (to.startsWith("https:")) {
      a.href = to;
      a.target = "_blank"; // the POS and an unfinished sale stay open
      a.rel = "noopener noreferrer";
    } else {
      a.href = "#";
      a.dataset.go = to;
    }
    return a;
  }
  /* Wraps the page names in one text. Doing it twice changes nothing. */
  function decorate(el) {
    if (el.closest(SKIP)) return;
    const nodes = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let at = 0;
    while (walk.nextNode()) {
      const n = walk.currentNode;
      nodes.push({ n, from: at, to: (at += n.data.length) });
    }
    for (const h of find(el.textContent, placesOf(el)).reverse()) {
      const t = nodes.find((x) => h.start >= x.from && h.end <= x.to);
      if (!t || t.n.parentElement.closest(SKIP)) continue;
      const word = t.n.splitText(h.start - t.from);
      word.splitText(h.end - h.start);
      const a = anchor(h.to);
      word.replaceWith(a);
      a.append(word);
    }
  }
  function decorateIn(root) {
    if (root.nodeType !== 1) root = root.parentElement;
    if (!root || !root.isConnected) return;
    const own = root.closest(TEXTS);
    if (own) decorate(own);
    root.querySelectorAll(TEXTS).forEach(decorate);
  }

  const names = (list) => list.join(" and ");
  /* Opens a page, or says why this till does not have it. */
  function go(to) {
    const [kind, id] = to.split(":");
    const target = kind === "view" ? tabOf(id) : $(id);
    if (!target) return;
    const title = (
      kind === "view" ? target : target.querySelector("h2")
    ).textContent.trim();
    document.body.classList.remove("cart-open", "more-open");
    if (target.classList.contains("role-hidden"))
      return toast(
        target.hasAttribute("data-settings")
          ? "Only the owner or a manager can open " + title + "."
          : "Only the business owner can open " + title + ".",
      );
    if (target.classList.contains("hidden")) {
      const has = Object.values(TierCore.TIERS)
        .filter((t) => t.features.includes(target.dataset.feature))
        .map((t) => t.title);
      SetupUI.open("tierPanel");
      return toast(
        title + " is in " + names(has) + ". You can change that here.",
      );
    }
    if (kind === "setup" && getComputedStyle(target).display === "none")
      return toast(
        "On a phone or tablet, use the App Install tab at the edge of the screen.",
      );
    if (kind === "setup") return SetupUI.open(id);
    target.click();
    window.scrollTo(0, 0);
  }

  let readAt = 0; // how far down the guide the reader was
  function init() {
    const main = document.querySelector("main");
    decorateIn(main);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "characterData") decorateIn(m.target);
        else if (m.addedNodes.length) decorateIn(m.target);
      }
    }).observe(main, { childList: true, characterData: true, subtree: true });
    document.addEventListener("click", (e) => {
      const a = e.target.closest && e.target.closest("a.page-link[data-go]");
      if (a) {
        e.preventDefault();
        const guide = a.closest(".guide-detail");
        if (guide) {
          readAt = window.scrollY;
          $("backToGuideName").textContent =
            guide.querySelector("h3").textContent;
          $("backToGuide").classList.remove("hidden");
        }
        go(a.dataset.go);
      } else if (e.target.closest && e.target.closest('[data-view="help"]'))
        $("backToGuide").classList.add("hidden"); // the reader is back by another way
    });
    $("backToGuide").addEventListener("click", () => {
      tabOf("help").click(); // the guide is still open there
      window.scrollTo(0, readAt);
    });
  }

  return { find, init };
})();
if (typeof module !== "undefined") module.exports = PageLinks;
if (typeof window !== "undefined") window.PageLinks = PageLinks;
