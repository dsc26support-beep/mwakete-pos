/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/packs-edit.e2e.js
 * Pack sizes in Edit product: add, change, remove, checks, held sales, other editions.
 */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.join(__dirname, "../..");
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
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
  const dialogs = [];
  let answer = true;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (
      m.type() === "error" &&
      !/fonts\.g|ERR_|Failed to load resource/.test(m.text())
    )
      errors.push(m.text());
  });
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    answer ? d.accept() : d.dismiss();
  });
  await page.goto(base + "/");
  await page.waitForSelector("#year");
  const tier = (t) =>
    page.evaluate(async (x) => {
      await TierCore.setTier(POSDB, x);
      await TierUI.apply();
      await refresh();
    }, t);
  await page.evaluate(async () => {
    const add = (id, name, x) =>
      POSDB.put("products", {
        id,
        name,
        price: 10,
        stock: 100,
        sku: id,
        updatedAt: 1,
        ...x,
      });
    await add("p1", "Rice 1kg", { costPrice: 7 });
    await add("p2", "Sugar", {
      packs: [
        { id: "pack1", name: "Box", units: 6 },
        { id: "pack2", name: "Carton", units: 24, price: 200, sku: "SUG-C" },
      ],
    });
  });
  await tier("wholesale");
  const get = (id) => page.evaluate((x) => POSDB.get("products", x), id);
  const row = (n) => page.locator("#productEditPacks [data-pack-row]").nth(n);
  const box = (n, k) => row(n).locator(`[data-pack="${k}"]`);
  const open = async (id) => {
    await page.click('[data-view="products"]');
    await page.click(`[data-edit="${id}"]`);
  };
  const press = () => page.click('#productEditForm button[type="submit"]');
  const saved = async () => {
    await press();
    await page.waitForSelector("#productEditPanel", { state: "hidden" });
  };
  const refused = async (re, m) => {
    await press();
    await page.waitForTimeout(150);
    ok(re.test(await page.innerText("#toast")), m);
    ok(await page.isVisible("#productEditPanel"), "and the dialog stays open");
  };

  console.log("Add a pack to a product that has none");
  await open("p1");
  eq(
    await page.locator("[data-pack-row]").count(),
    0,
    "no empty rows are shown",
  );
  await page.click("#productAddPack");
  ok(
    await box(0, "name").evaluate((e) => e === document.activeElement),
    "the new row is ready to type in",
  );
  await box(0, "name").fill("Carton");
  await refused(/Pack 1: units/, "a pack with no units is refused");
  await box(0, "units").fill("24");
  await box(0, "sku").fill("RICE-C24");
  await saved();
  let p = await get("p1");
  eq(
    p.packs,
    [{ id: "pack1", name: "Carton", units: 24, sku: "RICE-C24" }],
    "the pack is saved",
  );
  eq(
    [p.price, p.stock, p.costPrice, p.updatedAt > 1],
    [10, 100, 7, true],
    "nothing else changed, and it will sync",
  );
  await page.click('[data-view="sale"]');
  ok(
    /240\.00/.test(await page.innerText('[data-add-pack="p1"]')),
    "the till sells it at unit price x 24",
  );

  console.log("Below cost, counted per unit");
  await open("p1");
  await box(0, "price").fill("120");
  answer = false;
  await press();
  await page.waitForTimeout(150);
  ok(
    /5\.00 is below the cost 7\.00/.test(dialogs.at(-1)),
    "120.00 for 24 is asked about",
  );
  eq((await get("p1")).packs[0].price, undefined, "Cancel saves nothing");
  answer = true;
  await page.click("#productEditCancel");

  console.log("Change and remove, with a sale on hold");
  await page.click('[data-view="sale"]');
  await page.click('[data-add-pack="p2"][data-pack="pack2"]');
  await page.click("#holdSale");
  await page.waitForFunction(
    () => document.getElementById("heldCount").textContent === "1",
  );
  await open("p2");
  eq(
    [
      await box(1, "name").inputValue(),
      await box(1, "units").inputValue(),
      await box(1, "price").inputValue(),
      await box(1, "sku").inputValue(),
    ],
    ["Carton", "24", "200", "SUG-C"],
    "saved pack sizes are shown",
  );
  await row(0).locator("[data-remove-pack]").click();
  await box(0, "price").fill("210");
  await page.click("#productAddPack");
  await box(1, "name").fill("Bag <b>");
  await box(1, "units").fill("12");
  await box(1, "sku").fill("sug-c");
  await refused(/same barcode/, "two packs with one barcode are refused");
  await box(1, "sku").fill("");
  await saved();
  eq(
    (await get("p2")).packs,
    [
      { id: "pack2", name: "Carton", units: 24, price: 210, sku: "SUG-C" },
      { id: "pack1", name: "Bag <b>", units: 12 },
    ],
    "the carton keeps its id with the new price; the box is gone, the bag is new",
  );
  await page.click('[data-view="sale"]');
  await page.click("#resumeSale");
  await page.click("[data-resume]");
  await page.waitForFunction(() => cart.length === 1);
  await page.click("#checkout");
  await page.waitForSelector("#receiptPanel:not(.hidden)");
  await page.click("#receiptClose");
  eq(
    (await get("p2")).stock,
    76,
    "the held carton still sells and takes 24 off the stock",
  );

  console.log("Limits and removing the last one");
  await open("p2");
  eq(await page.locator("#productEditPacks b").count(), 0, "names are escaped");
  for (let i = 0; i < 3; i++) await page.click("#productAddPack");
  ok(await page.isHidden("#productAddPack"), "at most five");
  while (await page.locator("[data-remove-pack]").count())
    await page.locator("[data-remove-pack]").first().click();
  await saved();
  eq((await get("p2")).packs, undefined, "all pack sizes can be removed");

  console.log("Other editions leave them alone");
  await tier("retail");
  await open("p1");
  ok(await page.isHidden("#productAddPack"), "Retail does not show pack sizes");
  await page.fill('#productEditForm [name="price"]', "11");
  await saved();
  p = await get("p1");
  eq([p.price, p.packs?.length], [11, 1], "saving in Retail keeps the packs");

  console.log("On a phone");
  await tier("wholesale");
  await page.setViewportSize({ width: 360, height: 740 });
  await page.evaluate(() =>
    document.querySelector('.tab[data-view="products"]').click(),
  );
  await page.click('[data-edit="p1"]');
  ok(
    await page.evaluate(() => {
      const c = document.querySelector("#productEditPanel .modal-card");
      return c.scrollWidth <= c.clientWidth;
    }),
    "nothing is cut off",
  );

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
