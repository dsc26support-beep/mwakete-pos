/* Browser test: one damaged record does not stop the till (part() in js/app.js). For every kind of record, damaged in two
 * ways: the till starts, sells, keeps its PIN lock, makes a backup file and can be erased; and it says which part is not
 * working. Until 1 January 2027 a purchase order without its lines stopped everything after it.
 * Not part of `npm test`: NODE_PATH=$(npm root -g) node tests/e2e/damaged.e2e.js */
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
const ok = (c, m) => {
  assert.ok(c, m);
  passed++;
  console.log("  ✓ " + m);
};
const STORES = [
  "products",
  "sales",
  "customers",
  "priceLists",
  "payments",
  "refunds",
  "registers",
  "stockMoves",
  "suppliers",
  "purchaseOrders",
  "quotes",
];
const SETTINGS = ["cartDraft", "auditLog", "payMethods", "heldSales"];

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://localhost:" + server.address().port + "/";
  const browser = await chromium.launch();

  /* A Wholesale till with one good product, a PIN lock, and the damaged record. */
  async function till(store, record) {
    const ctx = await browser.newContext({
      serviceWorkers: "block",
      acceptDownloads: true,
      viewport: { width: 1280, height: 900 },
    });
    await ctx.route(
      /gstatic\.com|googleapis\.com|mwakete\.com|script\.google/,
      (r) => r.abort(),
    );
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept().catch(() => {}));
    await page.goto(url);
    await page.waitForTimeout(400);
    await page.evaluate(
      async ([s, r]) => {
        await TierCore.setTier(POSDB, "wholesale");
        await POSDB.put("products", {
          id: "good",
          name: "Good tea",
          price: 2,
          stock: 50,
          sku: "GOOD1",
        });
        await POSDB.put("settings", {
          key: "pinRecord",
          value: (await SecurityCore.makePin("2468", undefined, 100000)).record,
        });
        if (s) await POSDB.put(s, r);
      },
      [store, record],
    );
    await page.reload();
    await page.waitForFunction(
      () => document.querySelector("#helpList")?.children.length > 0,
      null,
      { timeout: 10000 },
    );
    await page.waitForTimeout(300);
    return { ctx, page };
  }
  const unlock = async (page) => {
    await page.waitForSelector("#lockScreen:not(.hidden)", { timeout: 4000 });
    await page.fill("#lockPin", "2468");
    await page.press("#lockPin", "Enter");
    await page.waitForSelector("#lockScreen", { state: "hidden" });
  };
  async function works(name, store, record) {
    const { ctx, page } = await till(store, record);
    const step = { at: "PIN lock" };
    try {
      await unlock(page);
      step.at = "sale";
      await page.click('.tab[data-view="sale"]');
      await page.click('[data-add="good"]');
      await page.click("#checkout");
      await page.waitForFunction(async () =>
        (await POSDB.all("sales")).some((s) =>
          [s.items].flat().some((i) => i && i.productId === "good"),
        ),
      );
      step.at = "backup";
      await page.reload();
      await unlock(page);
      await page.evaluate(() => SetupUI.open("backupPanel"));
      const [dl] = await Promise.all([
        page.waitForEvent("download", { timeout: 5000 }),
        page.click("#backupDownload"),
      ]);
      const doc = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
      assert.ok(doc.stores.products.some((p) => p.id === "good"));
      step.at = "erase";
      await page.evaluate(() => SetupUI.open("erasePanel"));
      await page.waitForSelector("#eraseSteps:not(.hidden)", { timeout: 4000 });
      step.at = "the record is kept";
      if (store)
        assert.ok(
          await page.evaluate(
            ([s, k]) => POSDB.get(s, k).then(Boolean),
            [store, record.id || record.key],
          ),
        );
    } catch (e) {
      throw new Error(name + ": " + step.at + ": " + e.message);
    }
    const note = await page.evaluate(() =>
      document.getElementById("brokenParts").classList.contains("hidden")
        ? ""
        : document.getElementById("brokenText").textContent,
    );
    await ctx.close();
    return note;
  }

  console.log("Nothing damaged");
  ok((await works("good", "")) === "", "no message, and everything works");

  console.log("A damaged record of every kind");
  const jobs = [];
  for (const s of STORES) {
    jobs.push([s + ", only an id", s, { id: "bad" }]);
    jobs.push([
      s + ", wrong kinds of fields",
      s,
      {
        id: "bad",
        name: 5,
        price: "x",
        createdAt: "x",
        items: "none",
        lines: 7,
        packs: 3,
        total: {},
        status: 9,
      },
    ]);
  }
  for (const k of SETTINGS)
    for (const value of ["damaged", [null], { a: 1 }])
      jobs.push([
        "setting " + k + " " + JSON.stringify(value),
        "settings",
        { key: k, value },
      ]);
  const notes = {},
    failed = [];
  const next = async () => {
    for (let j; (j = jobs.shift());)
      await works(...j).then(
        (n) => {
          notes[j[0]] = n;
          ok(true, j[0] + (n ? " [" + n.split(".")[0] + "]" : ""));
        },
        (e) => failed.push(e.message.split("\n")[0]),
      );
  };
  await Promise.all(Array.from({ length: 6 }, next));
  assert.deepEqual(failed, [], "every one of them");
  ok(
    /Purchasing/.test(notes["purchaseOrders, only an id"]),
    "a purchase order without lines: the message names Purchasing",
  );

  console.log("What the person sees");
  const { ctx, page } = await till("purchaseOrders", { id: "bad" });
  await unlock(page);
  const seen = await page.locator("#brokenParts").innerText();
  ok(
    /Not working now: Purchasing\. The rest of the till works, and nothing was deleted/.test(
      seen.replace(/\s+/g, " "),
    ),
    "in plain words [" + seen.replace(/\s+/g, " ") + "]",
  );
  if (process.env.SHOTS)
    for (const w of [390, 1280]) {
      await page.setViewportSize({ width: w, height: 760 });
      await page.waitForTimeout(600); // the cart slides away
      await page.screenshot({
        path: path.join(process.env.SHOTS, "broken-" + w + ".png"),
      });
      ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "it fits at " + w,
      );
    }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.click("#brokenParts button");
  await page.waitForFunction(() =>
    /Could not open: .*\(Purchasing\)/.test(
      document.getElementById("diagText").textContent,
    ),
  );
  ok(true, "the button opens Diagnostics, with the reason in it");
  await page.evaluate(async () => {
    for (let i = 0; i < 4; i++) await refresh();
  });
  ok(
    (await page.evaluate(
      async () =>
        (await POSDB.get("settings", "errorLog")).value.filter(
          (e) => e.where === "Purchasing",
        ).length,
    )) === 1,
    "it is noted once, not at every refresh",
  );
  await page.evaluate(async () => {
    await POSDB.remove("purchaseOrders", "bad");
  });
  await page.reload();
  await unlock(page);
  ok(
    await page.evaluate(() =>
      document.getElementById("brokenParts").classList.contains("hidden"),
    ),
    "once the record is right and the till is opened again, the message is gone",
  );
  await ctx.close();

  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("FAILED", e);
  process.exit(1);
});
