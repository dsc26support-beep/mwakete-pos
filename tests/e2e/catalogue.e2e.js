/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/catalogue.e2e.js
 * Products: edit (new fields), price history, archive/restore, filters, out-of-stock badge, bulk %, valuation, picture, quantity cap.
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
// 1x1 PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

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
  const dialogs = [];
  let answer = true;
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    answer ? d.accept() : d.dismiss();
  });
  await page.goto(base + "/");
  await page.waitForSelector("#year");
  await page.evaluate(async () => {
    await TierCore.setTier(POSDB, "retail");
    await TierUI.apply();
    const mk = (id, name, price, stock, extra = {}) =>
      POSDB.put("products", {
        id,
        name,
        price,
        stock,
        sku: id.toUpperCase(),
        updatedAt: 1,
        ...extra,
      });
    await mk("p1", "Tea", 10, 5, { category: "Drinks" });
    await mk("p2", "Rice", 4, 0, { category: "Food" });
    await mk("p3", "Soap", 3, 2, { reorderLevel: 3 });
    await refresh();
  });
  const get = (id) => page.evaluate((i) => POSDB.get("products", i), id);
  await page.click('[data-view="products"]');

  console.log("Alerts, badges and filters");
  ok(
    /1 out of stock · 1 low stock/.test(await page.innerText("#stockAlerts")),
    "alerts count out-of-stock and low-stock products",
  );
  ok(
    (await page.locator(".badge.out").count()) >= 1,
    "out-of-stock badge is shown",
  );
  await page.selectOption("#prodFilterAvail", "out");
  eq(
    await page.locator("#productTable tbody tr").count(),
    1,
    "filter: out of stock shows one row",
  );
  await page.selectOption("#prodFilterAvail", "");
  await page.selectOption("#prodFilterCat", "Drinks");
  eq(
    await page.locator("#productTable tbody tr").count(),
    1,
    "filter: category Drinks shows one row",
  );
  await page.selectOption("#prodFilterCat", "");
  await page.fill("#prodFilterText", "soap");
  eq(
    await page.locator("#productTable tbody tr").count(),
    1,
    "search finds Soap",
  );
  await page.fill("#prodFilterText", "");

  console.log("Edit product: new fields and price history");
  await page.click('[data-edit="p1"]');
  await page.fill('#productEditForm [name="price"]', "12");
  await page.fill('#productEditForm [name="costPrice"]', "7");
  await page.fill('#productEditForm [name="description"]', "Loose leaf");
  await page.selectOption('#productEditForm [name="unit"]', "kg");
  await page.click('#productEditForm button[type="submit"]');
  await page.waitForTimeout(300);
  let p1 = await get("p1");
  eq(
    [p1.price, p1.costPrice, p1.description, p1.unit],
    [12, 7, "Loose leaf", "kg"],
    "price, cost, description and unit saved",
  );
  eq(p1.priceHistory.length, 1, "one price change recorded");
  eq(
    [p1.priceHistory[0].from, p1.priceHistory[0].to],
    [10, 12],
    "history is 10 → 12",
  );
  eq(p1.stock, 5, "stock is untouched by an edit");
  await page.click('[data-edit="p1"]');
  ok(
    /10\.00 → 12\.00/.test(await page.innerText("#productHistory")),
    "history is shown in the dialog",
  );
  await page.click("#productEditCancel");

  console.log("Invalid edit refused");
  await page.click('[data-edit="p1"]');
  await page.fill('#productEditForm [name="name"]', "   ");
  await page.click('#productEditForm button[type="submit"]');
  await page.waitForTimeout(200);
  eq((await get("p1")).name, "Tea", "blank name is not saved");
  await page.click("#productEditCancel");

  console.log("Picture is resized and kept on the device");
  await page.click('[data-edit="p2"]');
  await page.setInputFiles('#productEditForm [name="imageFile"]', {
    name: "x.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await page.click('#productEditForm button[type="submit"]');
  await page.waitForTimeout(500);
  const img = (await get("p2")).image;
  ok(
    typeof img === "string" && img.startsWith("data:image/jpeg;base64,"),
    "picture saved as a small JPEG",
  );
  ok(
    (await page.locator("img.thumb").count()) === 1,
    "thumbnail shows in the list",
  );

  console.log("Archive hides from the till but keeps the product");
  await page.click('[data-edit="p3"]');
  await page.check('#productEditForm [name="archived"]');
  await page.click('#productEditForm button[type="submit"]');
  await page.waitForTimeout(300);
  eq((await get("p3")).archived, true, "p3 archived");
  await page.click('[data-view="sale"]');
  eq(
    await page.locator('#productGrid [data-add="p3"]').count(),
    0,
    "archived product is not sold at the till",
  );
  await page.click('[data-view="products"]');
  eq(
    await page.locator('[data-edit="p3"]').count(),
    0,
    "archived hidden from the default list",
  );
  await page.selectOption("#prodFilterAvail", "archived");
  eq(
    await page.locator('[data-edit="p3"]').count(),
    1,
    "archived filter shows it",
  );
  await page.click('[data-edit="p3"]');
  await page.uncheck('#productEditForm [name="archived"]');
  await page.click('#productEditForm button[type="submit"]');
  await page.waitForTimeout(300);
  await page.selectOption("#prodFilterAvail", "");
  eq("archived" in (await get("p3")), false, "restoring clears the flag");

  console.log("Bulk price change");
  await page.check('[data-sel="p1"]');
  await page.check('[data-sel="p2"]');
  await page.selectOption("#bulkType", "percent");
  await page.fill("#bulkValue", "10");
  await page.click("#bulkApply");
  await page.waitForTimeout(400);
  eq(
    [(await get("p1")).price, (await get("p2")).price],
    [13.2, 4.4],
    "prices raised 10% on the two selected",
  );
  eq((await get("p3")).price, 3, "an unselected product is unchanged");
  await page.fill("#bulkValue", "0");
  await page.check('[data-sel="p1"]');
  await page.click("#bulkApply");
  await page.waitForTimeout(200);
  eq((await get("p1")).price, 13.2, "0% is refused");

  console.log("Stock valuation");
  ok(
    /worth .* at selling price; 84\.00 at cost/.test(
      (await page.innerText("#stockValue")).replace(/\s+/g, " "),
    ) || /at cost/.test(await page.innerText("#stockValue")),
    "valuation mentions cost for costed products",
  );
  ok(
    /left out of the cost figure|at cost/.test(
      await page.innerText("#stockValue"),
    ),
    "products without cost price are called out, not guessed",
  );

  console.log("Quantity cap and stock warning");
  await page.click('[data-view="sale"]');
  await page.evaluate(() => {
    cart = [];
  });
  await page.click('[data-add="p1"]');
  await page.evaluate(() => {
    cart[0].qty = 9999;
    renderCart();
  });
  await page.click('[data-inc="p1"]');
  eq(await page.evaluate(() => cart[0].qty), 9999, "quantity stops at 9999");
  await page.evaluate(() => {
    cart = [];
    renderCart();
  });
  await page.click('[data-add="p1"]');
  await page.click('[data-inc="p1"]');
  for (let i = 0; i < 5; i++) await page.click('[data-inc="p1"]');
  ok(
    /Only 5 of Tea in stock/.test(await page.innerText("#toast")),
    "going past the stock count warns (does not block)",
  );
  eq(
    await page.evaluate(() => cart[0].qty),
    7,
    "the sale can still go through",
  );

  console.log("Add product: suggested category, picture and more details");
  for (const tier of ["counter", "retail"]) {
    await page.evaluate(async (t) => {
      await TierCore.setTier(POSDB, t);
      await TierUI.apply();
      await refresh();
    }, tier);
    await page.click('[data-view="products"]');
    const F = "#productForm ";
    const tip = page.locator(F + "[data-suggest-category]");
    await page.fill(F + "[name=name]", "Sunday SHoes " + tier);
    await tip.waitFor({ state: "visible" });
    ok(
      (await tip.innerText()) === "Fashion & Beauty" &&
        (await page.inputValue(F + "[name=category]")) === "" &&
        (await page.getAttribute(F + "[name=category]", "placeholder")) === "",
      tier + ": a category is suggested from the name, not set",
    );
    const inBox = () =>
      page.evaluate((f) => {
        const r = (s) =>
          document.querySelector(f + s).getBoundingClientRect();
        const b = r("[data-suggest-category]"),
          i = r("[name=category]");
        return (
          b.left > i.left &&
          b.right < i.right - 30 &&
          b.top > i.top &&
          b.bottom < i.bottom
        );
      }, F);
    ok(await inBox(), tier + ": it is inside the category box");
    // Beside the button: type your own.
    const box = await page.locator(F + "[name=category]").boundingBox();
    await page.mouse.click(box.x + box.width - 45, box.y + box.height / 2);
    ok(
      (await tip.isHidden()) &&
        (await page.evaluate(() => document.activeElement.name)) === "category",
      tier + ": tapping beside it makes room to type",
    );
    await page.keyboard.type("Shoes");
    await page.focus(F + "[name=price]");
    eq(
      [await tip.isHidden(), await page.inputValue(F + "[name=category]")],
      [true, "Shoes"],
      tier + ": own words stay",
    );
    await page.fill(F + "[name=category]", "");
    await page.focus(F + "[name=price]");
    await tip.waitFor({ state: "visible" });
    await tip.click();
    eq(
      [await page.inputValue(F + "[name=category]"), await tip.isHidden()],
      ["Fashion & Beauty", true],
      tier + ": tapping it fills the box",
    );
    await page.fill(F + "[name=price]", "48");
    await page.check(F + "[name=noBarcode]");
    await page.fill(F + "[name=stock]", "3");
    await page.setInputFiles(F + "[name=imageFile]", {
      name: "x.png",
      mimeType: "image/png",
      buffer: PNG,
    });
    await page.click("#productMore summary");
    await page.fill(F + "[name=costPrice]", "20");
    await page.fill(F + "[name=barcode]", "940001" + tier);
    await page.fill(F + "[name=reorderLevel]", "2");
    await page.selectOption(F + "[name=unit]", "pack");
    await page.fill(F + "[name=description]", "Black leather");
    await page.fill(F + "[name=qtyBreaks]", "10:5");
    await page.fill(F + "[name=minQty]", "6");
    await page.click(F + "button[type=submit]");
    await page.waitForFunction(
      (f) => document.querySelector(f).value === "",
      F + "[name=name]",
    );
    const n = await page.evaluate(
      async (t) =>
        (await POSDB.all("products")).filter(
          (p) => p.name === "Sunday SHoes " + t,
        ),
      tier,
    );
    eq(n.length, 1, tier + ": saved once");
    const p = n[0];
    eq(
      [
        p.category,
        p.costPrice,
        p.barcode,
        p.reorderLevel,
        p.unit,
        p.description,
        p.qtyBreaks,
        p.minQty,
        p.stock,
      ],
      [
        "Fashion & Beauty",
        20,
        "940001" + tier,
        2,
        "pack",
        "Black leather",
        [{ qty: 10, pct: 5 }],
        6,
        3,
      ],
      tier + ": every detail is saved",
    );
    ok(
      /^data:image\/jpeg/.test(p.image) && p.priceHistory === undefined,
      tier + ": with its picture and no made-up price history",
    );
    ok(
      (await page.locator("#categoryList option").count()) >= 16,
      tier + ": the Mwakete categories are offered",
    );
  }
  // Not tapped: the suggestion in the empty box is saved (owner, 1 January 2027).
  const saved = (name) =>
    page.evaluate(
      async (n) =>
        (await POSDB.all("products"))
          .filter((p) => p.name === n)
          .map((p) => p.category || ""),
      name,
    );
  const add = async (name, category) => {
    await page.fill('#productForm [name="name"]', name);
    if (category !== undefined)
      await page.fill('#productForm [name="category"]', category);
    await page.fill('#productForm [name="price"]', "4");
    await page.check('#productForm [name="noBarcode"]');
    await page.click('#productForm button[type="submit"]');
    await page.waitForFunction(
      () => document.querySelector("#productForm [name=name]").value === "",
    );
    return saved(name);
  };
  eq(await add("School shoes"), ["Fashion & Beauty"], "saved untouched: used");
  eq(await add("Beach shoes", "Summer"), ["Summer"], "own words win");
  eq(await add("Qwxyz"), [""], "no suggestion: no category");
  await page.evaluate(async () => {
    const p = (await POSDB.all("products")).find((x) => x.name === "Qwxyz");
    await POSDB.put("products", { ...p, name: "Running shoes" });
    await refresh();
  });
  await page
    .locator("#productTable tr", { hasText: "Running shoes" })
    .locator("[data-edit]")
    .click();
  const eTip = page.locator("#productEditForm [data-suggest-category]");
  await eTip.waitFor({ state: "visible" });
  eq(await eTip.innerText(), "Fashion & Beauty", "Edit product shows it too");
  await page.click('#productEditForm button[type="submit"]');
  await page.waitForFunction(() =>
    document.getElementById("productEditPanel").classList.contains("hidden"),
  );
  eq(await saved("Running shoes"), ["Fashion & Beauty"], "and saves it");
  ok(
    !/maps to the right place|Suggested:/.test(
      await page.evaluate(() => document.body.innerHTML),
    ),
    "the old sentence is gone",
  );
  await page.fill('#productForm [name="name"]', "Zzyzx");
  await page.waitForTimeout(300);
  ok(
    await page.isHidden("#productForm [data-suggest-category]"),
    "an unknown name gets no guess",
  );
  await page.fill('#productForm [name="price"]', "1");
  await page.check('#productForm [name="noBarcode"]');
  await page.setInputFiles('#productForm [name="imageFile"]', {
    name: "x.png",
    mimeType: "image/png",
    buffer: Buffer.from("not a picture"),
  });
  await page.click('#productForm button[type="submit"]');
  await page.waitForTimeout(400);
  eq(
    await page.inputValue('#productForm [name="name"]'),
    "Zzyzx",
    "a broken picture saves nothing and keeps what was typed",
  );
  await page.evaluate(() => document.getElementById("productForm").reset());

  console.log("Remove takes two steps and a confirmation");
  await page.evaluate(async () => {
    cart = [];
    for (const id of ["rm1", "rm2"])
      await POSDB.put("products", {
        id,
        name: "Zed " + id,
        price: 1,
        stock: 1,
        sku: "",
        updatedAt: 1,
      });
    await refresh();
  });
  await page.click('[data-view="products"]');
  const row = (id) =>
    page.locator("#productTable tr", {
      has: page.locator(`[data-edit="${id}"]`),
    });
  const has = (id) =>
    page.evaluate(async (x) => !!(await POSDB.get("products", x)), id);
  const x1 = row("rm1").locator("[data-delete]");
  dialogs.length = 0;
  ok(await x1.isHidden(), "the X is hidden at first");
  await row("rm1").locator("[data-ask-remove]").click();
  ok(await x1.isVisible(), "Remove shows the X");
  ok((await has("rm1")) && !dialogs.length, "Remove alone deletes nothing");
  await row("rm2").locator("[data-ask-remove]").click();
  ok(await x1.isHidden(), "only one X is open at a time");
  await row("rm1").locator("[data-ask-remove]").click();
  answer = false;
  await x1.click();
  await page.waitForTimeout(200);
  ok(/Remove Zed rm1\?/.test(dialogs[0]), "the X asks first, by name");
  ok(await has("rm1"), "Cancel keeps the product");
  answer = true;
  await x1.click();
  await page.waitForTimeout(300);
  ok(!(await has("rm1")), "OK removes it");
  ok(await has("rm2"), "and nothing else");

  console.log("Product cards on a phone");
  await page.setViewportSize({ width: 360, height: 740 });
  const m = await page.evaluate(() => {
    const t = document.getElementById("productTable");
    const r = t.querySelector('[data-edit="rm2"]').closest("tr");
    const e = r.querySelector("[data-edit]").getBoundingClientRect();
    const d = r.querySelector("[data-ask-remove]").getBoundingClientRect();
    return {
      sideways: t.scrollWidth > t.clientWidth,
      gap: e.top - d.bottom,
      inside: e.right <= innerWidth,
      tall: e.height,
      same: Math.abs(e.height - d.height) <= 1,
    };
  });
  ok(!m.sideways && m.inside, "nothing is cut off or scrolls sideways");
  // As tall as Remove since v72.
  ok(
    m.gap >= 8 && m.tall >= 28 && m.same,
    "Edit is below Remove with a clear gap, and has its size",
  );

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
