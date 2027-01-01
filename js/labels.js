/* Barcode labels (owner request, 1 Jan 2027; Wholesale only): tick products, choose how many, print on A4 label sheets or
 * on a small label printer. Printing goes through the browser, so any printer that the device knows will do.
 *
 * The code is Code 128: it holds barcodes of any length and the shop's own MW- codes, and every scanner reads it.
 * LabelCore is pure (unit-tested in Node). */
const LabelCore = (() => {
  // Bar and space widths of the 107 symbols of Code 128 (ISO/IEC 15417), by value.
  const BARS =
    "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112".split(
      " ",
    );
  const START_B = 104,
    START_C = 105,
    TO_B = 100,
    STOP = 106;
  const QUIET = 10; // empty space on both sides, in widths of the thinnest bar

  /* The symbols of a code, or null when it cannot be a barcode (only plain printable characters). */
  function symbols(text) {
    const t = String(text || "");
    if (!/^[\x20-\x7e]{1,80}$/.test(t)) return null;
    const v = [];
    if (/^\d{4,}$/.test(t)) {
      // Digits go two by two, which makes the barcode much shorter.
      v.push(START_C);
      let i = 0;
      for (; i + 1 < t.length; i += 2) v.push(Number(t.slice(i, i + 2)));
      if (i < t.length) v.push(TO_B, t.charCodeAt(i) - 32);
    } else {
      v.push(START_B);
      for (const c of t) v.push(c.charCodeAt(0) - 32);
    }
    v.push(v.reduce((sum, x, i) => sum + x * (i || 1), 0) % 103, STOP);
    return v;
  }
  /* { width, path }: a drawing one high and as many wide as there are thin bars, the empty sides included. */
  function barcode(text) {
    const v = symbols(text);
    if (!v) return null;
    let x = QUIET,
      path = "";
    for (const s of v)
      [...BARS[s]].forEach((w, i) => {
        if (i % 2 === 0) path += `M${x} 0h${w}v1h-${w}z`;
        x += Number(w);
      });
    return { width: x + QUIET, path };
  }

  // Millimetres. `columns` and `rows`: a sheet with several labels.
  const PAPER = {
    a4: {
      title: "A4 sheet, 24 labels (70 × 37 mm)",
      w: 70,
      h: 37,
      columns: 3,
      rows: 8,
    },
    "40x30": { title: "Label printer, 40 × 30 mm", w: 40, h: 30 },
    "50x30": { title: "Label printer, 50 × 30 mm", w: 50, h: 30 },
    "58x40": { title: "Label printer, 58 × 40 mm", w: 58, h: 40 },
  };
  // A label printer has dots of 0.125 mm: bars of whole dots stay sharp. Thinner than 0.19 mm, cheap scanners miss it.
  const BAR = [0.375, 0.25, 0.1875];
  const EDGE = 2; // kept free at the left and right
  /* Width in mm of the barcode on this paper, or 0 when the code is too long for it. */
  function barcodeWidth(code, paper) {
    const b = barcode(code);
    if (!b) return 0;
    const bar = BAR.find((n) => n * b.width <= paper.w - 2 * (paper.rows ? 5 : EDGE));
    return bar ? bar * b.width : 0;
  }

  /* One line per thing that can have a label: the product, then each of its packs. */
  function lines(products, { price, packs = true }) {
    const out = [];
    for (const p of products) {
      out.push({
        id: p.id,
        name: p.name,
        size: p.unit && p.unit !== "each" ? "per " + p.unit : "",
        code: p.sku || p.barcode || "",
        price: price(p, null),
        qty: 1,
      });
      for (const k of packs ? p.packs || [] : [])
        out.push({
          id: p.id,
          pack: k.id,
          name: p.name,
          size: k.name + " × " + k.units,
          code: k.sku || "",
          price: price(p, k),
          qty: 0,
        });
    }
    return out;
  }

  const MAX = 1200; // 50 sheets
  /* A whole number of labels, 0 to 999. */
  const count = (raw) =>
    Math.min(999, Math.max(0, Math.floor(Number(raw) || 0)));

  /* The labels in order, page by page. `first`: the first free label on a sheet that was used before (1 = a new sheet). */
  function pages(list, paper, first = 1) {
    const size = (paper.columns || 1) * (paper.rows || 1);
    const all = Array(
      size > 1 ? Math.min(size, Math.max(1, first)) - 1 : 0,
    ).fill(null);
    for (const l of list) for (let i = 0; i < l.qty; i++) all.push(l);
    const out = [];
    for (let i = 0; i < all.length; i += size) out.push(all.slice(i, i + size));
    return out.filter((p) => p.some(Boolean));
  }
  const total = (list) => list.reduce((n, l) => n + l.qty, 0);

  /* Why this cannot be printed; "" when it can. */
  function problem(list, paper) {
    const n = total(list);
    if (!n) return "Choose how many labels you want.";
    if (n > MAX) return `At most ${MAX} labels at a time.`;
    const wanted = list.filter((l) => l.qty);
    const none = wanted.filter((l) => !l.code);
    if (none.length)
      return none.length === 1
        ? `"${none[0].name}${none[0].size ? " " + none[0].size : ""}" has no code yet.`
        : none.length + " of these have no code yet.";
    const long = wanted.find((l) => !barcodeWidth(l.code, paper));
    return long
      ? `The code ${long.code} (${long.name}) does not fit on this label. Choose a larger one.`
      : "";
  }

  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  function html(l, paper, shop) {
    if (!l) return '<div class="label"></div>';
    const b = barcode(l.code);
    const w = barcodeWidth(l.code, paper);
    return (
      `<div class="label">${shop ? `<small class="label-shop">${esc(shop)}</small>` : ""}<strong class="label-name">${esc(l.name)}</strong>` +
      `<span class="label-price"><b>$${Number(l.price || 0).toFixed(2)}</b>${l.size ? `<span>${esc(l.size)}</span>` : ""}</span>` +
      (w
        ? `<svg class="label-bars" viewBox="0 0 ${b.width} 1" preserveAspectRatio="none" shape-rendering="crispEdges" style="width:${w}mm" aria-hidden="true"><path d="${b.path}"/></svg><span class="label-code">${esc(l.code)}</span>`
        : "") +
      "</div>"
    );
  }
  /* Everything that goes to the printer, and the page size that goes with it. */
  function print(list, paperId, { shop, first }) {
    const paper = PAPER[paperId];
    return {
      html: pages(list, paper, first)
        .map(
          (p) =>
            `<div class="label-page label-${paperId}">${p.map((l) => html(l, paper, shop)).join("")}</div>`,
        )
        .join(""),
      page: `@page{size:${paper.rows ? "A4 portrait" : `${paper.w}mm ${paper.h}mm`};margin:0}`,
    };
  }

  return {
    PAPER,
    MAX,
    symbols,
    barcode,
    barcodeWidth,
    lines,
    count,
    pages,
    total,
    problem,
    html,
    print,
    esc,
  };
})();

const LabelsUI = (() => {
  const C = LabelCore,
    $ = (id) => document.getElementById(id);
  let list = [];
  let shop = "";

  const paperId = () => $("labelPaper").value;
  const key = (l) => l.id + (l.pack ? ":" + l.pack : "");

  async function fill(ids) {
    const old = new Map(list.map((l) => [key(l), l.qty]));
    const all = await POSDB.all("products");
    list = C.lines(
      all
        .filter((p) => ids.includes(p.id))
        .sort((a, b) => a.name.localeCompare(b.name)),
      { price: (p, k) => WholesaleCore.resolvePrice(p, "", k).price },
    );
    for (const l of list) if (old.has(key(l))) l.qty = old.get(key(l));
  }

  function rows() {
    $("labelRows").innerHTML = list
      .map(
        (l, i) =>
          `<div class="label-row"><span><strong>${C.esc(l.name)}</strong><small>${C.esc([l.size, l.code || "No code yet"].filter(Boolean).join(" · "))}</small></span><input type="number" inputmode="numeric" min="0" max="999" step="1" value="${l.qty}" data-label-qty="${i}" aria-label="${C.esc(`Number of labels: ${l.name} ${l.size}`.trim())}"></div>`,
      )
      .join("");
  }
  function status() {
    const paper = C.PAPER[paperId()];
    const first = C.count($("labelFirst").value) || 1;
    const no = C.problem(list, paper);
    const n = C.total(list);
    const sheets = paper.rows && !no ? C.pages(list, paper, first).length : 0;
    $("labelStatus").textContent =
      no ||
      n +
        (n === 1 ? " label" : " labels") +
        (sheets ? `, ${sheets} ${sheets === 1 ? "sheet" : "sheets"}` : "");
    $("labelPrint").disabled = !!no;
    $("labelCodes").classList.toggle(
      "hidden",
      !list.some((l) => l.qty && !l.code),
    );
    $("labelFirstBox").classList.toggle("hidden", !paper.rows);
    const show = list.find((l) => l.qty && l.code) || list.find((l) => l.code);
    $("labelPreview").innerHTML = show
      ? `<div class="label-page label-${paperId()} label-one">${C.html(show, paper, shop)}</div>`
      : "";
  }

  async function open(ids) {
    if (!ids.length)
      return toast(
        "Tick the products in the list first, then tap Print labels.",
      );
    list = [];
    await fill(ids);
    const val = async (k) => (await POSDB.get("settings", k))?.value;
    shop = (await val("businessName")) || "";
    const paper = await val("labelPaper");
    $("labelPaper").value = C.PAPER[paper] ? paper : "a4";
    $("labelFirst").value = 1;
    $("labelAll").value = "";
    rows();
    status();
    $("labelPanel").classList.remove("hidden");
    $("labelAll").focus();
  }

  /* An internal SKU for the products and packs on the list that have no code. A carton needs one of its own: with the code
   * of the product, the till would sell a single piece. */
  async function giveCodes() {
    const todo = list.filter((l) => l.qty && !l.code);
    const known = await POSDB.all("products");
    for (const l of todo) {
      const sku = ScanCore.newSku(known);
      known.push({ id: "new", sku });
      await POSDB.update("products", l.id, (cur) => {
        const next = { ...cur, updatedAt: Date.now() };
        if (!l.pack) return cur.sku || cur.barcode ? null : { ...next, sku };
        return {
          ...next,
          packs: (cur.packs || []).map((k) =>
            k.id === l.pack && !k.sku ? { ...k, sku } : k,
          ),
        };
      });
    }
    await fill([...new Set(list.map((l) => l.id))]);
    await refresh();
    rows();
    status();
    toast(
      todo.length === 1
        ? "1 internal code made."
        : todo.length + " internal codes made.",
    );
  }

  async function print() {
    const paper = C.PAPER[paperId()];
    if (C.problem(list, paper)) return status();
    await POSDB.put("settings", { key: "labelPaper", value: paperId() });
    const out = C.print(list, paperId(), {
      shop,
      first: C.count($("labelFirst").value) || 1,
    });
    $("labelSheet").innerHTML = out.html;
    $("labelPage").textContent = out.page;
    document.body.classList.add("print-labels");
    // Cleared at the next touch, not when the print window "closes": Android says that while it still draws the pages.
    const clear = () => {
      document.body.classList.remove("print-labels");
      $("labelSheet").innerHTML = "";
      $("labelPage").textContent = "";
      for (const e of ["pointerdown", "keydown"])
        removeEventListener(e, clear, true);
    };
    for (const e of ["pointerdown", "keydown"])
      addEventListener(e, clear, true);
    window.print();
  }

  function init() {
    if (!$("labelPanel")) return;
    $("labelPaper").innerHTML = Object.entries(C.PAPER)
      .map(([id, p]) => `<option value="${id}">${p.title}</option>`)
      .join("");
    $("labelsOpen").addEventListener("click", () =>
      open(CatalogueUI.picked()).catch((e) => toast(e.message)),
    );
    $("labelClose").addEventListener("click", () =>
      $("labelPanel").classList.add("hidden"),
    );
    $("labelRows").addEventListener("input", (e) => {
      const i = e.target.dataset.labelQty;
      if (i === undefined) return;
      list[i].qty = C.count(e.target.value);
      status();
    });
    // For the products; a carton gets its number by hand.
    $("labelAll").addEventListener("input", (e) => {
      for (const l of list) if (!l.pack) l.qty = C.count(e.target.value);
      rows();
      status();
    });
    $("labelPaper").addEventListener("change", status);
    $("labelFirst").addEventListener("input", status);
    $("labelCodes").addEventListener("click", () =>
      giveCodes().catch((e) => toast(e.message)),
    );
    $("labelForm").addEventListener("submit", (e) => {
      e.preventDefault();
      print().catch((err) => toast(err.message));
    });
  }
  return { init, open };
})();
if (typeof window !== "undefined") window.LabelsUI = LabelsUI;
if (typeof module !== "undefined") module.exports = LabelCore;
