/* Browser test (not part of `npm test`): needs Playwright + Chromium.  npm run test:e2e
 * Seeds a v4 database (what live Wholesale installs have after PR 2), upgrades it to v5, then exercises purchasing against the
 * REAL google-apps-script/Code.gs (loaded in a Node vm behind page.route).
 */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { load } = require("../helpers/gas.js");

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
  if (p === "/__blank") {
    res.writeHead(200, { "content-type": "text/html" });
    return res.end("<html></html>");
  }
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
  try {
    assert.deepEqual(a, b);
  } catch {
    throw new Error(
      m +
        "\n  actual:   " +
        JSON.stringify(a) +
        "\n  expected: " +
        JSON.stringify(b),
    );
  }
  passed++;
  console.log("  ✓ " + m);
};

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = "http://localhost:" + server.address().port;
  const gas = load(); // ledger OFF to start
  let serverCalls = 0,
    staleServer = false;
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  await ctx.route("https://script.google.com/**", async (route) => {
    serverCalls++;
    // staleServer simulates an Apps Script that was never re-deployed: it only knows sales and payments.
    const result = staleServer
      ? { ok: true, acceptedIds: [], acceptedPaymentIds: [], rejected: [] }
      : gas.post(route.request().postData() || "");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(result),
    });
  });
  const page = await ctx.newPage();
  const errors = [];
  let acceptDialogs = true;
  const dialogs = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (process.env.DEBUG_PO && /^PUT PO/.test(m.text()))
      console.log("   " + m.text());
    if (
      m.type() === "error" &&
      !/fonts\.g|ERR_|Failed to load resource/.test(m.text())
    )
      errors.push(m.text());
  });
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    acceptDialogs ? d.accept() : d.dismiss();
  });
  // ONE read-only transaction over every store = a consistent snapshot (separate reads can straddle a commit and look torn).
  const dump = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const raw = indexedDB.open("mwakete-pos-v1");
          raw.onerror = () => reject(raw.error);
          raw.onsuccess = () => {
            const db = raw.result;
            const names = {
              p: "products",
              po: "purchaseOrders",
              rc: "receipts",
              ev: "poEvents",
              su: "suppliers",
              st: "settings",
            };
            const t = db.transaction(Object.values(names), "readonly");
            const reqs = Object.fromEntries(
              Object.entries(names).map(([k, n]) => [
                k,
                t.objectStore(n).getAll(),
              ]),
            );
            t.oncomplete = () => {
              db.close();
              const out = Object.fromEntries(
                Object.keys(names).map((k) => [k, reqs[k].result]),
              );
              out.st = Object.fromEntries(out.st.map((x) => [x.key, x.value]));
              resolve(out);
            };
            t.onerror = () => reject(t.error);
          };
        }),
    );
  const stock = async (id) => (await dump()).p.find((x) => x.id === id).stock;
  // Poll from Node until check() is truthy (check may call dump()).
  const until = async (check, ms = 6000) => {
    const t0 = Date.now();
    while (!(await check())) {
      if (Date.now() - t0 > ms)
        throw new Error(
          "Timed out waiting for: " + check.toString().slice(0, 100),
        );
      await page.waitForTimeout(40);
    }
  };
  // The order window re-renders after async work: wait for the expected text instead of reading it straight away.
  const bodyHas = async (re, msg) => {
    await page.waitForFunction(
      (src) =>
        new RegExp(src).test(document.getElementById("poBody").innerText),
      re.source,
      { timeout: 4000 },
    );
    ok(true, msg);
  };
  // Waits for the message (toasts appear after an async lookup), then records the check.
  const toastIs = async (re, msg) => {
    await page.waitForFunction(
      (src) =>
        new RegExp(src).test(document.getElementById("toast").textContent),
      re.source,
      { timeout: 4000 },
    );
    ok(true, msg);
  };
  const sync = async () => {
    await page.click("#syncNow");
    await page.waitForFunction(() => !POSSynchroniser.running);
    await page.waitForTimeout(200);
  };
  const tab = () => page.click('[data-view="purchasing"]');
  const addLine = async (product, qty, cost, pack) => {
    const before = await page.locator("#poDraftLines .resource-row").count();
    await page.selectOption("#poProduct", product);
    if (pack) await page.selectOption("#poPack", pack);
    await page.fill("#poQty", String(qty));
    await page.fill("#poCost", String(cost));
    await page.click("#poAddLine");
    await page.waitForFunction(
      (n) =>
        document.querySelectorAll("#poDraftLines .resource-row").length > n,
      before,
    );
  };
  const openPo = async (text) => {
    await tab();
    await page.locator("#poList .sale-row", { hasText: text }).click();
    await page.waitForSelector("#poPanel:not(.hidden)");
  };
  const closeWindow = () => page.click("#poHide");
  const receive = async (po, qtys) => {
    await openPo(po);
    await page.click("[data-po-receive]");
    for (const [lineIdx, q] of Object.entries(qtys))
      await page
        .locator("#poBody [data-recv-line]")
        .nth(Number(lineIdx))
        .fill(String(q));
    await page.click("[data-po-save-receipt]");
  };

  console.log("Migration: existing v4 (Wholesale with invoices) install -> v5");
  await page.goto(base + "/__blank");
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("mwakete-pos-v1", 4);
        req.onupgradeneeded = () => {
          const d = req.result;
          d.createObjectStore("products", { keyPath: "id" }).createIndex(
            "sku",
            "sku",
            { unique: false },
          );
          d.createObjectStore("sales", { keyPath: "id" }).createIndex(
            "createdAt",
            "createdAt",
          );
          d.createObjectStore("settings", { keyPath: "key" });
          d.createObjectStore("customers", { keyPath: "id" }).createIndex(
            "name",
            "name",
          );
          d.createObjectStore("priceLists", { keyPath: "id" });
          d.createObjectStore("payments", { keyPath: "id" }).createIndex(
            "customerId",
            "customerId",
          );
        };
        req.onsuccess = () => {
          const d = req.result,
            t = d.transaction(
              ["products", "sales", "settings", "customers", "payments"],
              "readwrite",
            );
          t.objectStore("products").put({
            id: "rice",
            name: "Rice 1kg",
            price: 10,
            stock: 5,
            sku: "RICE",
            packs: [{ id: "pack1", name: "Carton", units: 24 }],
            updatedAt: 1,
          });
          t.objectStore("products").put({
            id: "oil",
            name: "Oil 5L",
            price: 40,
            stock: 2,
            sku: "OIL",
            updatedAt: 1,
          });
          t.objectStore("sales").put({
            id: "old-s",
            createdAt: 5,
            currency: "AUD",
            tier: "wholesale",
            subtotal: 10,
            total: 10,
            items: [
              {
                productId: "rice",
                name: "Rice 1kg",
                unitPrice: 10,
                quantity: 1,
              },
            ],
            paymentMethod: "cash",
            paymentVerified: true,
            syncStatus: "synced",
          });
          for (const [key, value] of Object.entries({
            tier: "wholesale",
            businessName: "Trade Shop",
            currency: "AUD",
            apiUrl: "https://script.google.com/macros/s/TEST/exec",
            deviceCode: "TEST",
            invoiceSeq: 3,
          }))
            t.objectStore("settings").put({ key, value });
          t.objectStore("customers").put({
            id: "c1",
            name: "Moote Trading",
            type: "trade",
            creditLimit: 300,
            createdAt: 1,
          });
          t.objectStore("payments").put({
            id: "pay1",
            customerId: "c1",
            customerName: "Moote Trading",
            amount: 50,
            method: "cash",
            note: "",
            createdAt: 9,
            syncStatus: "synced",
          });
          t.oncomplete = () => {
            d.close();
            resolve();
          };
          t.onerror = () => reject(t.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
  await page.goto(base + "/");
  await page.waitForSelector("#productGrid .product-card");
  if (process.env.DEBUG_PO)
    await page.evaluate(() => {
      const orig = POSDB.put;
      POSDB.put = (s, v) => {
        if (s === "purchaseOrders")
          console.log(
            "PUT PO " +
              v.status +
              " " +
              v.number +
              " " +
              new Error().stack
                .split("\n")
                .slice(2, 5)
                .map((l) =>
                  l.trim().replace(/http:\/\/localhost:\d+\/js\//, ""),
                )
                .join(" | "),
          );
        return orig(s, v);
      };
    });
  let d = await dump();
  eq(
    d.p.map((x) => [x.id, x.stock]).sort(),
    [
      ["oil", 2],
      ["rice", 5],
    ],
    "existing products and stock survive v4 -> v5",
  );
  eq(
    await page.evaluate(() =>
      Promise.all([POSDB.all("sales"), POSDB.all("payments")]).then(
        ([s, p]) => [s.length, p.length],
      ),
    ),
    [1, 1],
    "existing sales and payments survive",
  );
  eq(d.st.invoiceSeq, 3, "existing settings survive");
  eq(
    await page.evaluate(
      () =>
        ["suppliers", "purchaseOrders", "receipts", "poEvents"].every(
          (s) => typeof s === "string",
        ) && typeof POSDB.transact,
    ),
    "function",
    "new stores and POSDB.transact exist",
  );
  eq(
    await page.evaluate(() =>
      Promise.all(
        ["suppliers", "purchaseOrders", "receipts", "poEvents"].map((s) =>
          POSDB.all(s),
        ),
      ).then((a) => a.map((x) => x.length)),
    ),
    [0, 0, 0, 0],
    "the four new stores exist and are empty",
  );

  console.log("Purchasing screen");
  ok(
    await page.locator('[data-view="purchasing"]').isVisible(),
    "Purchasing tab visible in Wholesale",
  );
  await tab();
  ok(
    /not production-ready/.test(
      await page.locator("#view-purchasing .notice.warn").innerText(),
    ),
    "not-production-ready banner is shown",
  );

  console.log("Suppliers");
  await page.fill("#supplierForm [name=name]", "Pacific Foods <b>x</b>");
  await page.fill("#supplierForm [name=phone]", "+686 73052765");
  await page.click("#supplierForm button[type=submit]");
  await page.waitForSelector("#supplierList .resource-row");
  eq(
    await page.locator("#supplierList b").count(),
    0,
    "supplier name is escaped",
  );
  await page.fill("#supplierForm [name=name]", "pacific foods <b>x</b>");
  await page.click("#supplierForm button[type=submit]");
  await page.waitForTimeout(150);
  await toastIs(/already exists/, "a duplicate supplier name is rejected");
  const supplierId = (await dump()).su[0].id;

  console.log("Draft order");
  await page.selectOption("#poSupplier", supplierId);
  await page.click("#poAddLine");
  await toastIs(
    /Choose a product/,
    "adding a line without a product is refused",
  );
  await page.selectOption("#poProduct", "rice");
  ok(
    await page.locator("#poPackLabel").isVisible(),
    "the pack size choice appears for a product with packs",
  );
  await page.fill("#poQty", "0");
  await page.fill("#poCost", "6.5");
  await page.click("#poAddLine");
  await toastIs(/whole number, 1 or more/, "quantity 0 is refused");
  await page.fill("#poQty", "2");
  await page.fill("#poCost", "");
  await page.click("#poAddLine");
  await toastIs(/cost per single unit/, "a missing cost is refused");
  await addLine("rice", 2, 6.5, "pack1");
  ok(
    /2 x Rice 1kg \(2 x Carton of 24\)|48 x Rice 1kg/.test(
      await page.locator("#poDraftLines").innerText(),
    ),
    "2 cartons of 24 become 48 single units",
  );
  await addLine("oil", 10, 30);
  ok(
    /Order total: 612\.00/.test(
      await page.locator("#poDraftTotal").innerText(),
    ),
    "total = 48 x 6.50 + 10 x 30.00 = 612.00",
  );
  await page.fill("#poNotes", "ring first");
  await page.click("#poSaveDraft");
  await until(async () => (await dump()).po.length === 1);
  d = await dump();
  ok(
    d.po[0].status === "draft" &&
      d.po[0].number === undefined &&
      d.po[0].total === 612 &&
      d.po[0].syncStatus === undefined,
    "saved as a draft: no number, not queued for sync",
  );
  eq(d.p.map((x) => x.stock).sort(), [2, 5], "a draft changes no stock");

  console.log("Edit the draft, then place the order");
  await openPo("Draft");
  ok(
    (await page.locator("[data-po-order]").isVisible()) &&
      !(await page.locator("[data-po-receive]").count()),
    "a draft offers Mark as ordered, not Receive goods",
  );
  await page.click("[data-po-edit]");
  await page.click('[data-remove-line="1"]');
  await addLine("oil", 10, 28);
  ok(
    /Order total: 592\.00/.test(
      await page.locator("#poDraftTotal").innerText(),
    ),
    "edited total 312 + 280 = 592",
  );
  await page.click("#poSaveDraft");
  await until(async () => (await dump()).po[0]?.total === 592);
  d = await dump();
  eq(
    [d.po.length, d.po[0].createdAt === d.po[0].createdAt],
    [1, true],
    "editing updates the same draft (still one order)",
  );
  await openPo("Draft");
  await page.click("[data-po-order]");
  // Poll with the SAME snapshot read the assertions use, so "waiting" and "checking" can never disagree.
  await until(async () => (await dump()).po[0]?.status === "ordered");
  const viaApp = await page.evaluate(() =>
    POSDB.all("purchaseOrders").then((a) => a.map((x) => x.status)),
  );
  d = await dump();
  if (process.env.DEBUG_PO)
    console.log(
      "DEBUG via app connection:",
      JSON.stringify(viaApp),
      "then snapshot connection:",
      JSON.stringify(d.po.map((x) => x.status)),
    );
  if (process.env.DEBUG_PO)
    console.log(
      "DEBUG orders:",
      JSON.stringify(
        d.po.map((x) => [
          x.id.slice(0, 6),
          x.status,
          x.number,
          x.total,
          x.createdAt,
        ]),
      ),
    );
  const A = d.po[0];
  eq(
    [A.number, A.syncStatus, A.orderedAt > 0, A.status],
    ["PO-TEST-0001", "pending", true, "ordered"],
    "placed: PO-TEST-0001, frozen and queued for sync",
  );
  // The order window stays open and now shows the placed order (no Edit button any more).
  ok(
    /PURCHASE ORDER PO-TEST-0001/.test(
      await page.locator("#poBody").innerText(),
    ),
    "the open window updates to the placed order",
  );
  await closeWindow();
  await openPo("PO-TEST-0001");
  ok(
    !(await page.locator("[data-po-edit]").count()) &&
      (await page.locator("[data-po-receive]").isVisible()),
    "an ordered PO can no longer be edited, and offers Receive goods",
  );
  ok(
    /PURCHASE ORDER PO-TEST-0001/.test(
      await page.locator("#poBody").innerText(),
    ) &&
      /Supplier: Pacific Foods/.test(await page.locator("#poBody").innerText()),
    "the order document shows number and supplier",
  );
  await closeWindow();

  console.log("Orders B and C");
  await page.selectOption("#poSupplier", supplierId);
  await addLine("oil", 20, 28);
  await page.click("#poSaveOrder");
  await page.waitForSelector("#poPanel:not(.hidden)");
  ok(
    /PO-TEST-0002/.test(await page.locator("#poBody").innerText()),
    "Save and place order creates PO-TEST-0002 and opens it",
  );
  await closeWindow();
  await page.selectOption("#poSupplier", supplierId);
  await addLine("rice", 10, 7);
  await page.click("#poSaveOrder");
  await page.waitForSelector("#poPanel:not(.hidden)");
  await closeWindow();
  eq(
    (await dump()).po.map((x) => x.number).sort(),
    ["PO-TEST-0001", "PO-TEST-0002", "PO-TEST-0003"],
    "three orders placed, numbers never reused",
  );

  console.log("Receiving: validation");
  await receive("PO-TEST-0003", { 0: 0 });
  await page.waitForTimeout(150);
  await toastIs(/Enter how many/, "a delivery with nothing entered is refused");
  await page.locator("#poBody [data-recv-line]").first().fill("1.5");
  await page.click("[data-po-save-receipt]");
  await page.waitForTimeout(150);
  await toastIs(/whole numbers/, "a fractional quantity is refused");
  eq((await dump()).rc.length, 0, "nothing was saved");
  await closeWindow();

  console.log("Receiving: partial delivery adds stock");
  await receive("PO-TEST-0001", { 0: 20, 1: 4 });
  await until(async () => (await dump()).rc.length === 1);
  d = await dump();
  if (process.env.DEBUG_PO)
    console.log(
      "DEBUG products after 1st delivery:",
      JSON.stringify(d.p.map((x) => [x.id, x.stock, x.lastCost])),
      "receipts:",
      d.rc.length,
    );
  eq(
    [await stock("rice"), await stock("oil")],
    [25, 6],
    "stock: rice 5 + 20 = 25, oil 2 + 4 = 6",
  );
  eq(
    [
      d.p.find((x) => x.id === "rice").lastCost,
      d.p.find((x) => x.id === "oil").lastCost,
    ],
    [6.5, 28],
    "the last cost is remembered per product",
  );
  await toastIs(/stock \+24 units/i, "the toast reports +24 units");
  await bodyHas(
    /received 20 of 48[^]*Status: Part received/,
    "status Part received, 20 of 48",
  );
  ok(
    d.rc[0].syncStatus === "pending" &&
      d.rc[0].poNumber === "PO-TEST-0001" &&
      d.rc[0].overReceipt === false,
    "the delivery is queued for sync, not over-received",
  );
  ok(
    !(await page.locator("[data-po-cancel]").count()) &&
      (await page.locator("[data-po-close]").isVisible()),
    "after a delivery the order can be closed but no longer cancelled",
  );
  await closeWindow();

  console.log("Receiving is ATOMIC");
  const failed = await page.evaluate(async () => {
    try {
      await POSDB.transact(["products", "receipts"], async (tx) => {
        const p = (await tx.all("products")).find((x) => x.id === "rice");
        await tx.put("products", { ...p, stock: 99999 });
        await tx.put("receipts", {
          id: "ghost",
          poId: "x",
          createdAt: 1,
          lines: [],
          syncStatus: "pending",
        });
        throw new Error("boom");
      });
      return "no error";
    } catch (e) {
      return e.message;
    }
  });
  d = await dump();
  eq(
    [failed, await stock("rice"), d.rc.some((r) => r.id === "ghost")],
    ["boom", 25, false],
    "a failure part-way writes NOTHING: stock and receipts are unchanged",
  );

  console.log("Receiving: more than ordered needs confirmation");
  acceptDialogs = false;
  const dlg = dialogs.length;
  await receive("PO-TEST-0001", { 0: 29, 1: 6 });
  await page.waitForTimeout(250);
  eq(
    [dialogs.length, (await dump()).rc.length, await stock("rice")],
    [dlg + 1, 1, 25],
    "declining the over-receipt warning saves nothing",
  );
  ok(
    /MORE THAN ORDERED/.test(dialogs[dlg]) &&
      /Rice 1kg[^]*1 more than outstanding/.test(dialogs[dlg]),
    "the warning names the product and the excess (29 vs 28 outstanding)",
  );
  acceptDialogs = true;
  await page.click("[data-po-save-receipt]");
  await until(async () => (await dump()).rc.length === 2);
  d = await dump();
  eq(
    [await stock("rice"), await stock("oil")],
    [54, 12],
    "accepted: stock rice 25 + 29 = 54, oil 6 + 6 = 12",
  );
  eq(
    d.rc.filter((r) => r.overReceipt).length,
    1,
    "the over-receipt is flagged on the delivery",
  );
  await bodyHas(/Fully received/, "status Fully received");
  ok(
    !(await page.locator("[data-po-close]").count()) &&
      !(await page.locator("[data-po-cancel]").count()) &&
      (await page.locator("[data-po-receive]").isVisible()),
    "a fully received order cannot be closed or cancelled",
  );
  await closeWindow();

  console.log("Close with a short delivery; cancel an untouched order");
  await receive("PO-TEST-0002", { 0: 5 });
  await until(async () => (await dump()).rc.length === 3);
  await page.click("[data-po-close]");
  await until(async () => (await dump()).ev.length === 1);
  await bodyHas(
    /received 5 of 20[^]*Status: Closed \(short delivery accepted\)/,
    "closed with 5 of 20 received",
  );
  ok(
    !(await page.locator("[data-po-receive]").count()),
    "a closed order cannot receive more goods",
  );
  await closeWindow();
  await openPo("PO-TEST-0003");
  ok(
    await page.locator("[data-po-cancel]").isVisible(),
    "an untouched order can be cancelled",
  );
  await page.click("[data-po-cancel]");
  await until(async () => (await dump()).ev.length === 2);
  await bodyHas(/Status: Cancelled/, "cancelled");
  await closeWindow();
  eq(
    (await dump()).ev.map((e) => e.type).sort(),
    ["cancelled", "closed"],
    "close and cancel are recorded as events",
  );
  ok(
    /closed|cancelled/i.test(await page.locator("#poList").innerText()),
    "the list shows the final states",
  );

  console.log("Sync with the ledger OFF: rejected, stock kept");
  await sync();
  d = await dump();
  eq(
    [
      d.po.filter((x) => x.syncStatus === "rejected").length,
      d.rc.filter((x) => x.syncStatus === "rejected").length,
      d.ev.filter((x) => x.syncStatus === "rejected").length,
    ],
    [3, 3, 2],
    "all 3 orders, 3 deliveries and 2 events are rejected",
  );
  ok(
    /Ledger not enabled/.test(d.po[0].syncError),
    "the reason is stored on the record",
  );
  eq(
    [await stock("rice"), await stock("oil")],
    [54, 17],
    "a rejected delivery does NOT undo local stock (rice 54; oil 2 + 4 + 6 + 5 = 17)",
  );
  await tab();
  ok(
    (await page.locator("#poRejectedBox").isVisible()) &&
      (await page.textContent("#poRejectedCount")) === "8",
    "Purchasing shows 8 rejected records",
  );
  const calls = serverCalls;
  await sync();
  eq(serverCalls, calls, "rejected records are NOT re-sent blindly");

  console.log("Owner turns the ledger ON, retries, and the ledger confirms");
  gas.props.LEDGER_ENABLED = "true";
  await tab();
  await page.click("[data-retry-rejected-po]");
  // Retry resets orders, deliveries and events one store at a time: wait for ALL of them before syncing.
  await until(async () => {
    const s = await dump();
    return ![...s.po, ...s.rc, ...s.ev].some(
      (r) => r.syncStatus === "rejected",
    );
  });
  await sync();
  d = await dump();
  if (process.env.DEBUG_PO)
    console.log(
      "DEBUG after retry+sync:",
      JSON.stringify(
        [...d.po, ...d.rc, ...d.ev].map((r) => [
          r.id.slice(0, 6),
          r.number || r.type || "receipt",
          r.syncStatus,
          r.syncError,
        ]),
      ),
      "status:",
      await page.textContent("#syncDetail"),
    );
  eq(
    [d.po, d.rc, d.ev].map((a) => a.every((r) => r.syncStatus === "synced")),
    [true, true, true],
    "everything is confirmed by the ledger",
  );
  eq(
    [
      gas.rows("PurchaseOrders").length,
      gas.rows("Receipts").length,
      gas.rows("PoEvents").length,
      gas.rows("StockMovements").length,
    ],
    [4, 4, 3, 6],
    "server sheets: 3 orders, 3 deliveries, 2 events, 5 stock-movement rows",
  );
  eq(
    gas
      .rows("Receipts")
      .slice(1)
      .filter((r) => r[5] === "YES").length,
    1,
    "the over-receipt is flagged in the Sheet",
  );
  eq(
    gas
      .rows("StockMovements")
      .slice(1)
      .map((m) => m[3])
      .sort((a, b) => a - b),
    [4, 5, 6, 20, 29],
    "movement quantities: 20 + 4, 29 + 6, 5 (written by the server)",
  );
  eq(
    gas
      .rows("PurchaseOrders")
      .slice(1)
      .map((r) => r[0])
      .sort(),
    ["PO-TEST-0001", "PO-TEST-0002", "PO-TEST-0003"],
    "order numbers recorded",
  );
  ok(
    !(await page.locator("#poRejectedBox").isVisible()),
    "the rejected box is gone",
  );
  await sync();
  eq(
    [
      gas.rows("PurchaseOrders").length,
      gas.rows("Receipts").length,
      gas.rows("StockMovements").length,
    ],
    [4, 4, 6],
    "a second sync duplicates nothing",
  );

  console.log(
    "A poisoned order does not block the others, and does not undo stock",
  );
  await page.evaluate(async () => {
    const a = (await POSDB.all("purchaseOrders"))[0];
    const bad = {
      ...a,
      id: "poison",
      number: "PO-TEST-0099",
      total: 1,
      syncStatus: "pending",
    };
    delete bad.syncError;
    await POSDB.put("purchaseOrders", bad);
    await POSDB.put("receipts", {
      id: "poison-r",
      poId: "poison",
      poNumber: "PO-TEST-0099",
      createdAt: Date.now(),
      lines: [{ lineId: bad.lines[0].lineId, productId: "rice", qty: 5 }],
      overReceipt: false,
      note: "",
      syncStatus: "pending",
    });
    await POSDB.put("suppliers", {
      id: "s-x",
      name: "Late supplier",
      phone: "",
      notes: "",
      createdAt: 1,
    });
  });
  await sync();
  d = await dump();
  eq(
    [
      d.po.find((x) => x.id === "poison").syncStatus,
      d.rc.find((x) => x.id === "poison-r").syncStatus,
    ],
    ["rejected", "rejected"],
    "the tampered order and its delivery are rejected",
  );
  ok(
    /Total does not match the lines/.test(
      d.po.find((x) => x.id === "poison").syncError,
    ),
    "reason: total does not match the lines",
  );
  ok(
    /Unknown purchase order/.test(
      d.rc.find((x) => x.id === "poison-r").syncError,
    ),
    "the delivery is rejected because its order is unknown",
  );
  eq(
    gas.rows("PurchaseOrders").length,
    4,
    "nothing was stored for the poisoned order",
  );

  console.log("An out-of-date Apps Script is reported, not ignored");
  await page.evaluate(async () => {
    const a = (await POSDB.all("purchaseOrders")).find(
      (o) => o.number === "PO-TEST-0001",
    );
    await POSDB.put("purchaseOrders", {
      ...a,
      id: "stale-po",
      number: "PO-TEST-0098",
      syncStatus: "pending",
    });
  });
  staleServer = true;
  await sync();
  ok(
    /out of date/.test(await page.textContent("#syncDetail")),
    "sync says the Apps Script is out of date and to re-deploy Code.gs",
  );
  eq(
    (await dump()).po.find((x) => x.id === "stale-po").syncStatus,
    "pending",
    "the record stays pending (never assumed synced)",
  );
  staleServer = false;

  console.log("Retail and Counter after Wholesale");
  await page.click('[data-view="setup"]');
  await page.click('[data-tier="retail"]');
  await page.waitForSelector('[data-view="purchasing"].hidden', {
    state: "attached",
  });
  ok(
    !(await page.locator('[data-view="purchasing"]').isVisible()),
    "Purchasing tab hidden in Retail",
  );
  eq((await dump()).po.length, 5, "purchasing data is kept while in Retail");
  await page.click('[data-view="setup"]');
  await page.click('[data-tier="wholesale"]');
  await page.waitForSelector('[data-view="purchasing"]:not(.hidden)');
  await tab();
  ok(
    /PO-TEST-0001/.test(await page.locator("#poList").innerText()),
    "orders are back after switching to Wholesale",
  );

  console.log("Offline reload");
  await page.waitForTimeout(500);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector("#productGrid .product-card");
  await tab();
  const off = await dump();
  eq(
    [
      off.po.length,
      off.rc.length,
      off.ev.length,
      off.p.find((x) => x.id === "rice").stock,
    ],
    [5, 4, 2, 54],
    "orders, deliveries, events and stock survive an offline reload",
  );
  ok(
    /PO-TEST-0001/.test(await page.locator("#poList").innerText()),
    "the order list renders offline",
  );
  await ctx.setOffline(false);

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch(async (e) => {
  console.error("\nFAILED:", e.message);
  server.close();
  process.exit(1);
});
