/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/checkout.e2e.js
 * Checkout: cash change due, exact cash, EFTPOS/M-PAiSA references, split payment, validation, hold / resume, register cash.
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
  const sales = () => page.evaluate(() => POSDB.all("sales"));
  const last = async () =>
    (await sales()).sort((a, b) => b.createdAt - a.createdAt)[0];
  const addTea = async () => {
    await page.click('[data-view="sale"]');
    await page.click('[data-add="p1"]');
  };
  const closeReceipt = async () => {
    await page.waitForTimeout(200);
    if (await page.locator("#receiptPanel:not(.hidden)").count())
      await page.click("#receiptClose");
  };

  console.log("Cash with change");
  await addTea();
  ok(await page.isVisible("#tenderRow"), "cash received box is shown for cash");
  await page.fill("#cashTendered", "20");
  ok(
    /Change due: 7\.50/.test(await page.innerText("#changeDue")),
    "change due is shown live (20.00 for 12.50 = 7.50)",
  );
  await page.click("#checkout");
  await closeReceipt();
  let s = await last();
  eq(
    [s.paymentMethod, s.paymentVerified, s.tendered, s.change],
    ["cash", true, 20, 7.5],
    "sale stores tendered 20, change 7.50, cash verified",
  );
  eq(
    s.payments,
    [{ method: "cash", amount: 12.5 }],
    "payment line is 12.50 cash",
  );

  console.log("Short cash is refused, nothing saved");
  const before = (await sales()).length;
  await addTea();
  await page.fill("#cashTendered", "10");
  ok(
    /Short by 2\.50/.test(await page.innerText("#changeDue")),
    "shortfall is shown",
  );
  await page.click("#checkout");
  await page.waitForTimeout(200);
  eq((await sales()).length, before, "no sale was saved for short cash");
  ok(
    (await page.evaluate(() => cart.length)) === 1,
    "the cart is kept after the refusal",
  );

  console.log("Exact cash when the box is empty");
  await page.fill("#cashTendered", "");
  await page.click("#checkout");
  await closeReceipt();
  s = await last();
  eq(
    [s.change, s.tendered],
    [0, 12.5],
    "empty box means exact cash, no change",
  );

  console.log("M-PAiSA with a reference is never verified");
  await addTea();
  await page.selectOption("#paymentMethod", "mpaisa");
  ok(await page.isVisible("#refRow"), "reference box shows for digital");
  ok(await page.isHidden("#tenderRow"), "cash box hidden for digital");
  await page.fill("#payRef", "MP-12345");
  eq(
    [await page.innerText("#checkout"), await page.innerText("#payCheck")],
    [
      "Complete M-PAiSA sale",
      "Check your M-PAiSA message: has the money arrived?",
    ],
    "the button names the method, with a quiet reminder",
  );
  const dlg = dialogs.length;
  await page.click("#checkout");
  await closeReceipt();
  s = await last();
  eq(
    [s.paymentMethod, s.paymentVerified],
    ["mpaisa", false],
    "recorded, not verified",
  );
  eq(
    s.payments,
    [{ method: "mpaisa", amount: 12.5, reference: "MP-12345" }],
    "reference stored",
  );
  eq(dialogs.length, dlg, "one tap, no pop-up");

  console.log("Split: EFTPOS 5.00 + cash for the rest with change");
  await page.selectOption("#paymentMethod", "cash");
  await addTea();
  ok(await page.isHidden("#splitBox"), "split fields are hidden for cash");
  eq(await page.locator("#splitOn").count(), 0, "the old checkbox is gone");
  await page.selectOption("#paymentMethod", "split");
  ok(
    await page.isVisible("#splitBox"),
    "choosing Split payment shows the fields",
  );
  ok(await page.isHidden("#refRow"), "the single reference box is hidden");
  await page.selectOption("#splitFirst", "eftpos");
  await page.selectOption("#splitRest", "cash");
  await page.fill("#splitAmount", "5");
  eq(
    await page.innerText("#splitLeft"),
    "Left to pay: 7.50",
    "the rest is filled in",
  );
  await page.fill("#splitFirstRef", "EF-9");
  await page.fill("#cashTendered", "10");
  eq(
    await page.innerText("#changeDue"),
    "Change due: 2.50",
    "change is on the cash part",
  );
  await page.click("#checkout");
  await closeReceipt();
  s = await last();
  eq(s.paymentMethod, "split", "method is split");
  eq(s.paymentVerified, false, "split with a digital part is not verified");
  eq(
    s.payments,
    [
      { method: "eftpos", amount: 5, reference: "EF-9" },
      { method: "cash", amount: 7.5 },
    ],
    "eftpos 5.00 + cash part 7.50",
  );
  eq([s.tendered, s.change], [10, 2.5], "10.00 handed over, 2.50 change");
  eq(
    [
      await page.inputValue("#paymentMethod"),
      await page.inputValue("#splitAmount"),
      await page.isHidden("#splitBox"),
      await page.innerText("#checkout"),
    ],
    ["cash", "", true, "Complete cash sale"],
    "back to cash after the sale",
  );

  console.log("Split with cash first, the rest by M-PAiSA");
  await addTea();
  await page.selectOption("#paymentMethod", "split");
  await page.selectOption("#splitFirst", "cash");
  eq(
    await page.inputValue("#splitRest"),
    "eftpos",
    "picking the same method swaps them",
  );
  await page.selectOption("#splitRest", "mpaisa");
  ok(await page.isHidden("#splitFirstRef"), "no reference box for cash");
  await page.fill("#splitAmount", "4");
  await page.fill("#splitRestRef", "MP-7");
  await page.click("#checkout");
  await closeReceipt();
  s = await last();
  eq(
    s.payments,
    [
      { method: "mpaisa", amount: 8.5, reference: "MP-7" },
      { method: "cash", amount: 4 },
    ],
    "cash 4.00 + M-PAiSA 8.50",
  );

  console.log("Split that does not add up is refused");
  const n = (await sales()).length;
  await addTea();
  await page.selectOption("#paymentMethod", "split");
  await page.selectOption("#splitFirst", "eftpos");
  for (const v of ["", "99", "12.5"]) {
    await page.fill("#splitAmount", v);
    await page.click("#checkout");
    await page.waitForTimeout(200);
    eq((await sales()).length, n, `first amount "${v}" saves nothing`);
  }
  await page.selectOption("#paymentMethod", "cash");

  console.log("A shop that takes only cash is not offered a split");
  const splitOff = () =>
    page.evaluate(
      () => document.querySelector('#paymentMethod [value="split"]').disabled,
    );
  const accept = (value) =>
    page.evaluate(async (v) => {
      await POSDB.put("settings", { key: "payMethods", value: v });
      await CheckoutUI.applyMethods();
    }, value);
  await accept(["cash"]);
  ok(await splitOff(), "no split with one method");
  await accept(["cash", "mpaisa"]);
  ok(!(await splitOff()), "split is back with two methods");
  eq(
    [
      await page.inputValue("#splitFirst"),
      await page.inputValue("#splitRest"),
    ].sort(),
    ["cash", "mpaisa"],
    "only the accepted methods are chosen",
  );
  await accept(["cash", "eftpos", "internet_banking", "mpaisa", "teremo"]);

  console.log("Teremo, and no Other");
  eq(
    await page.evaluate(() =>
      [...document.getElementById("paymentMethod").options].map((o) => o.text),
    ),
    [
      "Cash",
      "EFTPOS / card",
      "Internet banking",
      "M-PAiSA",
      "Teremo",
      "Split payment (two methods)",
    ],
    "the list has Teremo, no Other and no (record only)",
  );
  await page.selectOption("#paymentMethod", "cash");
  ok(await page.isHidden("#payCheck"), "cash needs no reminder");
  await page.selectOption("#paymentMethod", "teremo");
  eq(
    await page.innerText("#payCheck"),
    "Check the Teremo transfer with the post office.",
    "Teremo has its own reminder",
  );
  await page.fill("#payRef", "PO-77");
  await page.click("#checkout");
  await closeReceipt();
  s = await last();
  eq(
    [s.paymentMethod, s.paymentVerified, s.payments],
    ["teremo", false, [{ method: "teremo", amount: 12.5, reference: "PO-77" }]],
    "saved as Teremo, not marked as confirmed",
  );
  await page.selectOption("#paymentMethod", "cash");
  await page.click('.tab[data-view="setup"]');
  await page.uncheck('#settingsForm [name="m_eftpos"]');
  await page.fill('#settingsForm [name="businessName"]', "Test Shop");
  await page.click('#storePanel button[type="submit"]');
  await page.waitForFunction(
    () => document.querySelector('#paymentMethod [value="eftpos"]').disabled,
  );
  ok(true, "the shop chooses its methods in Business setup");
  await page.check('#settingsForm [name="m_eftpos"]');
  await page.click('#storePanel button[type="submit"]');
  await page.waitForFunction(
    () => !document.querySelector('#paymentMethod [value="eftpos"]').disabled,
  );

  await addTea(); // the hold test below starts with something in the cart

  console.log("Receipt shows payment lines and change");
  await page.click('[data-view="sales"]');
  await page.locator(".sale-row[data-sale-id]").nth(2).click(); // the EFTPOS + cash split
  await page.waitForSelector("#receiptPanel:not(.hidden)");
  const rtext = await page.innerText("#receiptBody");
  ok(
    /EFTPOS\/card +5\.00\s+ref EF-9/.test(rtext) &&
      !/verified/i.test(rtext) &&
      /Change/.test(rtext),
    "receipt lists the EFTPOS line with its reference and the change",
  );
  await page.click("#receiptClose");

  console.log("Hold and resume");
  await page.click('[data-view="sale"]');
  ok(
    await page.isEnabled("#holdSale"),
    "Hold is enabled while the cart has items",
  );
  await page.evaluate(() => {
    cart = [];
    renderCart();
  });
  ok(await page.isDisabled("#holdSale"), "Hold is disabled for an empty cart");
  await page.click('[data-add="p1"]');
  await page.click('[data-add="p2"]');
  await page.click("#holdSale");
  await page.waitForTimeout(200);
  eq(await page.evaluate(() => cart.length), 0, "cart is empty after Hold");
  eq(await page.innerText("#heldCount"), "1", "one sale is held");
  await page.click('[data-add="p2"]');
  await page.click("#resumeSale");
  await page.click("[data-resume]");
  await page.waitForTimeout(200);
  eq(
    await page.evaluate(() => cart.length),
    1,
    "resume refused while the cart has items",
  );
  await page.click("#heldClose");
  await page.evaluate(() => {
    cart = [];
    renderCart();
  });
  await page.click("#resumeSale");
  await page.click("[data-resume]");
  await page.waitForTimeout(300);
  eq(
    await page.evaluate(() => cart.length),
    2,
    "held sale is back in the cart",
  );
  eq(await page.innerText("#heldCount"), "0", "nothing is held any more");

  console.log("Held sale survives a reload");
  await page.click("#holdSale");
  await page.waitForTimeout(200);
  await page.reload();
  await page.waitForSelector("#year");
  await page
    .waitForFunction(
      () => document.getElementById("heldCount").textContent === "1",
      null,
      { timeout: 5000 },
    )
    .catch(() => {});
  eq(
    await page.innerText("#heldCount"),
    "1",
    "held sale is still there after reload",
  );
  await page.click("#resumeSale");
  await page.click("[data-discard]");
  await page.waitForTimeout(200);
  eq(await page.innerText("#heldCount"), "0", "discarding removes it");
  await page.click("#heldClose");

  console.log("Held sale drops a product that was deleted meanwhile");
  await page.evaluate(() => {
    cart = [];
  });
  await page.click('[data-add="p1"]');
  await page.click('[data-add="p2"]');
  await page.click("#holdSale");
  await page.waitForTimeout(200);
  await page.evaluate(async () => {
    await POSDB.remove("products", "p2");
    await refresh();
  });
  await page.click("#resumeSale");
  await page.click("[data-resume]");
  await page.waitForTimeout(300);
  eq(
    await page.evaluate(() => cart.map((x) => x.id)),
    ["p1"],
    "deleted product is removed on resume",
  );

  console.log("Register counts only the cash part");
  const exp = await page.evaluate(() => {
    const open = { openedAt: 0 };
    return RegisterCore.summarize(
      open,
      [
        {
          createdAt: 5,
          paymentMethod: "split",
          total: 12.5,
          payments: [
            { method: "eftpos", amount: 5 },
            { method: "cash", amount: 7.5 },
          ],
        },
      ],
      [],
      [],
      10,
    ).cashSales;
  });
  eq(exp, 7.5, "register cash sales include only the cash part of a split");

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
