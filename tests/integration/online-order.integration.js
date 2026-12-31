/* The real POS app in a browser against the REAL mwakete.com backend sources (in memory, no Google, no live data).
 * Not part of `npm test`: needs Playwright + Chromium and a copy of the marketplace repo. How to run: docs/INTEGRATION_TEST.md
 *   NODE_PATH=$(npm root -g) MARKET_REPO=/path/to/simple-kiri-shop node tests/integration/online-order.integration.js
 *
 * Link a till with a code, then: A a till sale lowers the online stock; B an online order shows as held on the till;
 * C completing it lowers both; D an offline sale is sent once. Orders are completed both ways the store can be set up:
 * from the Orders list (order rooms off) and in the order room (order rooms on). SHOTS=<folder> saves a picture of B. */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.join(__dirname, "../..");
const market = [
  process.env.MARKET_REPO,
  path.join(root, "../simple-kiri-shop"),
  path.join(root, "../dsc26support-beep/simple-kiri-shop"),
].find((d) => d && fs.existsSync(path.join(d, "tests/lib/gas-harness.js")));
if (!market) {
  console.error(
    "The marketplace repo was not found. Clone simple-kiri-shop beside this repo, or set MARKET_REPO.",
  );
  process.exit(2);
}
const { makeBox } = require(path.join(market, "tests/lib/gas-harness.js"));

const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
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
const eq = (a, b, m) => {
  assert.deepEqual(a, b, m);
  passed++;
  console.log("  ✓ " + m);
};
const ok = (c, m) => eq(!!c, true, m);

/* ---- the marketplace: one store on Kiritimati, one customer ---- */
const later = new Date(Date.now() + 86400000).toISOString();
const box = makeBox({
  Owners: [
    [
      "OwnerId",
      "StoreSlug",
      "StoreName",
      "Email",
      "Status",
      "Island",
      "DeliveryPickPay",
      "DeliveryTruck",
      "DeliveryShip",
      "DeliveryAirCargo",
      "StoreType",
    ],
    [
      "own_t",
      "test",
      "Test Store",
      "seller@x.test",
      "active",
      "Kiritimati",
      "false",
      "true",
      "true",
      "true",
      "retailer",
    ],
  ],
  Sessions: [
    ["Token", "OwnerId", "CreatedAt", "ExpiresAt"],
    ["tok-seller", "own_t", "", later],
  ],
  Customers: [
    [
      "CustomerId",
      "Name",
      "Email",
      "Phone",
      "EmailVerified",
      "CreatedAt",
      "UpdatedAt",
    ],
    ["cus_b", "Tia", "buyer@x.test", "73000001", "yes", "", ""],
  ],
  CustomerSessions: [
    ["Token", "CustomerId", "CreatedAt", "ExpiresAt"],
    ["tok-buyer", "cus_b", "", later],
  ],
  Products: [
    [
      "ProductId",
      "OwnerId",
      "StoreSlug",
      "Name",
      "Description",
      "Category",
      "ListingType",
      "ImageUrl",
      "Status",
      "SortOrder",
      "CreatedAt",
      "UpdatedAt",
    ],
    [
      "p1",
      "own_t",
      "test",
      "Socks",
      "Adult socks",
      "fashion",
      "product",
      "",
      "active",
      0,
      "",
      "",
    ],
  ],
  Variants: [
    [
      "VariantId",
      "ProductId",
      "OwnerId",
      "Label",
      "Price",
      "SKU",
      "StockQty",
      "Status",
    ],
    ["v1", "p1", "own_t", "Standard", 5, "TEST-SOCKS", 10, "active"],
  ],
  Orders: [
    [
      "OrderId",
      "OwnerId",
      "StoreSlug",
      "CustomerName",
      "CustomerPhone",
      "CustomerEmail",
      "Island",
      "Village",
      "DeliveryAddress",
      "DeliveryMethod",
      "DeliveryCost",
      "Notes",
      "PaymentMethod",
      "PaymentReference",
      "ItemsJson",
      "ItemsSummary",
      "Subtotal",
      "Total",
      "Status",
      "CreatedAt",
      "UpdatedAt",
    ],
  ],
  AbandonedCarts: [["CartId", "StoreSlug", "Email", "ConvertedOrderId"]],
});
box.__props.POS_HUB = "on";
box.__props.SITE_BASE_URL = "https://mwakete.example";
box.ContentService = {
  createTextOutput: (s) => ({
    s,
    setMimeType() {
      return this;
    },
  }),
  MimeType: { JSON: "json" },
};
// Every request goes through the backend's own front door, as on the live site.
const post = (body) => {
  for (const k of Object.keys(box.__cache))
    if (k.startsWith("ratelimit")) delete box.__cache[k];
  return JSON.parse(
    box.doPost({ postData: { contents: JSON.stringify(body) } }).s,
  );
};
const seller = (action, body) =>
  post({ action, token: "tok-seller", side: "seller", ...body });
const order = (over) =>
  post({
    action: "createOrder",
    customerSession: "tok-buyer",
    storeSlug: "test",
    items: [{ variantId: "v1", qty: 1 }],
    customerName: "Tia",
    customerPhone: "73000001",
    island: "Abaiang",
    village: "Koinawa",
    deliveryMethod: "pickPay",
    ...over,
  });
const online = () => {
  const v = box.__sheets.Variants.objects()[0];
  return [Number(v.StockQty), Number(v.ReservedQty) || 0];
};
const status = (id) =>
  box.__sheets.Orders.objects().find((o) => o.OrderId === id).Status;

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const page = await ctx.newPage();
    await require("../helpers/open-setup")(page);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    let loseAnswer = false;
    await ctx.route("https://script.google.com/**", (route) => {
      const res = post(JSON.parse(route.request().postData() || "{}"));
      // The backend did the work, but the till never hears it.
      if (loseAnswer) {
        loseAnswer = false;
        return route.abort();
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify(res),
      });
    });
    const card = () =>
      page
        .locator("#productGrid .product-card", { hasText: "Socks" })
        .locator("small")
        .innerText();
    // The till asks every 5 to 15 seconds; "online" makes it ask 0.6 s from now. Once only: each one starts the wait again.
    const shows = async (want, what) => {
      let got = "";
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      for (let i = 0; i < 60; i++) {
        await page.waitForTimeout(250);
        got = await card().catch(() => "no product");
        if (got === want) break;
      }
      eq(got, want, what);
    };
    const sale = () => page.click('.tab[data-view="sale"]');
    const sell = async (qty) => {
      await sale();
      for (let i = 0; i < qty; i++)
        await page
          .locator("#productGrid .product-card", { hasText: "Socks" })
          .click();
      const count = () =>
        page.evaluate(async () => (await POSDB.all("sales")).length);
      const before = await count();
      await page.click("#checkout");
      for (let i = 0; i < 40 && (await count()) === before; i++)
        await page.waitForTimeout(100);
      eq(await count(), before + 1, "the till saved a sale of " + qty);
    };
    const settles = async (want, what) => {
      for (let i = 0; i < 40; i++) {
        if (String(online()) === String(want)) break;
        await page.waitForTimeout(250);
      }
      eq(online(), want, what);
    };

    // The message on Quick sale about a till that does not share stock.
    const alone = async () =>
      (await page.locator("#stockAlone").getAttribute("class")).includes(
        "hidden",
      )
        ? ""
        : page.locator("#stockAloneText").innerText();
    const saysAlone = async (want, what) => {
      let got;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      for (let i = 0; i < 30; i++) {
        got = want.test(await alone());
        if (got) break;
        await page.waitForTimeout(200);
      }
      ok(got, what);
    };
    const NOT_SHARED = /does not share stock with mwakete\.com/;

    console.log("Link the till with a code");
    await page.goto("http://localhost:" + server.address().port + "/");
    await page.waitForTimeout(600);
    eq(await alone(), "", "a till without online products: no message");
    const made = seller("createPosTillCode");
    ok(made.ok, "the seller gets a code");
    await page.click('.tab[data-view="setup"]');
    await page.fill('#pairForm [name="code"]', made.code);
    await page.fill('#pairForm [name="till"]', "Test till");
    await page.click('#pairForm button[type="submit"]');
    await page.waitForSelector("#brandLinked:not(.hidden)");
    ok(!post({ action: "pairPosTill", code: made.code }).ok, "it works once");
    await sale();
    await shows("10 in stock", "the online product and its stock arrive");
    eq(await alone(), "", "linked: no message");

    console.log("A: a sale on the till");
    await sell(2);
    await settles([8, 0], "2 sold: the online stock is 8");
    await shows("8 in stock", "the till says 8");

    ok(
      /Socks/.test(await page.locator("#productTable").textContent()),
      "and the product list still shows the products after an update from the store",
    );

    console.log("B: an online order");
    const far = order({ deliveryMethod: "airCargo" });
    ok(
      !far.ok && /delivery method is not available/.test(far.error),
      "pick-up off, and no route to the customer's island: refused",
    );
    ok(!order().ok, "pick-up off: a pick-up order is refused");
    eq(online(), [8, 0], "a refused order holds no stock");
    box.__sheets.Owners.getRange(
      2,
      box.__sheets.Owners.grid[0].indexOf("DeliveryPickPay") + 1,
    ).setValue("true");
    const guest = order({ customerSession: "" });
    ok(!guest.ok, "a guest cannot order");
    const o1 = order();
    ok(
      o1.ok && o1.orderId,
      "pick-up on: the same customer gets an order number",
    );
    eq(online(), [8, 1], "online: 8 in stock, 1 reserved");
    await shows(
      "8 in stock, 1 held online",
      "the till shows 1 held, and still 8 in stock",
    );
    if (process.env.SHOTS)
      await page.screenshot({
        path: path.join(process.env.SHOTS, "held.png"),
      });

    console.log("C: completed from the Orders list (order rooms off)");
    ok(
      seller("updateOrderStatus", { orderId: o1.orderId, status: "Fulfilled" })
        .ok,
      "the seller marks it Fulfilled",
    );
    eq(online(), [7, 0], "online: 7, nothing reserved");
    await shows("7 in stock", "the till says 7, nothing held");

    console.log("C: completed in the order room (order rooms on)");
    box.__props.TX_ROOMS = "on";
    const o2 = order();
    await shows("7 in stock, 1 held online", "a new order is held");
    const list = seller("updateOrderStatus", {
      orderId: o2.orderId,
      status: "Fulfilled",
    });
    ok(
      !list.ok && /uses the order room/.test(list.error),
      "the Orders list sends the seller to the room",
    );
    ok(
      seller("txChecklist", {
        orderId: o2.orderId,
        checklist: { lines: [{ index: 0, ok: true }] },
      }).ok,
      "the checklist is done",
    );
    eq(online(), [7, 1], "the stock has not moved yet");
    const hand = seller("txHandover", {
      orderId: o2.orderId,
      handover: {
        date: new Date().toISOString().slice(0, 10),
        cashReceived: true,
        amount: 5,
      },
    });
    ok(hand.ok, "the handover is recorded, paid in cash");
    await shows("6 in stock", "the till says 6 at the handover");
    ok(
      post({
        action: "txConfirmReceipt",
        side: "buyer",
        token: "tok-buyer",
        orderId: o2.orderId,
        choice: "ok",
      }).ok && status(o2.orderId) === "Fulfilled",
      "the customer confirms, and the order is complete",
    );
    eq(online(), [6, 0], "the stock is not lowered twice");

    console.log("A cancelled order");
    box.__props.TX_ROOMS = "off";
    const o3 = order();
    await shows("6 in stock, 1 held online", "it is held");
    seller("updateOrderStatus", { orderId: o3.orderId, status: "Cancelled" });
    await shows("6 in stock", "cancelled: no longer held");

    console.log("Online orders on the till, when the owner allows it");
    box.__sheets.Customers.getRange(2, 2).setValue("Tiareta Familyname");
    const buyer = { customerName: "Tiareta Familyname", customerPhone: "+686 73000001", notes: "Secretnote" };
    const line = page.locator("#mwInbox");
    const badge = (id) => page.locator(id).innerText();
    const orders = page.locator("#onlineOrdersPanel");
    const hidden = async (l) => /\bhidden\b/.test(await l.getAttribute("class"));
    const until = async (test, what) => {
      let got = false;
      for (let i = 0; i < 60 && !got; i++) {
        got = await test();
        if (!got) await page.waitForTimeout(250);
      }
      ok(got, what);
    };
    const nudge = () => page.evaluate(() => window.dispatchEvent(new Event("online")));
    // Everything the till keeps: every store of its database, localStorage and sessionStorage.
    const kept = () =>
      page.evaluate(async () => {
        const out = [JSON.stringify(localStorage), JSON.stringify(sessionStorage)];
        for (const { name } of await indexedDB.databases()) {
          const db = await new Promise((r, x) => {
            const q = indexedDB.open(name);
            q.onsuccess = () => r(q.result);
            q.onerror = () => x(q.error);
          });
          for (const s of db.objectStoreNames)
            out.push(
              JSON.stringify(
                await new Promise((r) => {
                  const q = db.transaction(s).objectStore(s).getAll();
                  q.onsuccess = () => r(q.result);
                }),
              ),
            );
          db.close();
        }
        return out.join("\n");
      });
    const till = seller("listPosTills").tills[0].connectionId;
    const a1 = order(buyer);
    await shows("6 in stock, 1 held online", "a new order is held");
    await page.waitForTimeout(700);
    await until(async () => (await badge("#mwOrdersCount")) === "1", "the icon says 1 order, also with names and phones switched off");
    ok(!/Tiareta|73000001/.test(await page.content()), "and no buyer is on the page");
    await page.click("#onlineOrdersOpen");
    await until(async () => /1 online order waiting\. Names and phone numbers are switched off for this till/.test(await orders.innerText()), "tapped: it says who can switch them on");
    await page.click("#onlineOrdersClose");
    {
      const tab = box.SpreadsheetApp.getActive().getSheetByName("Conversations") || box.SpreadsheetApp.getActive().insertSheet("Conversations");
      const own = box.__sheets.Owners.objects()[0].OwnerId;
      tab.grid = [["ConversationId", "OwnerId", "CustomerId", "CustomerName", "Status", "UnreadByVendor", "LastMessageAt", "CreatedAt", "LastMessagePreview"],
        ["k1", own, "x", "Chatname", "open", "true", "2026-12-30", "", "Chatwords"], ["k2", own, "y", "Chatname", "open", "true", "2026-12-30", "", "Chatwords"]];
      Object.keys(box.__cache).forEach((k) => delete box.__cache[k]);
      const again = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await again();
      await until(async () => (await badge("#mwMessagesCount")) === "2", "2 unread chats: the Messages icon says 2");
      ok(!/Chatname|Chatwords/.test((await page.content()) + (await kept())), "no name or word of a chat reaches the till");
      eq(await page.getAttribute("#mwMessages", "href"), "https://mwakete.com/owner/messages.html", "it opens Messages on mwakete.com");
      eq(await page.getAttribute("#mwMessages", "target"), "_blank", "in a new tab");
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "inbox.png") });
      tab.grid[1][5] = tab.grid[2][5] = "false";
      Object.keys(box.__cache).forEach((k) => delete box.__cache[k]);
      await again();
      await until(async () => (await page.locator("#mwMessagesCount").isHidden()) && !(await hidden(line)), "all read: no number, the icon stays");
    }
    ok(seller("setPosTillOrders", { connectionId: till, on: true }).ok, "the owner switches it on for this till");
    await page.reload();
    await until(async () => !(await hidden(line)) && (await badge("#mwOrdersCount")) === "1", "after a restart the icon and its number are back");
    ok(!/Tiareta|73000001/.test(await page.content()), "while the list is closed, no buyer is on the page");
    const a2 = order(buyer);
    await nudge();
    await until(
      async () => (await badge("#mwOrdersCount")) === "2",
      "another order: 2 waiting",
    );
    await page.click("#onlineOrdersOpen");
    await page.waitForSelector(".online-order");
    let words = await orders.innerText();
    ok(
      words.includes(a1.orderId) && /Tiareta/.test(words) && /1 × Socks/.test(words) && /Pick-up\. Not paid yet\./.test(words),
      "the list shows the order, the first name, the items, pick-up, not paid",
    );
    ok(!/Familyname|Secretnote|Abaiang|Koinawa|buyer@x\.test/.test(await page.content()), "and nothing else about the buyer");
    ok(!/73000001/.test(await page.content()), "the phone is not shown yet");
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "orders-closed.png") });
    await page.locator(".online-order").first().getByRole("button", { name: "Show phone of Tiareta" }).click();
    eq(
      await page.locator('.online-order a[href="tel:+68673000001"]').count(),
      1,
      "after a tap: the phone of that order only, with a call button",
    );
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "orders-phone.png") });
    ok(!/Tiareta|73000001/.test(await kept()), "nothing about the buyer is saved on the till");
    seller("updateOrderStatus", { orderId: a2.orderId, status: "Cancelled" });
    await nudge();
    await until(async () => (await page.locator(".online-order").count()) === 1, "cancelled online: it leaves the open list");
    await page.keyboard.press("Escape");
    ok((await hidden(orders)) && !/Tiareta|73000001/.test(await page.content()), "closed: the buyer is off the page");

    await page.click("#onlineOrdersOpen");
    await page.waitForSelector(".online-order");
    await page.evaluate(() => document.getElementById("lockScreen").classList.remove("hidden"));
    await until(() => hidden(orders), "the till locks: the list closes");
    ok(!/Tiareta/.test(await page.content()), "and the buyer is off the page");
    await page.evaluate(() => document.getElementById("onlineOrdersOpen").click());
    ok(await hidden(orders), "it does not open behind the lock");
    await page.evaluate(() => document.getElementById("lockScreen").classList.add("hidden"));

    await page.click("#onlineOrdersOpen");
    await page.waitForSelector(".online-order");
    await page.evaluate(() => {
      const real = Date.now;
      Date.now = () => real() + 3.5 * 60000;
      return OnlineOrders.look().finally(() => (Date.now = real));
    });
    ok(await hidden(orders), "nobody touched it for 3 minutes: it closes");

    await ctx.setOffline(true);
    await page.click("#onlineOrdersOpen");
    await until(async () => /needs internet/.test(await orders.innerText()), "no internet: it says so");
    eq(await page.locator(".online-order").count(), 0, "and shows no old list");
    await page.click("#onlineOrdersClose");
    await ctx.setOffline(false);

    seller("setPosTillOrders", { connectionId: till, on: false });
    await page.click("#onlineOrdersOpen");
    await until(async () => /switched off for this till/.test(await orders.innerText()), "the owner switches it off: the list says so");
    ok(!(await hidden(line)) && (await page.locator(".online-order").count()) === 0, "no buyer is shown, the icon stays");
    await page.click("#onlineOrdersClose");
    seller("setPosTillOrders", { connectionId: till, on: true });
    seller("updateOrderStatus", { orderId: a1.orderId, status: "Cancelled" });
    await shows("6 in stock", "both cancelled: nothing is held");
    await until(
      async () => !(await hidden(line)) && (await page.locator("#mwOrdersCount").isHidden()),
      "switched on again: no orders waiting",
    );

    console.log("D: a sale without internet");
    await ctx.setOffline(true);
    await sell(1);
    eq(online(), [6, 0], "the store does not know yet");
    loseAnswer = true;
    await ctx.setOffline(false);
    await settles([5, 0], "back online: 5");
    await page.waitForTimeout(1500);
    await shows("5 in stock", "the till says 5");
    ok(!loseAnswer, "the first answer was lost on the way");
    eq(online(), [5, 0], "sent again, but counted once");

    console.log("A sale while another screen is open is not lost");
    await page.evaluate(async () => {
      await TierCore.setTier(POSDB, "retail");
      await TierUI.apply();
      await refresh();
    });
    // Straight to the elements: a dialog or another tab may be in front, as when the sale comes from a second window.
    const click = (sel) =>
      page.evaluate((q) => document.querySelector(q).click(), sel);
    const type = (sel, value) =>
      page.evaluate(
        ([q, v]) => {
          const el = document.querySelector(q);
          el.value = v;
          for (const e of ["input", "change"])
            el.dispatchEvent(new Event(e, { bubbles: true }));
        },
        [sel, value],
      );
    const saved = () => page.evaluate(() => POSDB.get("products", "mw_p1"));
    const sellOne = async () => {
      const n = await page.evaluate(
        async () => (await POSDB.all("sales")).length,
      );
      await click('[data-add="mw_p1"]');
      await click("#checkout");
      for (let i = 0; i < 40; i++) {
        await page.waitForTimeout(100);
        if (
          (await page.evaluate(
            async () => (await POSDB.all("sales")).length,
          )) > n
        )
          break;
      }
      await page.waitForTimeout(200);
    };
    await ctx.setOffline(true);

    await click('[data-edit="mw_p1"]');
    await type('#productEditForm [name="description"]', "Warm");
    await sellOne();
    await click('#productEditForm button[type="submit"]');
    await page.waitForTimeout(400);
    let p = await saved();
    eq([p.stock, p.description], [4, "Warm"], "Edit product: 5, 1 sold, saved: 4");

    await page.setInputFiles("#csvFile", {
      name: "p.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("name,price,sku,category\nSocks,5,TEST-SOCKS,fashion\n"),
    });
    await page.waitForTimeout(400);
    await type("#csvDup", "update");
    await page.waitForTimeout(400);
    await sellOne();
    await click("#csvImport");
    await page.waitForTimeout(400);
    eq((await saved()).stock, 3, "CSV import: 4, 1 sold, imported: 3");

    await page.evaluate(() => StockUI.render());
    await type('[data-take="mw_p1"]', "2");
    await page.waitForTimeout(200);
    await sellOne();
    await click("#takeApply");
    await page.waitForTimeout(400);
    eq((await saved()).stock, 1, "Stock take: 2 counted, 1 sold, applied: 1");

    await type("#stockProduct", "mw_p1");
    await type("#stockAction", "receive");
    await type('#stockForm [name="qty"]', "4");
    await click('#stockForm button[type="submit"]');
    await page.waitForTimeout(400);
    eq((await saved()).stock, 5, "4 received: 5");

    await type('[data-take="mw_p1"]', "9");
    await page.waitForTimeout(200);
    await ctx.setOffline(false);
    const o4 = order({ items: [{ variantId: "v1", qty: 2 }] });
    seller("updateOrderStatus", { orderId: o4.orderId, status: "Fulfilled" });
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForTimeout(2500);
    eq(online(), [3, 0], "back online, 2 more sold online: 3 on both");
    eq((await saved()).stock, 3, "the till says 3");
    await click("#takeApply");
    await settles([7, 0], "counted 9 before that order: 7 online");
    eq((await saved()).stock, 7, "and 7 on the till");

    console.log("The online count wins when none was agreed");
    // As after the one-way "Send in-store sales": linked, but the agreed count was forgotten.
    await page.evaluate(() =>
      POSDB.update("products", "mw_p1", (cur) => {
        const next = { ...cur, stock: 12 };
        delete next.mwaketeStockBase;
        return next;
      }),
    );
    await page.waitForTimeout(3000);
    eq(online(), [7, 0], "the till said 12: online stays 7");
    eq((await saved()).stock, 7, "the till now says 7");
    const told = page.locator("#stockReplaced");
    ok(
      /Socks: 12 here, 7 online/.test(await told.innerText().catch(() => "")),
      "the till says which count was replaced",
    );
    await page.reload();
    await page.waitForTimeout(1500);
    ok(
      !(await told.getAttribute("class")).includes("hidden"),
      "still there after a restart",
    );
    await click("#stockReplacedOk");
    await page.waitForTimeout(300);
    ok(
      (await told.getAttribute("class")).includes("hidden"),
      "gone when it was read",
    );

    console.log("Linked again: sales from the time between are kept");
    await click("#brandUnlink");
    await page.waitForTimeout(500);
    ok(
      (await line.getAttribute("class")).includes("hidden"),
      "unlinked: Quick sale says nothing about online orders",
    );
    await sellOne();
    await page.waitForTimeout(1500);
    eq(online(), [7, 0], "not linked: online does not hear of the sale");
    await saysAlone(NOT_SHARED, "and Quick sale says so");
    await click("#stockAloneHide");
    await saysAlone(/^$/, "the message can be hidden");
    await page.reload();
    await page.waitForTimeout(1500);
    await saysAlone(/^$/, "and stays hidden after a restart");
    const o5 = order();
    seller("updateOrderStatus", { orderId: o5.orderId, status: "Fulfilled" });
    await type('#pairForm [name="code"]', seller("createPosTillCode").code);
    await click('#pairForm button[type="submit"]');
    await settles([5, 0], "1 sold here and 1 online: 5");
    await page.waitForTimeout(700);
    eq((await saved()).stock, 5, "and 5 on the till");
    ok(
      (await told.getAttribute("class")).includes("hidden"),
      "nothing was replaced, so nothing is said",
    );

    console.log("mwakete.com refuses the till: Quick sale says so");
    const mine = await page.evaluate(async () => (await POSDB.get("settings", "brandLink")).value.connectionId);
    const setTill = (v) => {
      const sheet = box.__sheets.InventoryConnections;
      const i = sheet.objects().findIndex((r) => r.ConnectionId === mine);
      sheet.getRange(i + 2, sheet.grid[0].indexOf("Status") + 1).setValue(v);
    };
    const go = () => page.locator("#stockAloneGo").textContent();
    box.__props.POS_HUB = "off";
    await saysAlone(/switched off on mwakete\.com/, "switched off for everybody");
    eq(await go(), "Open the settings", "with a button to the settings");
    await sellOne();
    eq(online(), [5, 0], "the sale does not reach the store");
    box.__props.POS_HUB = "on";
    await saysAlone(/^$/, "on again: the message goes away by itself");
    await settles([4, 0], "and the sale is counted");

    console.log("Mwakete switches off this one store, and on again");
    const setStore = (on) => {
      box.__props.ADMIN_EMAILS = "seller@x.test"; // the admin, for this one request
      const r = seller("adminSetPosStore", { ownerId: "own_t", on, reason: "test" });
      delete box.__props.ADMIN_EMAILS;
      return r;
    };
    ok(setStore(false).ok, "switched off");
    await saysAlone(/switched off stock sharing for this store.*admin@mwakete\.com/, "Quick sale says that it is this store, and whom to ask");
    ok(
      /switched off POS & Integrations for this store/.test(await page.locator("#stockLinkState").textContent()),
      "Business setup says it too",
    );
    await sellOne();
    const meanwhile = order();
    ok(!!meanwhile.orderId, "customers can still order online");
    eq(online(), [4, 1], "the sale waits on the till");
    ok(setStore(true).ok, "switched on");
    await saysAlone(/^$/, "the message goes away by itself");
    await settles([3, 1], "the sale from meanwhile is counted once");
    seller("updateOrderStatus", { orderId: meanwhile.orderId, status: "Cancelled" });
    seller("receiveStock", { variantId: "v1", quantity: 1 });
    await settles([4, 0], "and both go on together");

    setTill("paused");
    await saysAlone(/paused on mwakete\.com/, "paused");
    await click("#stockAloneHide");
    await saysAlone(/^$/, "the message can be hidden");
    await page.reload();
    await page.waitForTimeout(3500);
    eq(await alone(), "", "and stays hidden after a restart, still paused");
    setTill("connected");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForTimeout(2500);
    await ctx.setOffline(true);
    await page.waitForTimeout(1000);
    eq(await alone(), "", "only no internet: no message");
    await ctx.setOffline(false);
    seller("removePosTill", { connectionId: mine });
    await saysAlone(/removed on mwakete\.com/, "removed: said again, although an earlier message was hidden");
    await sellOne();
    await click("#brandUnlink");
    await page.waitForTimeout(500);
    await type('#pairForm [name="code"]', seller("createPosTillCode").code);
    await click('#pairForm button[type="submit"]');
    await settles([3, 0], "linked again with a new code: the sale made meanwhile is counted");
    await saysAlone(/^$/, "and the message is gone");

    await click("#stockLinkOn");
    await saysAlone(
      NOT_SHARED,
      "linked, then Share stock switched off: it is said again",
    );

    eq(errors, [], "no errors on the page");
    console.log(`\n${passed} checks passed`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error("\nFAILED: " + e.message);
  process.exit(1);
});
