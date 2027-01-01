/* Browser test: Erase this till (js/erase-ui.js). Who may, what it asks first, that everything is gone, and the way back.
 * Not part of `npm test`: NODE_PATH=$(npm root -g) node tests/e2e/erase.e2e.js */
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
const eq = (a, b, m) => {
  assert.deepEqual(a, b, m);
  passed++;
  console.log("  ✓ " + m);
};

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://localhost:" + server.address().port + "/";
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    serviceWorkers: "block",
    acceptDownloads: true,
    viewport: { width: 390, height: 780 },
  });
  await ctx.route(
    /gstatic\.com|googleapis\.com|mwakete\.com|script\.google/,
    (r) => r.abort(),
  );
  const errors = [];
  const open = async () => {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept().catch(() => {}));
    await page.goto(url);
    await page.waitForFunction(() => window.EraseUI);
    await page.waitForTimeout(700);
    return page;
  };
  const page = await open();

  const seed = () =>
    page.evaluate(async () => {
      await TierCore.setTier(POSDB, "wholesale");
      const now = Date.now();
      const rec = {
        products: { id: "p1", name: "Tea", price: 2, stock: 5, sku: "T1" },
        sales: {
          id: "s1",
          createdAt: now,
          currency: "AUD",
          items: [{ productId: "p1", name: "Tea", unitPrice: 2, quantity: 1 }],
          total: 2,
          paymentMethod: "cash",
          paymentVerified: true,
          syncStatus: "pending",
        },
        customers: { id: "c1", name: "Trade Co", type: "trade" },
        priceLists: { id: "l1", name: "Trade" },
        payments: { id: "y1", customerId: "c1", amount: 1, createdAt: now },
        refunds: { id: "r1", saleId: "s1", createdAt: now, items: [], total: 0 },
        registers: { id: "g1", openedAt: now, closedAt: now },
        stockMoves: { id: "m1", productId: "p1", qty: 1, createdAt: now },
        suppliers: { id: "u1", name: "Supplier" },
        purchaseOrders: {
          id: "o1",
          supplierId: "u1",
          supplierName: "Supplier",
          status: "draft",
          items: [],
          createdAt: now,
        },
        quotes: { id: "q1", createdAt: now, items: [], total: 0 },
      };
      for (const [s, r] of Object.entries(rec)) await POSDB.put(s, r);
      for (const [key, value] of Object.entries({
        businessName: "Corner Shop",
        brandLink: { connectionId: "x", secret: "not-real" },
        deviceCode: "OLD1",
      }))
        await POSDB.put("settings", { key, value });
      await Photos.keepSharp("p1", "small", "data:image/png;base64,AA==");
      localStorage.setItem("mwaketeStockLink", "1");
    });
  /* Everything left on the device, in every database. */
  const left = (pg) =>
    pg.evaluate(async () => {
      const out = {};
      for (const { name } of await indexedDB.databases()) {
        const d = await new Promise((res, rej) => {
          const r = indexedDB.open(name);
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        for (const s of d.objectStoreNames)
          out[s] = await new Promise((res) => {
            const r = d.transaction(s).objectStore(s).getAll();
            r.onsuccess = () =>
              res(r.result.map((x) => x.id || x.key || x.url || "?"));
          });
        d.close();
      }
      out.local = Object.keys(localStorage);
      return out;
    });
  const show = async () => {
    await page.evaluate(() => SetupUI.open("erasePanel"));
    await page.evaluate(() => EraseUI.render());
  };
  const text = (s) => page.locator(s).innerText();
  const disabled = () => page.locator("#eraseGo").isDisabled();
  const ready = () =>
    page.waitForFunction(() => !document.getElementById("eraseGo").disabled);
  const backup = async () => {
    const [dl] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#eraseBackup"),
    ]);
    await page.waitForFunction(() =>
      /^Downloaded/.test(document.getElementById("eraseSaved").textContent),
    );
    return dl.path();
  };

  console.log("Who may");
  await seed();
  const as = (role, uid, account) =>
    page.evaluate(
      async ([r, u, a]) => {
        if (a)
          await POSDB.put("settings", { key: "productsAccount", value: a });
        FirebaseBackend.isSignedIn = () => !!r;
        FirebaseBackend.staffRole = () => r;
        FirebaseBackend.businessId = () => u;
        window.__out = 0;
        FirebaseBackend.signOut = async () => void window.__out++;
        await EraseUI.render();
      },
      [role, uid, account],
    );
  await show();
  const may = () => page.isVisible("#eraseSteps");
  ok(await may(), "a till without a cloud account: the person who set it up");
  await as("manager", "shop", "businesses/shop");
  ok(!(await may()), "a manager may not");
  ok(
    /Only the owner can erase this till/.test(await text("#eraseNo")),
    "and reads why",
  );
  await as("cashier", "shop");
  ok(!(await may()), "a cashier may not");
  await as("", "");
  ok(!(await may()), "signing out does not open it");
  await as("owner", "someone-else");
  ok(!(await may()), "nor does a cloud account of one's own");
  await as("owner", "shop");
  ok(await may(), "the owner of this till's account may");

  console.log("What it asks first");
  eq(
    await text("#eraseWhat"),
    "On this till now: 1 product, 1 sale, 1 customer, 1 purchase order.",
    "it says what is on the till",
  );
  ok(
    /not in your cloud account yet/.test(await text("#eraseUnsent")),
    "and that a sale is not in the cloud account yet",
  );
  await page.fill("#eraseWord", "ERASE");
  await page.waitForTimeout(200);
  ok(await disabled(), "the word alone is not enough");
  await page.fill("#eraseWord", "");
  const file = await backup();
  ok(await disabled(), "the backup file alone is not enough");
  await page.fill("#eraseWord", "erase");
  await ready();
  ok(!(await disabled()), "with both the button works, small letters too");
  await page.evaluate(() =>
    POSDB.put("customers", { id: "c2", name: "Came later" }),
  );
  await page.click("#eraseGo");
  await page.waitForFunction(() =>
    /Something was added/.test(
      document.getElementById("eraseSaved").textContent,
    ),
  );
  eq(
    (await left(page)).customers.sort(),
    ["c1", "c2"],
    "a record added after the backup file: nothing is erased",
  );
  const shots = process.env.SHOTS;
  const file2 = await backup();
  if (shots)
    await page
      .locator("#erasePanel")
      .screenshot({ path: path.join(shots, "erase-390.png") });
  ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "it fits on a phone",
  );

  console.log("Erase, with a second window open");
  const other = await open();
  await other.evaluate(() => (window.__old = true));
  await Promise.all([page.waitForNavigation(), page.click("#eraseGo")]);
  await page.waitForFunction(() =>
    /This till is empty/.test(document.getElementById("toast").textContent),
  );
  await other.waitForFunction(() => !window.__old);
  ok(true, "the other window starts again too");
  await other.close();
  await page.waitForTimeout(700);
  const rest = await left(page);
  const { settings, local, ...stores } = rest;
  eq(
    Object.entries(stores).filter(([, v]) => v.length),
    [],
    "no record and no photo is left in " +
      Object.keys(stores).length +
      " stores",
  );
  ok(
    !settings.some((k) =>
      ["businessName", "brandLink", "productsAccount", "lastBackupAt"].includes(
        k,
      ),
    ),
    "the name, the link and the account are gone [" + settings + "]",
  );
  ok(
    !local.includes("mwaketeStockLink") && !local.includes("erased"),
    "and the small notes of the browser [" + local + "]",
  );
  ok(
    await page.evaluate(
      () => !document.getElementById("setupCard").classList.contains("hidden"),
    ),
    "the till asks to be set up, as on the first day",
  );

  console.log("The way back");
  await page.evaluate(() => SetupUI.open("backupPanel"));
  await page.setInputFiles("#backupFile", file2);
  await page.click("#backupRestore");
  await page.waitForTimeout(2200);
  const back = await left(page);
  eq(
    [back.products, back.sales, back.customers.sort(), back.purchaseOrders],
    [["p1"], ["s1"], ["c1", "c2"], ["o1"]],
    "the backup file brings the records back",
  );
  ok(fs.existsSync(file), "each backup is a file of its own");

  console.log("With an approval PIN, and when it cannot finish");
  await page.evaluate(async () => {
    await POSDB.put("settings", {
      key: "approvalPin",
      value: (await SecurityCore.makePin("2468")).record,
    });
  });
  await page.reload();
  await page.waitForTimeout(900);
  await show();
  await backup();
  await page.fill("#eraseWord", "ERASE");
  await page.click("#eraseGo");
  await page.waitForSelector("#approvePanel:not(.hidden)");
  await page.click("#approveCancel");
  eq((await left(page)).sales, ["s1"], "without the PIN nothing happens");
  await page.evaluate(() => {
    window.__erase = POSDB.erase;
    POSDB.erase = () => Promise.reject(new Error("disk"));
  });
  await page.click("#eraseGo");
  await page.fill("#approvePin", "2468");
  await page.press("#approvePin", "Enter");
  await page.waitForFunction(() =>
    /was not erased/.test(document.getElementById("toast").textContent),
  );
  eq((await left(page)).sales, ["s1"], "a failure says so and keeps the sales");
  await page.evaluate(() => void (POSDB.erase = window.__erase));
  await page.click("#eraseGo");
  await page.fill("#approvePin", "2468");
  await Promise.all([
    page.waitForNavigation(),
    page.press("#approvePin", "Enter"),
  ]);
  await page.waitForTimeout(900);
  eq((await left(page)).sales, [], "with the PIN it is erased");

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("FAILED", e);
  process.exit(1);
});
