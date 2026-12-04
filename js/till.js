/* TillCore — pure helpers for the compact till screen (no page, no storage).
 *  - categories(products): the left rail ("All products", each category with a count, "No category")
 *  - filter(products, {q, category}): what the product grid shows
 *  - cardHtml(product, {esc, money}): one product card (picture, or a coloured tile with the first letter)
 * Pictures are the small thumbnails kept on this device; only a short data:image (jpeg/png/webp) is ever used as a picture. */
const TillCore = (() => {
  const ALL = "__all__",
    NONE = "__none__";
  const MAX_IMAGE_CHARS = 20000; // same limit as the product editor
  const safeImage = (s) =>
    typeof s === "string" &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) &&
    s.length <= MAX_IMAGE_CHARS;

  const catKey = (c) =>
    String(c == null ? "" : c)
      .trim()
      .toLowerCase();
  const rank = (label) => {
    try {
      const C =
        typeof CategoryCore !== "undefined"
          ? CategoryCore
          : typeof require === "function"
            ? require("./categories.js")
            : null;
      return C ? C.rank(label) : 1000;
    } catch {
      return 1000;
    }
  };
  const visible = (products) =>
    (Array.isArray(products) ? products : []).filter((p) => p && !p.archived);

  // [{key, label, count}]: All first, then categories A to Z, then "No category" (only when some products have none
  // and there is at least one category, otherwise the rail would just repeat "All products").
  function categories(products) {
    const list = visible(products);
    const seen = new Map();
    let none = 0;
    for (const p of list) {
      const k = catKey(p.category);
      if (!k) none++;
      else if (seen.has(k)) seen.get(k).count++;
      else seen.set(k, { key: k, label: String(p.category).trim(), count: 1 });
    }
    // Mwakete's own categories keep Mwakete's order; anything typed earlier follows, A to Z.
    const named = [...seen.values()].sort(
      (a, b) =>
        rank(a.label) - rank(b.label) ||
        a.label.localeCompare(b.label, undefined, { sensitivity: "base" }),
    );
    const out = [
      { key: ALL, label: "All products", count: list.length },
      ...named,
    ];
    if (none && named.length)
      out.push({ key: NONE, label: "No category", count: none });
    return out;
  }

  // Same search as before (name, SKU, barcode, description), plus an optional category.
  function filter(products, opts = {}) {
    const q = String(opts.q || "")
      .toLowerCase()
      .trim();
    const cat = opts.category;
    return visible(products).filter((p) => {
      if (cat && cat !== ALL) {
        const k = catKey(p.category);
        if (cat === NONE ? k !== "" : k !== catKey(cat)) return false;
      }
      return (
        !q ||
        (
          p.name +
          " " +
          (p.sku || "") +
          " " +
          (p.barcode || "") +
          " " +
          (p.description || "")
        )
          .toLowerCase()
          .includes(q)
      );
    });
  }

  const initial = (name) =>
    ([...String(name == null ? "" : name).trim()][0] || "?").toUpperCase();
  // A steady soft colour per name, so the same product always gets the same tile. Dark text on a light tile.
  function tileColours(name) {
    let h = 5381;
    for (const ch of String(name == null ? "" : name))
      h = ((h << 5) + h + ch.codePointAt(0)) >>> 0;
    const hue = h % 360;
    return { bg: "hsl(" + hue + " 45% 88%)", fg: "hsl(" + hue + " 45% 26%)" };
  }

  // The price stays the FIRST <span> of the card: the wholesale screen rewrites it for the chosen price list.
  function cardHtml(p, { esc, money }) {
    const out = !(Number(p.stock) > 0);
    const media = safeImage(p.image)
      ? `<div class="pc-media"><img src="${p.image}" alt="" loading="lazy" decoding="async"></div>`
      : (() => {
          const c = tileColours(p.name);
          // <b>, not <span>: the price must stay the first <span> of the card (see above).
          return `<div class="pc-media pc-tile" style="background:${c.bg};color:${c.fg}" aria-hidden="true"><b class="pc-initial">${esc(initial(p.name))}</b></div>`;
        })();
    const stock = out
      ? '<span class="badge out">Out of stock</span>'
      : esc(p.stock) + " in stock";
    return (
      `<button class="product-card${out ? " is-out" : ""}" type="button" data-add="${esc(p.id)}">` +
      media +
      `<strong class="pc-name">${esc(p.name)}</strong><span class="pc-price">${money(p.price)}</span><small class="pc-stock">${stock}</small></button>`
    );
  }

  const api = {
    ALL,
    NONE,
    safeImage,
    categories,
    filter,
    initial,
    tileColours,
    cardHtml,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
