/* "3 categories to check": products whose name fits another category better (owner, 1 Jan 2027).
 *
 * mwakete.com works it out when a product arrives there, and sends it with the stock round: { from, to, moved, no, nextAt }.
 * moved: it already stands under `to` online, because the name is clear. no: how often this shop said "Keep mine". After
 * each no it is asked again, 1 day, 3 days and 1 week later, with one more reason; then never. The answer goes up with the
 * next round and counts for all tills of the shop. Everybody sees the line; only who may change products can answer.
 * The reasons are true and stay so: no numbers we do not have, no pressure. */
const CategoryAskCore = (() => {
  /* What stands in each category: "beside hooks and nets". */
  const BESIDE = {
    food: "rice and tinned fish",
    fashion: "shirts and shoes",
    electronics: "phones and chargers",
    home: "pots and beds",
    building: "paint and nails",
    vehicles: "tyres and motorbikes",
    fishing: "hooks and nets",
    agriculture: "fruit and seeds",
    handicrafts: "mats and carvings",
    solar: "solar panels and lights",
  };
  const beside = (id) => BESIDE[id] || "other things";
  const LAST = 3; // the fourth time it is asked is the last

  /* The open questions of the store's items: one per listing, the newest state only. answered: {productId: answer} still to send. */
  function open(items, products, answered, now, same) {
    const seen = new Set();
    const out = [];
    for (const i of items || []) {
      const a = i && i.categoryAsk;
      const id = String((i && i.productId) || "");
      if (!a || !a.from || !a.to || seen.has(id)) continue;
      seen.add(id);
      if ((answered || {})[id] || a.no > LAST || now < (Number(a.nextAt) || 0))
        continue;
      const mine = (products || []).filter(
        (p) => p && !p.archived && String(p.mwaketeProductId || "") === id,
      );
      // Already changed on this till, or taken over from the store: nothing to ask here.
      if (mine.length && !mine.every((p) => same(p.category, a.to)))
        out.push({ id, name: i.name, ask: a, products: mine });
    }
    return out;
  }

  /* What to say, by how often it was refused. label(id) gives the category's name. */
  function words(q, label) {
    const { from, to, moved, no } = q.ask;
    const F = label(from);
    const T = label(to);
    const title = q.name + ": better under " + T + "?";
    if (!no) return { title, text: "" };
    if (no === 1)
      return {
        title,
        text:
          "Shoppers who want this open " +
          T +
          " first. " +
          F +
          " is where they look for " +
          beside(from) +
          ".",
      };
    if (no === 2)
      return {
        title,
        text: moved
          ? "On mwakete.com it is already under " +
            T +
            ", beside " +
            beside(to) +
            ". Change it here too, and your till, reports and store all say the same."
          : "On mwakete.com it stands under " +
            F +
            ", between " +
            beside(from) +
            ". Under " +
            T +
            " it would stand beside " +
            beside(to) +
            ".",
      };
    return {
      title,
      text:
        (moved
          ? "With two categories, your reports count this product under " +
            F +
            " while shoppers see it under " +
            T +
            ". One tap makes them equal."
          : "Your reports and your store both count this product under " +
            F +
            ". One tap moves it to " +
            T +
            ", here and online.") + " We won't ask again.",
    };
  }

  /* The category a linked product has on this till. The store may have corrected it: then the shop's own stays until the
   * shop says so. pending: an answer that is still to be sent. Returns the listing to compare with. */
  function forTill(listing, prev, pending, same) {
    const a = listing && listing.categoryAsk;
    if (!a) return listing;
    if (pending === "change") return { ...listing, category: a.to };
    if (a.moved && prev && same(prev.category, a.from))
      return { ...listing, category: a.from };
    return listing;
  }

  return { BESIDE, LAST, open, words, forTill };
})();

const CategoryAsk = (() => {
  const C = CategoryAskCore;
  const KEY = "categoryAnswers"; // { productId: "change" | "keep" }, until the store has them
  const $ = (id) => document.getElementById(id);
  const label = (id) =>
    (window.MarketplaceCategories && MarketplaceCategories.labelOf(id)) || id;
  const waiting = async () => (await POSDB.get("settings", KEY))?.value || {};
  let shown = false;
  let drawn = ""; // what stands there now

  /* For the round: what to send. */
  async function toSend() {
    return Object.entries(await waiting()).map(([productId, answer]) => ({
      productId,
      answer,
    }));
  }
  /* The store has these. An answer given meanwhile stays. */
  async function sent(list) {
    if (!list.length) return;
    const left = await waiting();
    for (const a of list)
      if (left[a.productId] === a.answer) delete left[a.productId];
    if (Object.keys(left).length)
      await POSDB.put("settings", { key: KEY, value: left });
    else await POSDB.remove("settings", KEY);
  }

  async function questions() {
    return C.open(
      StockLink.items(),
      await POSDB.all("products"),
      await waiting(), Date.now(), MwaketeIntegration.sameCategory);
  }

  async function answer(list, what) {
    if (!StaffRights.can("catalogue")) return;
    const all = await waiting();
    for (const q of list) all[q.id] = what;
    await POSDB.put("settings", { key: KEY, value: all });
    if (what === "change") {
      for (const q of list)
        for (const p of q.products)
          await POSDB.update("products", p.id, (cur) => ({
            ...cur,
            category: label(q.ask.to),
            updatedAt: Date.now(),
          }));
      if (window.Audit)
        Audit.log(
          "product-edit",
          "Category changed: " +
            list
              .slice(0, 5)
              .map((q) => q.name + " to " + label(q.ask.to))
              .join(", ") +
            (list.length > 5 ? " and " + (list.length - 5) + " more" : ""),
        );
      if (typeof refreshProducts === "function") await refreshProducts();
      if (window.CatalogueUI && CatalogueUI.render) await CatalogueUI.render();
      toast(
        list.length === 1
          ? list[0].name + " is now under " + label(list[0].ask.to) + "."
          : list.length + " categories changed.",
      );
    }
    await render();
    StockLink.soon();
  }

  async function render() {
    const box = $("catAsk");
    if (!box) return;
    const list = await questions();
    box.classList.toggle("hidden", !list.length);
    if (!list.length) {
      shown = false;
      drawn = "";
      return;
    }
    const may = StaffRights.can("catalogue");
    // The round draws every few seconds: a button must not change under a finger, nor lose the keyboard.
    const mark = JSON.stringify([shown, may, list.map((q) => [q.id, q.name, q.ask])]);
    if (mark === drawn) return;
    drawn = mark;
    const head = $("catAskOpen");
    head.textContent =
      list.length === 1
        ? "1 category to check"
        : list.length + " categories to check";
    head.setAttribute("aria-expanded", String(shown));
    const body = $("catAskList");
    body.classList.toggle("hidden", !shown);
    if (!shown) return;
    const button = (words, cls, run, name) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "button " + cls;
      b.textContent = words;
      if (name) b.setAttribute("aria-label", words + ": " + name);
      b.addEventListener("click", async () => {
        for (const x of body.querySelectorAll("button")) x.disabled = true;
        await run();
      });
      return b;
    };
    const rows = list.map((q) => {
      const li = document.createElement("li");
      const say = C.words(q, label);
      const text = document.createElement("div");
      const strong = document.createElement("strong");
      strong.textContent = say.title;
      text.append(strong);
      const more = document.createElement("span");
      more.textContent = say.text || "Now under " + label(q.ask.from) + ".";
      text.append(more);
      li.append(text);
      if (may) {
        const two = document.createElement("div");
        two.className = "cat-ask-two";
        two.append(
          button("Change it", "primary", () => answer([q], "change"), q.name),
          button("Keep mine", "secondary", () => answer([q], "keep"), q.name),
        );
        li.append(two);
      }
      return li;
    });
    const ul = document.createElement("ul");
    ul.append(...rows);
    const end = [];
    if (!may) {
      const p = document.createElement("p");
      p.className = "hint";
      p.textContent = "Tell the owner or a manager: they can change it.";
      end.push(p);
    } else if (list.length > 1)
      end.push(
        button("Change all " + list.length, "secondary", () =>
          answer(list, "change"),
        ),
      );
    body.replaceChildren(ul, ...end);
  }

  function init() {
    if (!$("catAskOpen")) return;
    $("catAskOpen").addEventListener("click", () => {
      shown = !shown;
      render();
    });
  }

  return { init, render, toSend, sent, waiting };
})();
if (typeof window !== "undefined") window.CategoryAsk = CategoryAsk;
if (typeof module !== "undefined") module.exports = CategoryAskCore;
