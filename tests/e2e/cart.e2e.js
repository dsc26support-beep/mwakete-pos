/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/cart.e2e.js
 * Cart controls: add, increase, decrease to zero removes the line, clear cart. [POS-002, POS-003, POS-010]
 */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { openView } = require("./helpers/till.js");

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
    await POSDB.put("products", {
      id: "p1",
      name: "Tea",
      price: 12.5,
      stock: 20,
      sku: "T",
      updatedAt: 1,
    });
    await POSDB.put("products", {
      id: "p2",
      name: "Rice",
      price: 5,
      stock: 20,
      sku: "R",
      updatedAt: 1,
    });
    await refresh();
  });
  const lines = () => page.locator("#cartItems .cart-line").count();
  const count = () => page.innerText("#cartCount");

  console.log("Add, increase, decrease");
  await openView(page, "sale");
  eq(await lines(), 0, "the cart starts empty");
  await page.click('[data-add="p1"]');
  eq(await lines(), 1, "adding a product creates one line");
  await page.click('[data-add="p1"]');
  eq(await lines(), 1, "adding the same product again keeps one line");
  eq(await count(), "2", "the cart count shows 2 items");
  await page.click('[data-inc="p1"]');
  eq(await count(), "3", "the plus button adds one more");
  await page.click('[data-dec="p1"]');
  eq(await count(), "2", "the minus button takes one off");

  console.log("Decrease to zero removes the line");
  await page.click('[data-add="p2"]');
  eq(await lines(), 2, "a second product gives a second line");
  await page.click('[data-dec="p2"]');
  eq(await lines(), 1, "decreasing the last unit removes that line");
  ok(
    !(await page.locator('[data-dec="p2"]').count()),
    "the removed product has no controls left in the cart",
  );
  eq(await count(), "2", "the other line is untouched");

  console.log("Clear cart");
  await page.click("#clearCart");
  eq(await lines(), 0, "Clear empties the cart");
  eq(await count(), "0", "the cart count returns to 0");
  ok(
    /empty/i.test(await page.innerText("#cartItems")),
    "the empty-cart message is shown again",
  );
  const sales = await page.evaluate(() => POSDB.all("sales"));
  eq(sales.length, 0, "clearing the cart records no sale");

  eq(errors, [], "no page errors");
  console.log("\n" + passed + " browser checks passed");
  await browser.close();
  server.close();
})().catch(async (e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
