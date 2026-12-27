/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/pricelists.e2e.js
 * Price lists: hidden box, percent fill, changes by hand, below cost, Edit product, the price used at the till.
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
  await page.evaluate(async () => {
    await TierCore.setTier(POSDB, "wholesale");
    await TierUI.apply();
    const add = (id, name, price, x) =>
      POSDB.put("products", {
        id,
        name,
        price,
        stock: 50,
        sku: id,
        updatedAt: 1,
        ...x,
      });
    await add("p1", "Sport Shoes", 90, { costPrice: 60, category: "Shoes" });
    await add("p2", "Sunday Shoes", 48, { category: "Shoes" });
    await add("p3", "Rice", 9.99, {});
    await add("p4", "Old thing", 5, { archived: true });
    await refresh();
    await WholesaleUI.render();
  });
  const get = (id) => page.evaluate((x) => POSDB.get("products", x), id);
  const cell = (id) => `[data-sheet-price="${id}"]`;
  const status = () => page.innerText("#sheetStatus");
  const saveSheet = async () => {
    await page.click("#sheetSave");
    await page.waitForSelector("#priceSheet", { state: "hidden" });
    await page.waitForTimeout(150);
  };

  console.log("No lists: no box at the till");
  ok(await page.isHidden("#salePriceList"), "the Price list box is hidden");

  console.log("Percent off, then changes by hand");
  await page.click('[data-view="pricelists"]');
  await page.fill("#priceListForm [name=name]", "Trade");
  await page.click("#priceListForm button[type=submit]");
  await page.waitForSelector("#priceSheet:not(.hidden)");
  const list = await page.evaluate(
    async () => (await POSDB.all("priceLists"))[0].id,
  );
  eq(
    await page.locator("#sheetRows .sheet-row").count(),
    3,
    "every product is listed, not the archived one",
  );
  await page.fill("#sheetPercent", "95");
  await page.click("#sheetFill");
  eq(await page.inputValue(cell("p1")), "", "95% off is refused");
  await page.fill("#sheetPercent", "10");
  await page.click("#sheetFill");
  eq(
    [
      await page.inputValue(cell("p1")),
      await page.inputValue(cell("p2")),
      await page.inputValue(cell("p3")),
    ],
    ["81.00", "43.20", "8.99"],
    "10% off fills every price, rounded to cents",
  );
  ok(
    /3 price\(s\) changed, not saved/.test(await status()),
    "it says nothing is saved yet",
  );
  eq((await get("p1")).prices, undefined, "and nothing is");
  await page.fill(cell("p2"), "40");
  await page.fill(cell("p3"), "");
  await page.evaluate(() =>
    POSDB.update("products", "p1", (p) => ({ ...p, stock: 7 })),
  );
  await saveSheet();
  const p1 = await get("p1");
  eq(
    [p1.prices, p1.stock, p1.price],
    [{ [list]: 81 }, 7, 90],
    "price saved; stock sold meanwhile and normal price untouched",
  );
  ok(p1.updatedAt > 1, "and it is sent on the next sync");
  eq((await get("p2")).prices, { [list]: 40 }, "the price typed by hand wins");
  const p3 = await get("p3");
  eq(
    [p3.prices, p3.updatedAt],
    [undefined, 1],
    "an emptied box keeps the normal price",
  );
  ok(
    /2 product\(s\) with a special price/.test(
      await page.innerText("#priceListList"),
    ),
    "the list says how many",
  );

  console.log("Search, wrong numbers, below cost, closing");
  await page.click("[data-set-prices]");
  await page.waitForSelector("#priceSheet:not(.hidden)");
  eq(await page.inputValue(cell("p1")), "81.00", "saved prices are shown");
  await page.fill("#sheetSearch", "rice");
  eq(
    await page.innerText("#sheetFill"),
    "Fill the 1 found",
    "only what was found is filled",
  );
  await page.fill("#sheetPercent", "50");
  await page.click("#sheetFill");
  await page.fill("#sheetSearch", "");
  eq(
    [await page.inputValue(cell("p3")), await page.inputValue(cell("p1"))],
    ["5.00", "81.00"],
    "the others stay as they were",
  );
  await page.fill(cell("p3"), "1.234");
  await page.click("#sheetSave");
  await page.waitForTimeout(150);
  ok(
    /Rice: use a number/.test(await page.innerText("#toast")),
    "a wrong price is named",
  );
  await page.fill(cell("p3"), "");
  await page.fill(cell("p1"), "50");
  answer = false;
  await page.click("#sheetSave");
  await page.waitForTimeout(150);
  ok(
    /1 price\(s\) are below the cost/.test(dialogs.at(-1)),
    "below cost asks first",
  );
  eq((await get("p1")).prices[list], 81, "Cancel saves nothing");
  await page.click("#sheetClose");
  ok(await page.isVisible("#priceSheet"), "closing with changes asks first");
  answer = true;
  await page.click("#sheetClose");
  ok(await page.isHidden("#priceSheet"), "and can be confirmed");

  console.log("Edit product");
  await page.click('[data-view="products"]');
  await page.click('[data-edit="p2"]');
  const box = `[data-edit-list-price="${list}"]`;
  eq(await page.inputValue(box), "40", "the special price is shown");
  await page.fill(box, "41.5");
  await page.click('#productEditForm button[type="submit"]');
  await page.waitForSelector("#productEditPanel", { state: "hidden" });
  eq((await get("p2")).prices, { [list]: 41.5 }, "and can be changed");
  await page.click('[data-edit="p3"]');
  await page.fill(box, "8");
  await page.click('#productEditForm button[type="submit"]');
  await page.waitForSelector("#productEditPanel", { state: "hidden" });
  eq(
    (await get("p3")).prices,
    { [list]: 8 },
    "a product with none can get one",
  );
  await page.click('[data-edit="p3"]');
  await page.fill(box, "");
  await page.click('#productEditForm button[type="submit"]');
  await page.waitForSelector("#productEditPanel", { state: "hidden" });
  eq(
    (await get("p3")).prices,
    undefined,
    "emptying it goes back to the normal price",
  );

  console.log("At the till");
  await page.click('[data-view="sale"]');
  ok(
    await page.isVisible("#salePriceList"),
    "the box shows now that there is a list",
  );
  await page.click('[data-add="p1"]');
  eq(await page.innerText("#total"), "90.00", "normal price first");
  await page.selectOption("#salePriceList", list);
  eq(
    await page.innerText("#total"),
    "81.00",
    "the Trade price after choosing the list",
  );

  console.log("On a phone");
  await page.setViewportSize({ width: 360, height: 740 });
  await page.evaluate((id) => {
    document.querySelector('.tab[data-view="pricelists"]').click();
    return PriceSheetUI.open(id);
  }, list);
  ok(
    await page.evaluate(() => {
      const s = document.getElementById("priceSheet");
      return (
        s.scrollWidth <= s.clientWidth &&
        document.documentElement.scrollWidth <= innerWidth
      );
    }),
    "nothing is cut off",
  );

  console.log("Removing the last list");
  await page.click("[data-remove-pricelist]");
  await page.waitForSelector("#priceSheet", { state: "hidden" });
  await page.evaluate(() =>
    document.querySelector('.tab[data-view="sale"]').click(),
  );
  await page.click("#cartBar");
  ok(await page.isHidden("#salePriceList"), "hides the box again");

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
