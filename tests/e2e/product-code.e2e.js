/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/product-code.e2e.js
 * A new product needs a barcode, or "No barcode" and then an internal SKU; no barcode twice; the Scan buttons
 * (faked camera and reader) on Add, Edit, the product search and the stock take; Counter; a file; products from before.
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
    res.writeHead(e ? 404 : 200, {
      "content-type": types[path.extname(p)] || "text/plain",
    });
    res.end(e ? "" : d);
  });
});
let passed = 0;
const ok = (c, m, seen) => {
  assert.ok(
    c,
    m + (seen === undefined ? "" : "  [" + JSON.stringify(seen) + "]"),
  );
  passed++;
  console.log("  ✓ " + m);
};
const OWN = /^MW-[2-9B-DF-HJKMNP-TV-Z]{5}$/;

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://localhost:" + server.address().port + "/";
  const browser = await chromium.launch();
  const errors = [];
  const open = async (width, camera = true) => {
    const ctx = await browser.newContext({
      viewport: { width, height: 820 },
      serviceWorkers: "block",
    });
    const page = await ctx.newPage();
    page.said = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => {
      page.said.push(d.message());
      d.accept();
    });
    await page.addInitScript((cam) => {
      window.__seen = null;
      window.__streams = 0;
      if (!cam) {
        Object.defineProperty(navigator, "mediaDevices", { value: undefined });
        return;
      }
      // The reader "sees" what window.__seen holds; a list is seen one after another.
      window.BarcodeDetector = class {
        async detect() {
          const s = window.__seen;
          const v = Array.isArray(s) ? (s.length > 1 ? s.shift() : s[0]) : s;
          return v ? [{ rawValue: v }] : [];
        }
      };
      const c = document.createElement("canvas");
      c.width = c.height = 16;
      setInterval(
        () => c.getContext("2d").fillRect(Math.random() * 16, 0, 4, 4),
        50,
      );
      navigator.mediaDevices.getUserMedia = async () => {
        window.__streams++;
        return c.captureStream(20);
      };
    }, camera);
    await page.goto(base);
    await page.waitForSelector("#year");
    await page.evaluate(async () => {
      for (const p of [
        { id: "tea", name: "Tea", price: 4, stock: 9, sku: "9310000000012" },
        {
          id: "rice",
          name: "Rice",
          price: 30,
          stock: 5,
          sku: "012345678905",
          barcode: "5550001112223",
          packs: [
            {
              id: "pack1",
              name: "Carton",
              units: 10,
              price: 280,
              sku: "7770001112223",
            },
          ],
        },
        { id: "old", name: "Old mat", price: 2, stock: 3, sku: "" },
        {
          id: "gone",
          name: "Gone",
          price: 2,
          stock: 3,
          sku: "1111222233",
          archived: true,
        },
      ])
        await POSDB.put("products", { updatedAt: 1, ...p });
      await refresh();
    });
    return page;
  };
  const tier = (page, t) =>
    page.evaluate(async (x) => {
      await TierCore.setTier(POSDB, x);
      await TierUI.apply();
      await refresh();
    }, t);
  const product = (page, name) =>
    page.evaluate(
      async (n) =>
        (await POSDB.all("products")).find((p) => p.name === n) || null,
      name,
    );
  const F = "#productForm ";
  const E = "#productEditForm ";
  const tab = (page, v) =>
    page.evaluate(
      (x) => document.querySelector('.tab[data-view="' + x + '"]').click(),
      v,
    );
  const start = async (page, name) => {
    await tab(page, "products");
    await page.fill(F + "[name=name]", name);
    await page.fill(F + "[name=price]", "3");
  };
  const save = async (page) => {
    await page.click(F + "button[type=submit]");
    await page.waitForTimeout(350);
  };
  const scan = async (page, button, code) => {
    await page.evaluate(() => (window.__seen = null));
    await page.click(button);
    await page.waitForSelector("#scanPanel:not(.hidden)");
    await page.evaluate((c) => (window.__seen = c), code);
    await page.waitForSelector("#scanPanel.hidden", { state: "attached" });
    await page.waitForTimeout(250);
  };

  for (const t of ["counter", "retail", "wholesale"]) {
    console.log("A new product in " + t);
    const page = await open(t === "counter" ? 360 : 1280);
    await tier(page, t);
    await start(page, "Biscuits");
    await save(page);
    const note = () => page.innerText(F + "[data-code-note]");
    ok(
      !(await product(page, "Biscuits")) &&
        /Scan or type the barcode/.test(await note()),
      "without a barcode it is not saved, and the form says what to do",
      await note(),
    );
    ok(
      (await page.evaluate(() => document.activeElement.name)) === "sku" &&
        (await page.inputValue(F + "[name=name]")) === "Biscuits",
      "the barcode box has the cursor, and nothing typed is lost",
    );
    await scan(page, F + "[data-scan]", "4006381333931");
    ok(
      (await page.inputValue(F + "[name=sku]")) === "4006381333931" &&
        (await note()) === "",
      "scanned with the camera: in the box, the camera closes by itself",
    );
    ok(
      await page.evaluate(
        () => document.getElementById("scanVideo").srcObject === null,
      ),
      "and the camera is off",
    );
    await save(page);
    ok(
      (await product(page, "Biscuits"))?.sku === "4006381333931",
      "saved with the barcode",
    );

    await start(page, "Pandanus mat");
    await page.check(F + "[name=noBarcode]");
    await page.waitForFunction(
      (f) => document.querySelector(f + "[name=sku]").value,
      F,
    );
    const sku = await page.inputValue(F + "[name=sku]");
    ok(
      OWN.test(sku) &&
        (await page.evaluate(
          (f) => document.querySelector(f + "[name=sku]").readOnly,
          F,
        )),
      "No barcode: an internal SKU, shown before the save",
      sku,
    );
    await save(page);
    ok((await product(page, "Pandanus mat"))?.sku === sku, "saved with it");
    ok(
      !(await page.isChecked(F + "[name=noBarcode]")) &&
        (await page.inputValue(F + "[name=sku]")) === "" &&
        !(await page.evaluate(
          (f) => document.querySelector(f + "[name=sku]").readOnly,
          F,
        )),
      "the next product is asked again",
    );
    await page.check(F + "[name=noBarcode]");
    await page.waitForTimeout(150);
    await page.uncheck(F + "[name=noBarcode]");
    ok(
      (await page.inputValue(F + "[name=sku]")) === "",
      "ticked by mistake: unticking empties the box",
    );

    await start(page, "Second tea");
    await page.fill(F + "[name=sku]", "9310000000012");
    await save(page);
    ok(
      !(await product(page, "Second tea")) &&
        /Tea already has the barcode 9310000000012/.test(await note()),
      "a barcode that another product has is not saved twice",
      await note(),
    );
    await page.click(F + "[data-code-note] button");
    ok(
      (await page.isVisible("#productEditPanel")) &&
        (await page.inputValue(E + "[name=name]")) === "Tea",
      "and that product opens",
    );
    await page.click("#productEditCancel");
    await page.fill(F + "[name=sku]", "0012345678905");
    await save(page);
    ok(
      /Rice already has/.test(await note()),
      "the same barcode with a 0 in front is the same barcode",
      await note(),
    );
    await page.fill(F + "[name=sku]", "7770001112223");
    await save(page);
    ok(
      /The Carton of Rice already has/.test(await note()),
      "a pack's barcode counts too",
      await note(),
    );
    await page.fill(F + "[name=sku]", "1111222233");
    await save(page);
    ok(
      /Gone \(archived\) already has/.test(await note()),
      "an archived product is named as such",
      await note(),
    );

    await page.fill(F + "[name=name]", "");
    await page.fill(F + "[name=sku]", "");
    await page.focus(F + "[name=sku]");
    await page.keyboard.type("4006381333948");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
    ok(
      (await page.evaluate(() => document.activeElement.name)) === "name" &&
        (await page.inputValue(F + "[name=sku]")) === "4006381333948",
      "a hardware scanner's Enter goes on to the name, and does not save",
    );

    console.log("Quick sale in " + t);
    await tab(page, "sale");
    ok(
      await page.isVisible("#scanCamera"),
      "Scan with camera stands on Quick sale",
    );
    await page.click("#scanCamera");
    await page.waitForSelector("#scanPanel:not(.hidden)");
    await page.evaluate(() => (window.__seen = "9310000000012"));
    await page.waitForTimeout(900);
    ok(
      (await page.evaluate(() => cart.reduce((n, x) => n + x.qty, 0))) === 1 &&
        (await page.isVisible("#scanPanel")),
      "it adds the product once and stays open for the next",
    );
    await page.evaluate(() => (window.__seen = null));
    await page.click("#scanClose");

    console.log("Edit in " + t);
    await tab(page, "products");
    await page.click('[data-edit="old"]');
    await page.fill(E + "[name=price]", "5");
    await page.click(E + "button[type=submit]");
    await page.waitForTimeout(350);
    ok(
      (await product(page, "Old mat")).price === 5 &&
        !(await product(page, "Old mat")).sku,
      "a product from before can be edited without a barcode",
    );
    await page.click('[data-edit="old"]');
    await page.check(E + "[name=noBarcode]");
    await page.waitForFunction(
      (f) => document.querySelector(f + "[name=sku]").value,
      E,
    );
    await page.click(E + "button[type=submit]");
    await page.waitForTimeout(350);
    const own = (await product(page, "Old mat")).sku;
    ok(OWN.test(own) && own !== sku, "or be given an internal SKU", own);
    await page.click('[data-edit="old"]');
    ok(
      await page.isChecked(E + "[name=noBarcode]"),
      "which Edit shows as such",
    );
    await scan(page, E + "[data-scan=edit]", "4006381333955");
    ok(
      !(await page.isChecked(E + "[name=noBarcode]")) &&
        (await page.isVisible("#productEditPanel")),
      "a real barcode takes its place",
    );
    await scan(page, E + "[data-scan=edit2]", "4006381333962");
    await page.click(E + "button[type=submit]");
    await page.waitForTimeout(350);
    const now = await product(page, "Old mat");
    ok(
      now.sku === "4006381333955" && now.barcode === "4006381333962",
      "both scanned in Edit",
      now,
    );
    await page.click('[data-edit="old"]');
    await page.fill(E + "[name=sku]", "9310000000012");
    await page.click(E + "button[type=submit]");
    await page.waitForTimeout(350);
    ok(
      (await product(page, "Old mat")).sku === "4006381333955" &&
        /Tea already has/.test(await page.innerText(E + "[data-code-note]")),
      "Edit does not take another product's barcode either",
    );
    await page.click("#productEditCancel");

    console.log("Find in " + t);
    await scan(page, "[data-scan=find]", "7770001112223");
    ok(
      /Rice/.test(await page.innerText("#productTable")) &&
        !/Tea/.test(await page.innerText("#productTable")),
      "scanned in Products: only that product is left",
    );
    await scan(page, "[data-scan=find]", "1111222233");
    ok(
      /Gone/.test(await page.innerText("#productTable")),
      "an archived one is found too",
    );
    page.said.length = 0;
    await scan(page, "[data-scan=find]", "8880001112223");
    ok(
      /8880001112223/.test(page.said[0] || "") &&
        (await page.inputValue(F + "[name=sku]")) === "8880001112223",
      "unknown: offered as a new product, with the barcode filled in",
    );

    if (t !== "counter") {
      console.log("Stock take in " + t);
      await tab(page, "stock");
      await scan(page, "[data-scan=take]", "0012345678905");
      ok(
        (await page.evaluate(() => document.activeElement.dataset.take)) ===
          "rice",
        "scanned: the cursor stands in that product's box",
      );
      await page.keyboard.type("4");
      await scan(page, "[data-scan=take]", "9310000000012");
      await page.keyboard.type("8");
      await page.click("#takeApply");
      await page.waitForTimeout(700);
      ok(
        (await product(page, "Rice")).stock === 4 &&
          (await product(page, "Tea")).stock === 8,
        "both counts are kept and applied",
        [
          (await product(page, "Rice")).stock,
          (await product(page, "Tea")).stock,
        ],
      );
      await page.fill("#takeFilter", "");
      await page.focus("#takeFilter");
      await page.keyboard.type("9310000000012");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(250);
      ok(
        (await page.evaluate(() => document.activeElement.dataset.take)) ===
          "tea",
        "a hardware scanner does the same",
      );
    }
    await page.context().close();
  }

  console.log("The camera reads wrong once");
  let page = await open(390);
  await start(page, "Soap");
  await scan(page, F + "[data-scan]", [
    "4006381333000",
    "4006381333979",
    "4006381333979",
  ]);
  ok(
    (await page.inputValue(F + "[name=sku]")) === "4006381333979",
    "a code counts when it is read twice alike",
  );
  await page.click(F + "[data-scan]");
  await page.waitForSelector("#scanPanel:not(.hidden)");
  const streams = await page.evaluate(() => window.__streams);
  await page.evaluate(() => (window.__seen = null));
  await page.click("#scanClose");
  await page.evaluate(() => {
    const b = document.querySelector("#productForm [data-scan]");
    b.click();
    b.click();
  });
  await page.waitForSelector("#scanPanel:not(.hidden)");
  ok((await page.evaluate(() => window.__streams)) === streams + 1, "tapped twice: the camera starts once");
  await page.click("#scanClose");
  ok(
    (await page.inputValue(F + "[name=sku]")) === "4006381333979",
    "closed without a scan: the box stays as it was",
  );

  console.log("A file");
  await page.evaluate(
    () =>
      ((
        document
          .querySelector('#csvFile, [type=file][accept*="csv"]')
          .closest("details") || {}
      ).open = true),
  );
  await page.setInputFiles('#csvFile, [type=file][accept*="csv"]', {
    name: "p.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "name,price,stock,barcode\nRope,5,2,\nBucket,6,3,4006381333986\nBasket,7,1,\n",
    ),
  });
  await page.waitForTimeout(500);
  await page.click("#csvImport");
  await page.waitForTimeout(600);
  const [rope, bucket, basket] = [
    await product(page, "Rope"),
    await product(page, "Bucket"),
    await product(page, "Basket"),
  ];
  ok(
    OWN.test(rope.sku) &&
      OWN.test(basket.sku) &&
      rope.sku !== basket.sku &&
      bucket.sku === "4006381333986",
    "without a barcode: an internal SKU, without a question",
    [rope.sku, bucket.sku, basket.sku],
  );

  console.log("Every width");
  for (const w of [320, 390, 768, 1280]) {
    page = await open(w);
    await tier(page, "wholesale");
    for (const v of ["products", "stock", "sale"]) {
      await tab(page, v);
      await page.waitForTimeout(150);
      ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        v + " fits at " + w,
      );
    }
    await tab(page, "products");
    await page.click('[data-edit="tea"]');
    const g = await page.evaluate(() =>
      [...document.querySelectorAll("#productEditForm .code-box")].map((b) => [
        b.querySelector("input").getBoundingClientRect().width,
        b.querySelector("button").getBoundingClientRect().height,
        b.scrollWidth - b.clientWidth,
      ]),
    );
    ok(
      g.every((x) => x[0] >= 120 && x[1] >= 36 && x[2] <= 0),
      "Edit at " + w + ": room for the number, and a button to tap",
      g,
    );
    if (process.env.SHOTS)
      await page.screenshot({
        path: path.join(process.env.SHOTS, "code-edit-" + w + ".png"),
      });
    await page.click("#productEditCancel");
    await page.fill(F + "[name=name]", "Pandanus mat");
    await page.check(F + "[name=noBarcode]");
    await page.waitForTimeout(150);
    await page.evaluate(() =>
      window.scrollTo(
        0,
        document.getElementById("productForm").getBoundingClientRect().top +
          scrollY -
          90,
      ),
    );
    if (process.env.SHOTS)
      await page.screenshot({
        path: path.join(process.env.SHOTS, "code-add-" + w + ".png"),
      });
    await page.context().close();
  }

  console.log("No camera");
  page = await open(1280, false);
  await tab(page, "products");
  await page.waitForFunction(() => !document.querySelector("[data-scan]")); // taken away when the till has started
  ok(
    (await page.locator("[data-scan]").count()) === 0 &&
      (await page.isVisible(F + "[name=noBarcode]")),
    "no Scan buttons; typing and No barcode still work",
  );

  ok(!errors.length, "no page errors", errors);
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
