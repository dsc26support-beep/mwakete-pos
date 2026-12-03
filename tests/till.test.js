// TillCore: categories, filtering and product cards for the compact till.
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../js/till.js");

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const money = (n) => Number(n || 0).toFixed(2);
const P = (id, name, over = {}) => ({
  id,
  name,
  price: 2.5,
  stock: 10,
  ...over,
});
const shop = [
  P("1", "Cola", { category: "Drinks", sku: "C1" }),
  P("2", "Orange juice", { category: "drinks", barcode: "9300" }),
  P("3", "Bread", { category: "Bakery", description: "Fresh loaf" }),
  P("4", "Pen"),
  P("5", "Old stock", { category: "Drinks", archived: true }),
];

test("categories: All first, each category once (any capitalisation) with a count, then No category", () => {
  const c = T.categories(shop);
  assert.deepEqual(
    c.map((x) => [x.key, x.label, x.count]),
    [
      [T.ALL, "All products", 4],
      ["bakery", "Bakery", 1],
      ["drinks", "Drinks", 2],
      [T.NONE, "No category", 1],
    ],
  );
});

test("categories: archived products are not counted; no categories means just All", () => {
  assert.equal(T.categories(shop).find((x) => x.key === "drinks").count, 2);
  assert.deepEqual(T.categories([P("1", "Pen"), P("2", "Ink")]), [
    { key: T.ALL, label: "All products", count: 2 },
  ]);
  assert.deepEqual(T.categories([]), [
    { key: T.ALL, label: "All products", count: 0 },
  ]);
  assert.deepEqual(T.categories(null), [
    { key: T.ALL, label: "All products", count: 0 },
  ]);
});

test("categories are sorted A to Z ignoring case", () => {
  const c = T.categories([
    P("1", "a", { category: "zebra" }),
    P("2", "b", { category: "Apple" }),
    P("3", "c", { category: "mango" }),
  ]);
  assert.deepEqual(
    c.map((x) => x.label),
    ["All products", "Apple", "mango", "zebra"],
  );
});

test("filter: by category (case-insensitive), no category, and all", () => {
  const ids = (o) => T.filter(shop, o).map((p) => p.id);
  assert.deepEqual(ids({}), ["1", "2", "3", "4"]);
  assert.deepEqual(ids({ category: T.ALL }), ["1", "2", "3", "4"]);
  assert.deepEqual(ids({ category: "drinks" }), ["1", "2"]);
  assert.deepEqual(ids({ category: "DRINKS" }), ["1", "2"]);
  assert.deepEqual(ids({ category: T.NONE }), ["4"]);
  assert.deepEqual(ids({ category: "nonexistent" }), []);
});

test("filter: the same search as before (name, SKU, barcode, description) and archived stay hidden", () => {
  const ids = (q, category) => T.filter(shop, { q, category }).map((p) => p.id);
  assert.deepEqual(ids("cola"), ["1"]);
  assert.deepEqual(ids("C1"), ["1"]);
  assert.deepEqual(ids("9300"), ["2"]);
  assert.deepEqual(ids("loaf"), ["3"]);
  assert.deepEqual(ids("  COLA  "), ["1"]);
  assert.deepEqual(ids("old stock"), [], "archived products are hidden");
  assert.deepEqual(ids("o", "drinks"), ["1", "2"], "search within a category");
  assert.deepEqual(ids("bread", "drinks"), []);
});

test("initial and tile colours are steady, safe and readable", () => {
  assert.equal(T.initial("cola"), "C");
  assert.equal(T.initial("  éclair"), "É");
  assert.equal(T.initial("🍕 pizza"), "🍕");
  assert.equal(T.initial(""), "?");
  assert.equal(T.initial(null), "?");
  assert.deepEqual(T.tileColours("Cola"), T.tileColours("Cola"));
  assert.notDeepEqual(T.tileColours("Cola"), T.tileColours("Bread"));
  for (const n of ["", "x", "Cola", "a".repeat(200)]) {
    const c = T.tileColours(n);
    assert.match(c.bg, /^hsl\(\d{1,3} 45% 88%\)$/);
    assert.match(c.fg, /^hsl\(\d{1,3} 45% 26%\)$/);
  }
});

const IMG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

test("a card with a valid picture shows it; without one it shows a tile with the first letter", () => {
  const withPic = T.cardHtml(P("1", "Cola", { image: IMG }), { esc, money });
  assert.match(withPic, /<img src="data:image\/jpeg;base64,/);
  assert.match(withPic, /loading="lazy"/);
  const tile = T.cardHtml(P("1", "Cola"), { esc, money });
  assert.match(tile, /pc-tile/);
  assert.match(tile, /<b class="pc-initial">C<\/b>/);
  assert.doesNotMatch(tile, /<img/);
});

test("unsafe pictures are never used", () => {
  for (const bad of [
    "javascript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "data:image/svg+xml;base64,PHN2Zz4=",
    'data:image/jpeg;base64,AAAA" onerror="alert(1)',
    "https://evil.example/x.png",
    "data:image/png;base64," + "A".repeat(20001),
    42,
    null,
  ]) {
    const html = T.cardHtml(P("1", "Cola", { image: bad }), { esc, money });
    assert.doesNotMatch(html, /<img/, String(bad).slice(0, 30));
    assert.doesNotMatch(html, /onerror|javascript:/i);
  }
});

test("a card keeps what the rest of the app relies on", () => {
  const html = T.cardHtml(
    P("p<1>", 'Tea "big" & <b>hot</b>', { price: 12.5 }),
    {
      esc,
      money,
    },
  );
  assert.match(
    html,
    /^<button class="product-card" type="button" data-add="p&lt;1&gt;">/,
  );
  assert.match(html, /12\.50/);
  assert.match(html, /10 in stock/);
  assert.doesNotMatch(html, /<b>hot<\/b>/, "names are escaped");
  assert.match(html, /&lt;b&gt;hot&lt;\/b&gt;/);
  // The wholesale screen rewrites the FIRST <span> with the list price, so that must be the price.
  const firstSpan = html.match(/<span[^>]*>([^<]*)<\/span>/)[1];
  assert.equal(firstSpan, "12.50");
});

test("out of stock is marked on the card", () => {
  for (const stock of [0, -2, "0", undefined]) {
    const html = T.cardHtml(P("1", "Cola", { stock }), { esc, money });
    assert.match(html, /product-card is-out/);
    assert.match(html, /Out of stock/);
  }
});
