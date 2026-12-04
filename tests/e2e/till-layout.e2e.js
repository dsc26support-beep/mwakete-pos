/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/till-layout.e2e.js
 * The compact till: slim top bar and menu, category rail, picture-first product cards, short cart, payment sheet,
 * and no page-level scrolling on the sale screen at desktop and tablet sizes.
 */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { openView, openPay } = require("./helpers/till.js");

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
async function until(fn, label, ms = 10000) {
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
  const errors = [];

  const open = async (width, height) => {
    const ctx = await browser.newContext({
      viewport: { width, height },
      serviceWorkers: "block",
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.goto(base + "/");
    await page.waitForSelector("#year", { state: "attached" });
    await page.evaluate(async () => {
      const pic = () => {
        const c = document.createElement("canvas");
        c.width = 80;
        c.height = 60;
        c.getContext("2d").fillRect(0, 0, 80, 60);
        return c.toDataURL("image/jpeg", 0.4);
      };
      const rows = [
        ["Cola", "Drinks", true, 5],
        ["Orange juice", "Drinks", false, 6],
        ["Water", "drinks", false, 0],
        ["Bread", "Bakery", true, 4],
        ["Donut", "Bakery", false, 3],
        ["Pen", "", false, 2],
        ["Ink", "", false, 8],
      ];
      for (const [i, r] of rows.entries())
        await POSDB.put("products", {
          id: "p" + i,
          name: r[0],
          category: r[1],
          price: r[3] || 1,
          stock: r[3] === 0 ? 0 : 20,
          sku: "S" + i,
          updatedAt: 1,
          ...(r[2] ? { image: pic() } : {}),
        });
      await POSDB.put("settings", {
        key: "businessName",
        value: "Blok M Square",
      });
      await POSDB.put("settings", { key: "setupDismissed", value: true });
      // Retail opens a receipt after each sale (the Counter edition does not).
      await TierCore.setTier(POSDB, "retail");
    });
    await page.reload();
    await page.waitForSelector("#year", { state: "attached" });
    // On a phone the home buttons show first, so the cards are in the page but not yet visible.
    await page.waitForSelector("#productGrid .product-card", {
      state: "attached",
    });
    return page;
  };
  const noPageScroll = (page) =>
    page.evaluate(
      () => document.documentElement.scrollHeight <= window.innerHeight + 1,
    );
  const cards = (page) => page.locator("#productGrid .product-card[data-add]");

  console.log("Slim top bar and the menu");
  const page = await open(1280, 720);
  ok(
    !(await page.locator("body").innerText()).includes(
      "Simple sales. Even offline.",
    ),
    "the big welcome banner is gone",
  );
  ok(await page.isVisible("#menuButton"), "the menu button is on the top bar");
  eq(
    (await page.innerText("#topBusiness")).trim(),
    "Blok M Square",
    "the business name is on the top bar",
  );
  ok(await page.isVisible("#syncNow"), "Sync is on the top bar");
  ok(await page.isVisible("#resumeSale"), "Held sales is on the top bar");
  ok(await page.isHidden("#drawer"), "the menu starts closed");
  await page.click("#menuButton");
  await page.waitForSelector("#drawer:not(.hidden)");
  ok(
    (await page.getAttribute("#menuButton", "aria-expanded")) === "true",
    "the menu button says it is open",
  );
  ok(
    await page.isVisible('#drawer [data-view="products"]'),
    "the screens are listed",
  );
  await page.keyboard.press("Escape");
  await page.waitForSelector("#drawer.hidden", { state: "attached" });
  ok(
    await page.evaluate(() => document.activeElement.id === "menuButton"),
    "Esc closes it and focus goes back to the menu button",
  );
  await openView(page, "products");
  ok(await page.isVisible("#view-products"), "choosing a screen opens it");
  ok(await page.isHidden("#drawer"), "and closes the menu");
  await openView(page, "sale");

  console.log("Category rail");
  const rail = async () =>
    page.$$eval("#catList .cat-btn", (els) =>
      els.map((e) => [e.dataset.cat, e.querySelector("small").textContent]),
    );
  eq(
    await rail(),
    [
      ["__all__", "7"],
      ["bakery", "2"],
      ["drinks", "3"],
      ["__none__", "2"],
    ],
    "All, each category once (Drinks and drinks together), and No category, with counts",
  );
  eq(await cards(page).count(), 7, "all seven products show");
  await page.click('#catList [data-cat="drinks"]');
  await until(async () => (await cards(page).count()) === 3, "drinks only");
  ok(
    (await page.getAttribute(
      '#catList [data-cat="drinks"]',
      "aria-pressed",
    )) === "true",
    "the chosen category is marked",
  );
  await page.fill("#productSearch", "orange");
  await until(
    async () => (await cards(page).count()) === 1,
    "search inside a category",
  );
  ok(true, "search works inside the chosen category");
  await page.fill("#productSearch", "");
  await page.click('#catList [data-cat="__none__"]');
  await until(async () => (await cards(page).count()) === 2, "no category");
  ok(true, "products with no category are listed under No category");
  await page.click('#catList [data-cat="__all__"]');
  await until(async () => (await cards(page).count()) === 7, "all again");

  console.log("Product cards");
  const cola = page.locator('#productGrid [data-add="p0"]');
  ok(
    (await cola.locator("img").count()) === 1,
    "a product with a picture shows it",
  );
  const juice = page.locator('#productGrid [data-add="p1"]');
  eq(
    (await juice.locator(".pc-initial").innerText()).trim(),
    "O",
    "a product without a picture shows a tile with its first letter",
  );
  ok((await cola.innerText()).includes("5.00"), "the price is on the card");
  ok(
    /Out of stock/.test(
      await page.locator('#productGrid [data-add="p2"]').innerText(),
    ),
    "an out-of-stock product says so",
  );

  console.log("No page scrolling on the sale screen");
  ok(await noPageScroll(page), "the page fits the window at 1280 x 720");
  await page.evaluate(async () => {
    for (let i = 0; i < 120; i++)
      await POSDB.put("products", {
        id: "x" + i,
        name: "Extra " + i,
        price: 1,
        stock: 5,
        sku: "X" + i,
        updatedAt: 1,
      });
    await refresh();
  });
  await until(
    async () => (await cards(page).count()) >= 100,
    "many products drawn",
  );
  ok(
    await noPageScroll(page),
    "still no page scroll with over a hundred products",
  );
  ok(
    await page.evaluate(() => {
      const g = document.getElementById("productGrid");
      return g.scrollHeight > g.clientHeight;
    }),
    "the product grid scrolls inside its own pane",
  );

  console.log("Cart and payment sheet");
  ok(await page.isDisabled("#payOpen"), "Pay is off while the cart is empty");
  ok(await page.isDisabled("#holdSale"), "Save is off while the cart is empty");
  await page.fill("#productSearch", "cola");
  await until(async () => (await cards(page).count()) === 1, "cola only");
  await page.click('[data-add="p0"]');
  await page.click('[data-add="p0"]');
  ok(
    await page.isEnabled("#payOpen"),
    "Pay turns on once there is something to pay for",
  );
  eq((await page.innerText("#total")).trim(), "10.00", "the total shows");
  await page.click("#payOpen");
  await page.waitForSelector("#paySheet:not(.hidden)");
  eq(
    (await page.innerText("#payTotal")).trim(),
    "10.00",
    "the sheet shows the total to pay",
  );
  ok(
    await page.isVisible("#paymentMethod"),
    "the payment method is in the sheet",
  );
  ok(await page.isVisible("#cashTendered"), "and the cash received box");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#paySheet.hidden", { state: "attached" });
  ok(
    await page.evaluate(() => document.activeElement.id === "payOpen"),
    "Esc closes the sheet and focus returns to Pay",
  );
  await openPay(page);
  await page.click("#payClose");
  await page.waitForSelector("#paySheet.hidden", { state: "attached" });
  eq(await page.evaluate(() => cart.length), 1, "Cancel keeps the cart");
  await openPay(page);
  await page.fill("#cashTendered", "20");
  ok(
    /Change due: 10\.00/.test(await page.innerText("#changeDue")),
    "change is worked out inside the sheet",
  );
  await page.click("#checkout");
  await page.waitForSelector("#paySheet.hidden", { state: "attached" });
  await page.waitForSelector("#receiptPanel:not(.hidden)");
  const sales = await page.evaluate(() => POSDB.all("sales"));
  eq(sales.length, 1, "the sale was saved");
  eq([sales[0].total, sales[0].paymentMethod], [10, "cash"], "10.00 in cash");
  ok(true, "the sheet closed and the receipt opened");
  await page.click("#receiptClose");

  console.log("Save (hold) and held sales on the top bar");
  await page.fill("#productSearch", "");
  await page.click('[data-add="p3"]');
  await page.click("#holdSale");
  await until(
    async () => (await page.innerText("#heldCount")).trim() === "1",
    "held count",
  );
  ok(true, "Save holds the sale and the top bar counts it");
  eq(await page.evaluate(() => cart.length), 0, "the cart is empty again");
  await page.click("#resumeSale");
  await page.waitForSelector("#heldPanel:not(.hidden)");
  ok(true, "Held sales opens from the top bar");
  await page.click("#heldClose");

  console.log("Tablet size");
  const tablet = await open(800, 1280);
  ok(await noPageScroll(tablet), "the page fits the window at 800 x 1280");
  ok(
    await tablet.isVisible("#catList"),
    "the categories are a row above the products",
  );
  ok(await tablet.isVisible("#payOpen"), "the cart stays on the right");
  const rowLayout = await tablet.evaluate(() => {
    const l = document.getElementById("catList").getBoundingClientRect();
    const g = document.getElementById("productGrid").getBoundingClientRect();
    return l.bottom <= g.top + 1 && l.width > 200;
  });
  ok(rowLayout, "the category row sits above the grid");

  console.log("Phone size");
  const phone = await open(390, 844);
  // On a phone the home screen (big buttons) comes first; Quick sale opens this till (see phone-home.e2e.js).
  await phone.click('[data-go="sale"]');
  ok(await noPageScroll(phone), "the page fits the window at 390 x 844");
  ok(
    await phone.isVisible("#cartBarOpen"),
    "a bar at the bottom shows the cart",
  );
  ok(!(await phone.isVisible("#payOpen")), "the cart itself is tucked away");
  eq(
    (await phone.innerText("#cartBarCount")).trim(),
    "0 items",
    "the bar counts items",
  );
  await phone.click('[data-add="p0"]');
  await phone.click('[data-add="p0"]');
  eq(
    (await phone.innerText("#cartBarCount")).trim(),
    "2 items",
    "two items after two taps",
  );
  eq((await phone.innerText("#cartBarTotal")).trim(), "10.00", "and the total");
  await phone.click("#cartBarOpen");
  await phone.waitForSelector("#payOpen", { state: "visible" });
  ok(true, "tapping the bar slides the cart up");
  // The sheet slides up over 0.2 s; wait for it to settle before measuring where it ends.
  const anchored = await phone
    .waitForFunction(
      () =>
        Math.round(
          document.getElementById("cartPanel").getBoundingClientRect().bottom,
        ) === window.innerHeight,
      null,
      { timeout: 3000 },
    )
    .then(
      () => true,
      () => false,
    );
  ok(anchored, "the cart sheet sits at the bottom edge of the screen");
  await phone.click("#payOpen");
  await phone.waitForSelector("#paySheet:not(.hidden)");
  ok(
    await phone.isVisible("#checkout"),
    "Pay opens the payment sheet above the cart",
  );
  await phone.keyboard.press("Escape");
  await phone.waitForSelector("#paySheet.hidden", { state: "attached" });
  ok(
    await phone.isVisible("#payOpen"),
    "Esc closes only the payment sheet; the cart stays",
  );
  await phone.click("#cartClose");
  await phone.waitForFunction(
    () => !document.getElementById("cartPanel").classList.contains("open"),
  );
  // The sheet hides after its 0.2 s slide-down, so wait for that.
  await phone.waitForSelector("#payOpen", { state: "hidden", timeout: 3000 });
  ok(true, "Close tucks the cart away again");
  await phone.click("#cartBarOpen");
  await phone.click("#payOpen");
  await phone.click("#checkout");
  await phone.waitForSelector("#receiptPanel:not(.hidden)");
  await phone.click("#receiptClose");
  eq(
    (await phone.innerText("#cartBarCount")).trim(),
    "0 items",
    "after the sale the bar is back to zero",
  );
  await phone.waitForSelector("#payOpen", { state: "hidden", timeout: 3000 });
  ok(true, "and the cart sheet has closed");

  ok(
    errors.length === 0,
    "no page errors" + (errors.length ? ": " + errors[0] : ""),
  );
  console.log("\n" + passed + " browser checks passed");
  await browser.close();
  server.close();
})().catch(async (e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
