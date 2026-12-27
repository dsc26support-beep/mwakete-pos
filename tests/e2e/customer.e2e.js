/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/customer.e2e.js
 * Customer box at the till: walk-in, search by name and phone, keyboard, new customer, hold / resume.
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
    d.accept();
  });
  await page.goto(base + "/");
  await page.waitForSelector("#year");
  await page.evaluate(async () => {
    await TierCore.setTier(POSDB, "retail");
    await TierUI.apply();
    await POSDB.put("products", {
      id: "p1",
      name: "Tea",
      price: 5,
      stock: 50,
      sku: "T",
      updatedAt: 1,
    });
    await refresh();
    await RetailUI.render();
  });
  const box = "#customerSearch";
  const names = () =>
    page.locator("#customerOptions [role=option]").allInnerTexts();
  const customers = () => page.evaluate(() => POSDB.all("customers"));
  const sell = async () => {
    await page.click('[data-add="p1"]');
    await page.click("#checkout");
    await page.waitForSelector("#receiptPanel:not(.hidden)");
    await page.click("#receiptClose");
    const all = await page.evaluate(() => POSDB.all("sales"));
    return all.sort((a, b) => b.createdAt - a.createdAt)[0];
  };

  console.log("Walk-in is the default");
  eq(
    [await page.inputValue(box), await page.getAttribute(box, "placeholder")],
    ["", "Walk-in (no name)"],
    "an empty box says Walk-in (no name)",
  );
  eq((await sell()).customerId, undefined, "the sale has no customer");

  console.log("New customer during a sale");
  await page.click(box);
  eq(
    await names(),
    ["Walk-in (no name)", "+ New customer…"],
    "no customers yet: both choices are offered",
  );
  await page.fill(box, "Tiaon <b>");
  ok(
    /No saved customer/.test(await page.innerText("#customerMore")),
    "it says nobody matches",
  );
  eq(
    await page.locator("#customerOptions b").count(),
    0,
    "typed text is escaped",
  );
  await page.fill(box, "Tiaon");
  await page.click("#customerOptions [role=option]");
  eq(
    await page.inputValue("#newCustomerName"),
    "Tiaon",
    "the typed name is carried over",
  );
  await page.fill("#newCustomerPhone", "abc");
  await page.click("#newCustomerSave");
  await page.waitForTimeout(150);
  eq((await customers()).length, 0, "a wrong phone number is refused");
  await page.fill("#newCustomerPhone", "+686 730 52765");
  await page.dblclick("#newCustomerSave");
  await page.waitForSelector("#customerNew", { state: "hidden" });
  await page.waitForTimeout(150);
  const saved = await customers();
  eq(
    saved.map((c) => [c.name, c.phone]),
    [["Tiaon", "+686 730 52765"]],
    "saved once, even with a double tap",
  );
  eq(await page.inputValue(box), "Tiaon", "and chosen for this sale");
  eq(
    (await sell()).customerId,
    saved[0].id,
    "the sale is linked to the new customer",
  );
  eq(await page.inputValue(box), "", "back to Walk-in for the next sale");

  console.log("The same person is not saved twice");
  await page.click(box);
  await page.click("#customerOptions .picker-add");
  await page.fill("#newCustomerName", "tiaon");
  await page.fill("#newCustomerPhone", "68673052765");
  await page.press("#newCustomerPhone", "Enter");
  await page.waitForSelector("#customerNew", { state: "hidden" });
  eq(
    [(await customers()).length, await page.inputValue(box)],
    [1, "Tiaon"],
    "same name and phone: the saved one is chosen",
  );

  console.log("Search");
  await page.evaluate(async () => {
    for (let i = 0; i < 30; i++)
      await POSDB.put("customers", {
        id: "m" + i,
        name: "Maria " + i,
        phone: "7300" + (1000 + i),
        createdAt: 1,
      });
    await RetailUI.render();
  });
  await page.fill(box, "maria");
  eq((await names()).length, 9, "eight matches and New customer");
  ok(
    /22 more/.test(await page.innerText("#customerMore")),
    "it says how many more there are",
  );
  await page.fill(box, "7300 1017");
  ok(/^Maria 17/.test((await names())[0]), "a phone number finds the person");
  await page.press(box, "Enter");
  eq(await page.inputValue(box), "Maria 17", "Enter chooses the match");
  await page.fill(box, "nobody here");
  await page.press(box, "Enter");
  ok(
    await page.isHidden("#customerNew"),
    "Enter on an unknown name adds nobody",
  );
  await page.press(box, "Escape");
  eq(
    await page.inputValue(box),
    "Maria 17",
    "Escape keeps the chosen customer",
  );
  await page.fill(box, "half typed");
  await page.click("#cartItems");
  eq(
    [await page.inputValue(box), await page.inputValue("#saleCustomer")],
    ["Maria 17", "m17"],
    "text that was never picked does not look like a customer",
  );
  await page.fill(box, "");
  await page.click("#cartItems");
  eq(await page.inputValue("#saleCustomer"), "", "an emptied box is Walk-in");

  console.log("Hold and resume keep the right customer");
  await page.fill(box, "Maria 5");
  await page.press(box, "Enter");
  await page.click('[data-add="p1"]');
  await page.click("#holdSale");
  await page.waitForFunction(
    () => document.getElementById("heldCount").textContent === "1",
  );
  eq(
    [await page.inputValue(box), await page.inputValue("#saleCustomer")],
    ["", ""],
    "the next sale starts as Walk-in",
  );
  eq(
    (await sell()).customerId,
    undefined,
    "and is not saved under the held customer",
  );
  await page.click("#resumeSale");
  await page.click("[data-resume]");
  await page.waitForFunction(() => cart.length === 1);
  eq(
    await page.inputValue(box),
    "Maria 5",
    "the held sale brings its customer back",
  );
  await page.click("#checkout");
  await page.waitForSelector("#receiptPanel:not(.hidden)");
  await page.click("#receiptClose");

  console.log("On a phone");
  await page.setViewportSize({ width: 360, height: 740 });
  await page.click('[data-add="p1"]');
  await page.click("#cartBar");
  await page.click(box);
  const r = await page.evaluate(() => {
    const b = document
      .getElementById("customerOptions")
      .getBoundingClientRect();
    return [
      b.left >= 0 && b.right <= innerWidth,
      document.querySelector(".picker-option").offsetHeight >= 44,
    ];
  });
  eq(r, [true, true], "the list fits the screen, with big enough rows");

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
