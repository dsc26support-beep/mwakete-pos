/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/autosync.e2e.js
 * Products sync by themselves in both directions with a simulated mwakete.com store: once each, a removed one stays away,
 * nothing that was here before is made public. And the loading dots on a slow button.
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
  const ctx = await browser.newContext({
    serviceWorkers: "block",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());

  /* mwakete.com, as far as this test needs it. */
  const shop = [];
  const calls = [];
  let slow = 0;
  let down = false;
  const listing = (name, price, over = {}) => {
    const n = shop.length + 1;
    shop.push({
      productId: "P" + n,
      variantId: "V" + n,
      name,
      label: "Standard",
      price,
      sku: "",
      barcode: "",
      category: "food",
      imageUrl: "",
      stock: 5,
      held: 0,
      ...over,
    });
    return "P" + n;
  };
  const answers = {
    firebaseSignIn: () => ({ ok: true, token: "customer" }),
    ownerFromCustomer: () => ({
      ok: true,
      token: "owner",
      owner: { StoreName: "Teuea Online" },
    }),
    posStockSyncOwner: (b) => {
      for (const c of b.changes)
        shop.find((x) => x.variantId === c.variantId).stock += c.delta;
      const rev = JSON.stringify(shop);
      return b.rev === rev
        ? { ok: true, rev, unchanged: true }
        : { ok: true, rev, items: shop };
    },
    listOwnerProducts: () => ({
      ok: true,
      products: shop.map((x) => ({
        productId: x.productId,
        name: x.name,
        variants: [
          { variantId: x.variantId, price: x.price, stockQty: x.stock },
        ],
      })),
    }),
    createProduct: (b) => ({
      ok: true,
      productId: listing(b.name, b.variants[0].price, {
        stock: b.variants[0].stockQty,
        category: b.category,
        sku: b.variants[0].sku,
      }),
    }),
  };
  await page.route("https://script.google.com/**", async (r) => {
    const b = JSON.parse(r.request().postData() || "{}");
    calls.push(b.action);
    if (slow) await new Promise((x) => setTimeout(x, slow));
    if (down) return r.abort();
    return r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        (answers[b.action] || (() => ({ ok: false, error: "Unknown action" })))(
          b,
        ),
      ),
    });
  });
  const load = async () => {
    await page.goto(base + "/");
    await page.waitForSelector("#year");
    await page.waitForTimeout(600);
    // An owner without a cloud account on this device: Firebase itself is not reachable in the test.
    await page.evaluate(() => {
      Object.assign(FirebaseBackend, { getIdToken: async () => "id-token" });
    });
  };
  const names = () =>
    page.evaluate(async () =>
      (await POSDB.all("products")).map((p) => p.name).sort(),
    );
  const until = async (fn, what) => {
    for (let i = 0; i < 100; i++) {
      if (await fn()) return;
      await page.waitForTimeout(100);
    }
    throw new Error("never: " + what);
  };
  const online = () =>
    page.evaluate(() => window.dispatchEvent(new Event("online")));
  const setup = async () => {
    await page.click('.tab[data-view="setup"]');
    await page.evaluate(
      () => (document.getElementById("mwaketePanel").open = true),
    );
  };
  const addProduct = async (name, price, category) => {
    await page.click('.tab[data-view="products"]');
    await page.fill('#productForm [name="name"]', name);
    await page.fill('#productForm [name="price"]', String(price));
    await page.fill('#productForm [name="stock"]', "7");
    await page.check('#productForm [name="noBarcode"]');
    await page.evaluate((c) => {
      const f = document.getElementById("productForm").elements;
      if (f.category) f.category.value = c;
    }, category);
    await page.click('#productForm button[type="submit"]');
    await until(async () => (await names()).includes(name), name + " saved");
  };

  await load();
  await page.evaluate(async () => {
    const put = (p) =>
      POSDB.put("products", { stock: 3, sku: "", updatedAt: 1, ...p });
    await put({
      id: "old",
      name: "Old Till Product",
      price: 9,
      category: "food",
    });
    await put({ id: "tea", name: "Tea", price: 3 });
    await put({ id: "salt", name: "Salt", price: 8 });
    await refresh();
  });
  listing("Rice", 12);
  listing("Tea", 3);
  listing("Salt", 1);

  console.log("The loading dots");
  await setup();
  slow = 700;
  const before = await page.locator("#mwConnect").boundingBox();
  await page.click("#mwConnect");
  await page.waitForSelector('#mwConnect[aria-busy="true"]');
  const dots = await page.evaluate(() => {
    const c = getComputedStyle(document.getElementById("mwConnect"), "::after");
    return [c.animationName, c.content !== "none"];
  });
  eq(dots, ["busy-turn", true], "they turn on the button that works");
  const icon = await page.evaluate(() => {
    const box = document.getElementById("mwInbox");
    const was = box.className;
    box.classList.remove("hidden");
    const b = document.getElementById("onlineOrdersOpen");
    const a = b.getBoundingClientRect();
    b.setAttribute("aria-busy", "true");
    const z = b.getBoundingClientRect();
    const d = getComputedStyle(b, "::after");
    const out = {
      same: a.width === z.width && a.height === z.height,
      icon: getComputedStyle(b.querySelector("svg")).visibility,
      middle: d.position === "absolute" && d.marginLeft === d.marginRight && d.marginTop === d.marginBottom,
      moves: d.animationName,
    };
    b.removeAttribute("aria-busy");
    box.className = was;
    return out;
  });
  eq(icon, { same: true, icon: "hidden", middle: true, moves: "busy-hop" }, "on an icon button they take the place of the icon, in the middle");
  eq(
    await page.innerText("#mwConnect"),
    "Connect to Mwakete",
    "with its words",
  );
  ok(before.height > 0, "the button is on the screen");
  await page.waitForFunction(
    () => document.getElementById("mwStatus").textContent === "Connected",
  );
  await page.waitForSelector("#mwConnect:not([aria-busy])", {
    state: "attached",
  });
  ok(true, "and are gone when it is done");
  slow = 0;
  await page.click('.tab[data-view="sale"]');
  await page.click('[data-add="tea"]');
  await page.waitForTimeout(400);
  eq(await page.locator("[aria-busy]").count(), 0, "none on a quick tap");

  console.log("Products from the online store come by themselves");
  await until(async () => (await names()).includes("Rice"), "Rice on the till");
  eq(
    await names(),
    ["Old Till Product", "Rice", "Salt", "Tea"],
    "a new one is added; the same name is not added twice",
  );
  eq(
    await page.evaluate(async () => {
      const [t, s, o] = await Promise.all(
        ["tea", "salt", "old"].map((id) => POSDB.get("products", id)),
      );
      return [
        t.mwaketeProductId,
        t.stock,
        !!s.mwaketeProductId,
        !!o.mwaketeProductId,
      ];
    }),
    ["P2", 5, false, false],
    "same name and price: linked; another price: left for a person",
  );
  ok(
    !calls.includes("createProduct") && shop.length === 3,
    "nothing that was on the till before was made public",
  );
  await setup();
  await until(
    async () => /same name: Salt/.test(await page.innerText("#mwSyncStatus")),
    "the name clash is told",
  );
  ok(true, "and the clash is told, with what to do");
  shop[0].price = 13;
  await online();
  await until(
    () =>
      page.evaluate(
        async () => (await POSDB.get("products", "mw_P1")).price === 13,
      ),
    "the new price",
  );
  ok(true, "a price changed online is taken over");

  console.log("A product added on the till goes online");
  await addProduct("Coconut Oil", 6, "food");
  await until(
    () => shop.some((x) => x.name === "Coconut Oil"),
    "Coconut Oil online",
  );
  await until(
    async () => /now on your mwakete/.test(await page.innerText("#toast")),
    "the message",
  );
  ok(true, "it is online, and the shop is told");
  await online();
  await page.waitForTimeout(3500);
  eq(
    [
      shop.filter((x) => x.name === "Coconut Oil").length,
      (await names()).filter((n) => n === "Coconut Oil").length,
      shop.length,
    ],
    [1, 1, 4],
    "once online, once on the till, nothing else",
  );
  await addProduct("Mystery Box", 4, "");
  await until(
    () =>
      page.evaluate(() =>
        /Mystery Box needs a category/.test(
          document.getElementById("mwAutoState").textContent,
        ),
      ),
    "the missing category",
  );
  eq(shop.length, 4, "without a category it waits, and the reason is shown");

  console.log("No internet: it waits, then goes");
  down = true;
  await addProduct("Island Soap", 2, "food");
  await page.waitForTimeout(3200);
  ok(!shop.some((x) => x.name === "Island Soap"), "not online yet");
  down = false;
  slow = 700;
  const creates = () => calls.filter((c) => c === "createProduct").length;
  const createdBefore = creates();
  await online();
  await until(() => creates() > createdBefore, "the soap on its way");
  // Sold while mwakete.com is still answering: it was sent with 7.
  await page.evaluate(async () => {
    const p = (await POSDB.all("products")).find(
      (x) => x.name === "Island Soap",
    );
    await POSDB.addStock(p.id, -2);
  });
  const soap = () => shop.find((x) => x.name === "Island Soap");
  await until(soap, "Island Soap online");
  slow = 0;
  ok(true, "online again: it goes by itself");
  await until(() => soap().stock === 5, "the 2 sold meanwhile");
  ok(true, "2 sold while it was being put online: 7 becomes 5 online too");

  console.log("A product removed here stays away");
  await page.evaluate(async () => {
    const p = await POSDB.get("products", "mw_P1");
    await POSDB.remove("products", "mw_P1");
    await StockLink.forget(p);
  });
  shop[1].price = 3.5; // something else changes, so the whole list is looked at again
  await online();
  await until(
    () =>
      page.evaluate(
        async () => (await POSDB.get("products", "tea")).price === 3.5,
      ),
    "the next look",
  );
  ok(!(await names()).includes("Rice"), "Rice does not come back");

  console.log("Several tills on one cloud account");
  const cloud = (role, run) =>
    page.evaluate(
      ([r, mode]) => {
        Object.assign(FirebaseBackend, {
          isSignedIn: () => true,
          isVerified: () => true,
          role: () => r,
        });
        POSSynchroniser.run = async () => {
          if (mode === "fails") throw new Error("no cloud");
          // Another till added Fish; the cloud account has it, without its link to the online store.
          if (!(await POSDB.get("products", "fish")))
            await POSDB.put("products", {
              id: "fish",
              name: "Fish",
              price: 7,
              stock: 1,
              updatedAt: 1,
            });
        };
      },
      [role, run],
    );
  const fish = () =>
    page.evaluate(async () =>
      (await POSDB.all("products"))
        .filter((p) => p.name === "Fish")
        .map((p) => [p.id, !!p.mwaketeProductId]),
    );
  await cloud("cashier", "fails");
  listing("Fish", 7);
  await online();
  await page.waitForTimeout(2500);
  eq(await fish(), [], "a staff till adds nothing by itself");
  await cloud("owner", "fails");
  shop[1].price = 3.6;
  await online();
  await page.waitForTimeout(2500);
  eq(await fish(), [], "the cloud cannot be asked: nothing is added yet");
  await cloud("owner", "delivers");
  shop[1].price = 3.7;
  await online();
  await until(async () => (await fish()).some((x) => x[1]), "Fish linked");
  eq(
    await fish(),
    [["fish", true]],
    "the other till's product is linked, not doubled",
  );
  await page.evaluate(() => {
    Object.assign(FirebaseBackend, { isSignedIn: () => false });
    POSSynchroniser.run = async () => {};
  });

  console.log("Switched off");
  await setup();
  await page.uncheck("#mwAutoAdd");
  await page.uncheck("#mwAutoPublish");
  await page.waitForTimeout(200);
  listing("Bread", 2);
  const count = shop.length;
  await addProduct("Private Item", 5, "food");
  await online();
  await page.waitForTimeout(4000);
  eq(
    [(await names()).includes("Bread"), shop.length],
    [false, count],
    "nothing is added and nothing is put online",
  );

  console.log("Import my Mwakete products, while products also come by themselves");
  await setup();
  await page.click("#mwSeed");
  await page.waitForSelector("#mwSeedConfirm:visible");
  ok(
    /New: .*Bread/.test(await page.innerText("#mwSeedStatus")),
    "the preview names the new product",
  );
  ok(
    /same name: Salt\. /.test(await page.innerText("#mwSeedStatus")),
    "and the one that is left out because Salt is here already",
  );
  // Before it is confirmed, Bread arrives by itself, is sold, and gets a cost price.
  await page.check("#mwAutoAdd");
  await online();
  await until(async () => (await names()).includes("Bread"), "Bread by itself");
  await page.uncheck("#mwAutoAdd");
  down = true;
  const bread = shop.find((x) => x.name === "Bread");
  const breadId = "mw_" + bread.productId;
  await page.evaluate(
    (id) =>
      POSDB.update("products", id, (p) => ({
        ...p,
        stock: p.stock - 2,
        costPrice: 1.5,
      })),
    breadId,
  );
  await page.click("#mwSeedConfirm");
  await until(
    async () => /Imported/.test(await page.innerText("#mwSeedStatus")),
    "the result",
  );
  eq(
    await page.evaluate(async (id) => {
      const p = await POSDB.get("products", id);
      return [p.stock, p.costPrice];
    }, breadId),
    [3, 1.5],
    "the sale and the cost price on this till are kept",
  );
  eq(
    (await names()).filter((n) => n === "Salt").length,
    1,
    "Salt is not doubled",
  );
  ok(
    /same name: Salt\. /.test(await page.innerText("#mwSeedStatus")),
    "and the result names it, with what to do",
  );
  down = false;
  await online();
  await until(() => bread.stock === 3, "the sale online");
  ok(true, "and the store hears of the sale");
  listing("Honey", 11);
  await page.click("#mwSeed");
  await page.waitForSelector("#mwSeedConfirm:visible");
  await page.click("#mwSeedConfirm");
  await until(async () => (await names()).includes("Honey"), "Honey imported");
  ok(true, "a product that is still new is imported");
  await page.click("#mwSeed");
  await until(
    async () =>
      /Nothing new to import.*same name: Salt\. /.test(
        await page.innerText("#mwSeedStatus"),
      ),
    "Salt named when nothing is new",
  );
  ok(true, "with nothing new, Salt is still named");
  shop.find((x) => x.name === "Salt").name = "Salt 1kg";
  await page.click("#mwSeed");
  await page.waitForSelector("#mwSeedConfirm:visible");
  await page.click("#mwSeedConfirm");
  await until(
    async () => (await names()).includes("Salt 1kg"),
    "Salt 1kg imported",
  );
  ok((await names()).includes("Salt"), "with a clearer name both are here");
  listing("Butter", 4);
  await cloud("owner", "fails");
  await page.click("#mwSeed");
  await page.waitForSelector("#mwSeedConfirm:visible");
  await page.click("#mwSeedConfirm");
  await until(
    async () =>
      /cloud account could not be read/.test(
        await page.innerText("#mwSeedStatus"),
      ),
    "the reason",
  );
  ok(
    !(await names()).includes("Butter") &&
      (await page.isVisible("#mwSeedConfirm")),
    "the cloud cannot be asked: nothing is imported, and it can be tried again",
  );
  await page.evaluate(() => {
    POSSynchroniser.run = () => new Promise((r) => (window.cloudDone = r));
  });
  await page.click("#mwSeedConfirm");
  await page.waitForFunction(() => window.cloudDone);
  await page.click("#mwSeedCancel");
  await page.evaluate(() => window.cloudDone());
  await page.waitForFunction(
    () => !document.getElementById("mwSeedConfirm").disabled,
  );
  ok(
    !(await names()).includes("Butter") &&
      /Import cancelled/.test(await page.innerText("#mwSeedStatus")),
    "Cancel while the cloud is being read: nothing is imported",
  );
  await page.evaluate(() => {
    Object.assign(FirebaseBackend, { isSignedIn: () => false });
    POSSynchroniser.run = async () => {};
  });

  console.log("Install the app");
  await setup();
  ok(await page.isVisible("#installPanel"), "a computer has the section");
  for (const width of [390, 820]) {
    await page.setViewportSize({ width, height: 900 });
    ok(await page.isHidden("#installPanel"), width + " px wide does not");
  }

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
