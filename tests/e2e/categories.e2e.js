/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/categories.e2e.js
 * Mwakete's 16 categories in the product forms, the name-based suggestion, the one-time move of typed categories (and its undo),
 * and the till rail order. Nothing is sent anywhere.
 */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { openView } = require("./helpers/till");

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
  page.on("console", (m) => {
    if (
      m.type() === "error" &&
      !/fonts\.g|ERR_|Failed to load resource/.test(m.text())
    )
      errors.push(m.text());
  });
  page.on("dialog", (d) => d.accept());
  const requests = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") requests.push(r.url());
  });

  // Products typed in the old way, before this change: the move must run on the next start.
  await page.goto(base + "/");
  await page.waitForSelector("#year", { state: "attached" });
  // The first start of a new device records the (empty) move; wait for it so it cannot land after the setup below.
  await page.waitForFunction(
    async () => !!(await POSDB.get("settings", "categoryMapV1")),
  );
  await page.evaluate(async () => {
    await TierCore.setTier(POSDB, "retail");
    const mk = (id, name, category) =>
      POSDB.put("products", {
        id,
        name,
        price: 2,
        stock: 5,
        sku: id.toUpperCase(),
        updatedAt: 1,
        ...(category ? { category } : {}),
      });
    await mk("a1", "Coke 600ml", "Drinks");
    await mk("a2", "Widget", "Misc");
    await mk("a3", "Cement bag", "hardware");
    await mk("a4", "Plain item");
    await mk("a5", "Rice", "Food & Groceries");
    await POSDB.remove("settings", "categoryMapV1");
  });
  await page.reload();
  await page.waitForSelector("#year", { state: "attached" });
  // Poll from Node: the move runs during start-up, so wait until its record exists.
  for (let i = 0; i < 150; i++) {
    const f = await page.evaluate(() =>
      POSDB.get("settings", "categoryMapV1").catch(() => null),
    );
    if (f && f.value.moved >= 1) break;
    await page.waitForTimeout(100);
  }

  console.log("One-time move of typed categories");
  const cats = () =>
    page.evaluate(async () =>
      Object.fromEntries(
        (await POSDB.all("products")).map((p) => [p.id, p.category || null]),
      ),
    );
  eq(
    await cats(),
    {
      a1: "Food & Groceries",
      a2: "Misc",
      a3: "Building & Hardware",
      a4: null,
      a5: "Food & Groceries",
    },
    "clear matches moved; 'Misc' left as typed; products with no category untouched",
  );
  ok(
    (await page
      .locator("#categoryUndo")
      .isVisible()
      .catch(() => false)) ||
      (await page.evaluate(
        () =>
          !document.getElementById("categoryUndo").classList.contains("hidden"),
      )),
    "Undo category move is offered",
  );
  await page.evaluate(() => window.CategoryUI.run());
  eq((await cats()).a2, "Misc", "running the move again changes nothing more");

  console.log("Product forms offer only Mwakete's list");
  await openView(page, "products");
  eq(
    await page.locator("#productForm [name=category] option").count(),
    17,
    "add form: No category + the 16 Mwakete categories",
  );
  eq(
    await page.locator("#productForm input[name=category]").count(),
    0,
    "no free-text category box in the add form",
  );
  ok(
    (
      await page.locator("#productForm [name=category] option").allInnerTexts()
    ).includes("Everything Solar"),
    "Everything Solar is on the list",
  );

  console.log("Suggestion from the product name");
  await page.fill("#productForm [name=name]", "Rice 5kg");
  eq(
    await page.inputValue("#productForm [name=category]"),
    "Food & Groceries",
    "typing 'Rice 5kg' suggests Food & Groceries",
  );
  await page.fill("#productForm [name=name]", "Solar panel 100W");
  eq(
    await page.inputValue("#productForm [name=category]"),
    "Everything Solar",
    "the suggestion follows the name while the shop has not chosen",
  );
  await page.selectOption("#productForm [name=category]", "Hire");
  await page.fill("#productForm [name=name]", "Rice 5kg");
  eq(
    await page.inputValue("#productForm [name=category]"),
    "Hire",
    "a category the shop chose is never overwritten",
  );
  await page.fill("#productForm [name=name]", "Widget two");
  await page.selectOption("#productForm [name=category]", "");
  await page.fill("#productForm [name=name]", "Widget three");
  eq(
    await page.inputValue("#productForm [name=category]"),
    "",
    "no clear keyword = no suggestion",
  );

  console.log("Editing a product with an old typed category");
  await page.click('[data-edit="a2"]');
  const opts = await page
    .locator("#productEditForm [name=category] option")
    .allInnerTexts();
  ok(
    opts.includes("Misc (not on Mwakete list)"),
    "the product's own text stays as an option, marked",
  );
  eq(
    await page.inputValue("#productEditForm [name=category]"),
    "Misc",
    "and is selected, so saving does not change it",
  );
  await page.fill("#productEditForm [name=price]", "3");
  await page.click("#productEditForm button[type=submit]");
  await page.waitForFunction(() =>
    POSDB.get("products", "a2").then((p) => p.price === 3),
  );
  eq((await cats()).a2, "Misc", "price edit kept the typed category");
  await page.click('[data-edit="a1"]');
  eq(
    await page.locator("#productEditForm [name=category] option").count(),
    17,
    "a product already on the list shows just the 16 + No category",
  );
  await page
    .click("#productEditPanel .button.secondary, #productEditCancel")
    .catch(() => {});
  await page.evaluate(() =>
    document.getElementById("productEditPanel").classList.add("hidden"),
  );

  console.log("Bulk 'Set category' uses the list");
  await page.selectOption("#bulkType", "category");
  ok(
    await page.locator("#bulkCategory").isVisible(),
    "bulk shows the category list",
  );
  ok(
    !(await page.locator("#bulkValue").isVisible()),
    "and hides the free-text box",
  );
  await page.check('[data-sel="a2"]');
  await page.selectOption("#bulkCategory", "Services");
  await page.click("#bulkApply");
  await page.waitForFunction(() =>
    POSDB.get("products", "a2").then((p) => p.category === "Services"),
  );
  ok(true, "bulk set Services on the selected product");

  console.log("Till rail: Mwakete order");
  await page.evaluate(async () => {
    await POSDB.put("products", {
      id: "z9",
      name: "Zed",
      price: 1,
      stock: 1,
      sku: "Z9",
      updatedAt: 1,
      category: "Zebra typed",
    });
    await refresh();
  });
  const rail = await page.evaluate(() =>
    TillCore.categories([]).length >= 0
      ? [...document.querySelectorAll(".till-rail button")].map((b) =>
          b.textContent.replace(/\s*\d+$/, "").trim(),
        )
      : [],
  );
  ok(rail.length >= 3, "rail has category buttons");
  const iFood = rail.findIndex((t) => t.startsWith("Food & Groceries"));
  const iServ = rail.findIndex((t) => t.startsWith("Services"));
  const iZeb = rail.findIndex((t) => t.startsWith("Zebra typed"));
  ok(
    iFood > 0 && iFood < iServ && iServ < iZeb,
    "Mwakete order first (Food, then Services), typed category after",
  );
  ok(
    !rail.some((t) => t.startsWith("Fishing")),
    "categories with no products are not shown",
  );

  console.log("Undo");
  await page.evaluate(() => CategoryUI.undo());
  const after = await cats();
  eq(after.a1, "Drinks", "undo puts the typed text back (a1)");
  eq(after.a3, "hardware", "undo puts the typed text back (a3)");
  eq(
    after.a2,
    "Services",
    "a category changed later is not overwritten by undo",
  );

  console.log("Phone width");
  await page.setViewportSize({ width: 390, height: 844 });
  await openView(page, "products");
  ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= 391),
    "no sideways scroll at 390 wide",
  );

  eq(requests, [], "no category data left the device (no non-GET requests)");
  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\ncategories.e2e: " + passed + " checks passed");
})().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
