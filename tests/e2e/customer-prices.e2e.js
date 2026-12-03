/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/customer-prices.e2e.js
 * Customer-specific prices: a trade customer's own price for a product is used at the till. [POS-069]
 */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { completeSale, openView } = require("./helpers/till.js");

const root = path.join(__dirname, "../..");
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/json",
};
const server = http.createServer((req, res) => {
  let p = req.url.split("?")[0];
  if (p === "/") p = "/index.html";
  fs.readFile(path.join(root, p), (e, d) => {
    if (e) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, {
      "content-type": types[path.extname(p)] || "text/plain",
    });
    res.end(d);
  });
});
let passed = 0;
const ok = (c, m) => {
  assert.ok(c, m);
  passed++;
  console.log("  ✓ " + m);
};
const eq = (a, b, m) => {
  assert.deepEqual(a, b, m);
  passed++;
  console.log("  ✓ " + m);
};
// Poll from Node: a Playwright wait with an async function is always true.
async function until(fn, label, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > end) throw new Error("timed out: " + label);
    await new Promise((r) => setTimeout(r, 100));
  }
}

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://localhost:" + server.address().port;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(base + "/");
  await page.waitForSelector("#year");
  await page.evaluate(async () => {
    await TierCore.setTier(POSDB, "wholesale");
    await TierUI.apply();
    await POSDB.put("priceLists", { id: "L1", name: "Trade" });
    await POSDB.put("products", {
      id: "p1",
      name: "Rice",
      price: 10,
      prices: { L1: 8 },
      stock: 50,
      sku: "R1",
      updatedAt: 1,
    });
    await POSDB.put("products", {
      id: "p2",
      name: "Tea",
      price: 4,
      stock: 50,
      sku: "T1",
      updatedAt: 1,
    });
    await refresh();
    await WholesaleUI.render();
  });
  const saveCustomer = async (name, special) => {
    await openView(page, "customers");
    await page.fill("#customerForm [name=name]", name);
    await page.selectOption("#customerForm [name=customerType]", "trade");
    await page.selectOption("#customerForm [name=priceListId]", "L1");
    await page.fill("#customerForm [name=specialPrices]", special);
    await page.click("#customerForm button[type=submit]");
  };
  const cardPrice = (id) =>
    page.innerText('#productGrid [data-add="' + id + '"] span');
  const cartPrice = async (id) =>
    (await page.evaluate(() => cart)).find((l) => l.id === id)?.price;

  console.log("Bad special prices are refused");
  await saveCustomer("Bad One", "Nothing = 5");
  await until(
    async () => /no product matches/i.test(await page.innerText("#toast")),
    "toast says no product matches",
  );
  eq(
    (await page.evaluate(() => POSDB.all("customers"))).length,
    0,
    "no customer was saved",
  );

  console.log("A customer with special prices is saved");
  await saveCustomer("Moote Trading", "R1 = 7.50");
  await until(
    async () =>
      (await page.evaluate(() => POSDB.all("customers"))).length === 1,
    "customer saved",
  );
  const c = (await page.evaluate(() => POSDB.all("customers")))[0];
  eq(c.specialPrices, { p1: 7.5 }, "the special price is stored by product id");

  console.log("The till uses it");
  await openView(page, "sale");
  await page.selectOption("#saleCustomer", { label: "Moote Trading" });
  await until(async () => (await cardPrice("p1")).includes("7.50"), "card");
  ok(
    (await cardPrice("p1")).includes("7.50"),
    "the card shows the customer's price",
  );
  ok(
    (await cardPrice("p2")).includes("4.00"),
    "other products keep their price",
  );
  await page.click('[data-add="p1"]');
  eq(await cartPrice("p1"), 7.5, "the cart line uses the customer's price");

  console.log("Removing the customer restores the list price");
  await page.selectOption("#saleCustomer", "");
  await until(async () => (await cartPrice("p1")) === 8, "reprice to list");
  eq(
    await cartPrice("p1"),
    8,
    "the cart line goes back to the price list price",
  );

  console.log("The sale keeps the customer's price");
  await page.selectOption("#saleCustomer", { label: "Moote Trading" });
  await until(
    async () => (await cartPrice("p1")) === 7.5,
    "reprice to customer",
  );
  await completeSale(page);
  await until(
    async () => (await page.evaluate(() => POSDB.all("sales"))).length === 1,
    "sale saved",
  );
  const sale = (await page.evaluate(() => POSDB.all("sales")))[0];
  eq(
    sale.items[0].unitPrice,
    7.5,
    "the saved sale line has the customer's price",
  );
  if (await page.locator("#receiptPanel:not(.hidden)").count())
    await page.click("#receiptClose");

  console.log("The next sale starts clean");
  await page.click('[data-add="p1"]');
  eq(
    await cartPrice("p1"),
    10,
    "no customer chosen: base price, not the old customer's",
  );

  eq(errors, [], "no page errors");
  console.log("\n" + passed + " browser checks passed");
  await browser.close();
  server.close();
})().catch(async (e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
