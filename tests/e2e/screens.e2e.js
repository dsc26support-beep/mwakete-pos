/* Browser test: what the SCREENS show and keep while things arrive in the background (a stock update, the end of a sync,
 * the lock). The numbers themselves are tested elsewhere. Written after the screen check of 31 December 2026.
 * Not part of `npm test`: NODE_PATH=$(npm root -g) node tests/e2e/screens.e2e.js */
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
  ".png": "image/png",
  ".webmanifest": "application/json",
};
const server = http.createServer((req, res) => {
  let p = req.url.split("?")[0];
  if (p === "/") p = "/index.html";
  fs.readFile(path.join(root, p), (e, d) => {
    res.writeHead(e ? 404 : 200, {
      "content-type": types[path.extname(p)] || "text/plain",
    });
    res.end(e ? "" : d);
  });
});
let passed = 0;
const eq = (a, b, m) => {
  assert.deepEqual(a, b, m);
  passed++;
  console.log("  ✓ " + m);
};

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const page = await ctx.newPage();
  await require("../helpers/open-setup")(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto("http://localhost:" + server.address().port + "/");
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    await TierCore.setTier(POSDB, "wholesale");
    await TierUI.apply();
    for (const [id, name] of [
      ["socks", "Socks"],
      ["rice", "Rice"],
    ])
      await POSDB.put("products", {
        id,
        name,
        price: 5,
        stock: 58,
        sku: id,
        category: "Food",
        reorderLevel: 5,
        updatedAt: 1,
      });
    await refresh();
  });
  const open = async (v) => {
    await page.evaluate(
      (x) => document.querySelector('.tab[data-view="' + x + '"]').click(),
      v,
    );
    await page.waitForTimeout(200);
  };
  // As js/stock-link.js does when a change came from mwakete.com, and as js/sync.js does at the end of a sync.
  const stockUpdate = async (change) => {
    await page.evaluate(async (c) => {
      await POSDB.update("products", "socks", (cur) => ({ ...cur, ...c }));
      await refreshProducts();
    }, change);
    await page.waitForTimeout(150);
  };
  const syncEnds = async () => {
    await page.evaluate(() => refresh());
    await page.waitForTimeout(150);
  };
  const value = (sel) => page.locator(sel).first().inputValue();
  const picks = (v) =>
    page.evaluate(
      (x) =>
        [...document.querySelectorAll("#view-" + x + " select option")]
          .map((o) => o.textContent)
          .filter((t) => /ocks/.test(t)),
      v,
    );

  console.log("A page is current when it is opened");
  await open("sale");
  await stockUpdate({ name: "Fresh socks", price: 7.5, stock: 33 });
  await open("stock");
  eq(
    await picks("stock"),
    ["Fresh socks (33 in stock)"],
    "Stock: the new name and count",
  );
  eq(
    await page
      .locator("#takeTable tr", { hasText: "Fresh socks" })
      .locator("td")
      .nth(1)
      .innerText(),
    "33",
    "Stock take: the new count on record",
  );
  await open("purchasing");
  eq(await picks("purchasing"), ["Fresh socks"], "Purchasing: the new name");
  await open("quotes");
  eq(await picks("quotes"), ["Fresh socks"], "Quotes: the new name");
  await page.selectOption("#quoteProduct", "rice");
  await page.selectOption("#quoteProduct", "socks");
  eq(await value("#quotePrice"), "7.5", "Quotes: the new price is filled in");

  console.log("And while it is open");
  await stockUpdate({ price: 8 });
  eq(
    await value("#quotePrice"),
    "8",
    "Quotes: a price that was filled in follows",
  );
  await page.fill("#quotePrice", "6.25");
  await stockUpdate({ price: 9 });
  eq(
    await value("#quotePrice"),
    "6.25",
    "Quotes: a price that was typed stays",
  );
  await open("products");
  await stockUpdate({ stock: 0 });
  eq(
    /Fresh socks/.test(await page.locator("#productTable").innerText()),
    true,
    "Products: the list is not empty",
  );
  eq(
    /Fresh socks/.test(await page.locator("#lowStockList").textContent()),
    true,
    "Products: the low stock list has it",
  );

  console.log("The cursor stays in the stock take");
  await open("stock");
  for (const [what, arrive] of [
    ["a stock update", () => stockUpdate({ stock: 21 })],
    ["the end of a sync", syncEnds],
    [
      "a new name, so another order",
      () => stockUpdate({ name: "Zebra socks" }),
    ],
  ]) {
    await page.fill('[data-take="socks"]', "");
    await page.locator('[data-take="socks"]').focus();
    await page.keyboard.type("4");
    await arrive();
    await page.keyboard.type("2");
    eq(await value('[data-take="socks"]'), "42", "4, " + what + ", 2: 42");
  }
  await page.click("#takeApply");
  await page.waitForTimeout(500);
  eq(
    (await page.evaluate(() => POSDB.get("products", "socks"))).stock,
    42,
    "applied: 42",
  );
  eq(
    await value('[data-take="socks"]'),
    "",
    "the counts are gone after they were applied",
  );

  console.log("Business setup keeps what was not saved yet");
  await open("setup");
  await page.fill('#settingsForm [name="businessName"]', "Teitoi Store");
  await page.selectOption('#settingsForm [name="stockGuard"]', "block");
  await page.locator('#settingsForm [name="productPhotos"]').uncheck();
  await page.fill('#deviceForm [name="deviceName"]', "Counter 1");
  await syncEnds();
  eq(
    [
      await value('#settingsForm [name="businessName"]'),
      await value('#settingsForm [name="stockGuard"]'),
      await page.locator('#settingsForm [name="productPhotos"]').isChecked(),
      await value('#deviceForm [name="deviceName"]'),
    ],
    ["Teitoi Store", "block", false, "Counter 1"],
    "a sync ends: nothing typed is lost",
  );
  await page.evaluate(() =>
    POSDB.put("settings", { key: "cashRounding", value: 0.05 }),
  );
  await syncEnds();
  eq(
    await value('#settingsForm [name="cashRounding"]'),
    "0.05",
    "a box nobody touched shows what is saved",
  );
  await page.locator('#settingsForm button[type="submit"]').click();
  await page.waitForTimeout(400);
  eq(
    (await page.evaluate(() => POSDB.get("settings", "businessName"))).value,
    "Teitoi Store",
    "saved",
  );
  await page.evaluate(() =>
    POSDB.put("settings", {
      key: "businessName",
      value: "Name from mwakete.com",
    }),
  );
  await syncEnds();
  eq(
    await value('#settingsForm [name="businessName"]'),
    "Name from mwakete.com",
    "after saving, the box follows again",
  );

  console.log("The lock covers every open window");
  await page
    .locator('#pinForm [name="pin"], input[name="pin"]')
    .first()
    .fill("2468");
  await page.evaluate(() =>
    document.querySelector('input[name="pin"]').closest("form").requestSubmit(),
  );
  await page.waitForTimeout(1200);
  await open("sale");
  await page.evaluate(() =>
    document.querySelector('[data-add="rice"]').click(),
  );
  await page.evaluate(() => document.getElementById("checkout").click());
  await page.waitForSelector("#receiptPanel:not(.hidden)");
  await page.evaluate(() => document.getElementById("lockNow").click());
  await page.waitForSelector("#lockScreen:not(.hidden)");
  const left = await page.evaluate(() => {
    const lock = document.getElementById("lockScreen");
    const out = [];
    for (const m of document.querySelectorAll(".modal")) {
      if (m === lock) continue;
      const was = m.classList.contains("hidden");
      m.classList.remove("hidden");
      for (const e of m.querySelectorAll("button,input,a,select,textarea")) {
        const b = e.getBoundingClientRect();
        if (
          b.width &&
          m.contains(
            document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2),
          )
        )
          out.push(m.id + ": " + e.textContent.trim());
      }
      m.classList.toggle("hidden", was);
    }
    return out;
  });
  eq(left, [], "no button of any window can be used");
  eq(
    await page.evaluate(
      () =>
        getComputedStyle(document.getElementById("lockScreen")).backgroundColor,
    ),
    "rgb(14, 39, 72)",
    "and nothing shows through",
  );
  for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
  eq(
    await page.evaluate(() =>
      document.getElementById("lockScreen").contains(document.activeElement),
    ),
    true,
    "Tab stays in the lock",
  );
  await page.fill("#lockPin", "2468");
  await page.click('#lockForm button[type="submit"]');
  await page.waitForSelector("#lockScreen.hidden", { state: "attached" });
  eq(
    await page.locator("#receiptPanel").isVisible(),
    true,
    "unlocked: the receipt is still there",
  );
  await page.evaluate(() =>
    document.getElementById("receiptPanel").classList.add("hidden"),
  );

  console.log("A small phone, and a product with a very long name");
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(async () => {
    await POSDB.put("products", {
      id: "long",
      name: "Supercalifragilisticexpialidocious fishing line 0.45 mm / 100 m (blue)",
      price: 12345.67,
      stock: 123456,
      sku: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
      updatedAt: 1,
    });
    await refresh();
  });
  const wide = [];
  for (const v of await page.evaluate(() =>
    [...document.querySelectorAll(".tab[data-view]:not(.hidden)")].map(
      (t) => t.dataset.view,
    ),
  )) {
    await open(v);
    if (
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth + 1,
      )
    )
      wide.push(v);
  }
  eq(wide, [], "no page is wider than the phone");

  eq(errors, [], "no page errors");
  console.log("\n" + passed + " checks passed");
  await browser.close();
  server.close();
})().catch((e) => {
  console.error("\nFAILED: " + e.message);
  process.exit(1);
});
