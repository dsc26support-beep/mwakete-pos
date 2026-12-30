/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/photos.e2e.js
 * Product photos on Quick sale and in the cart: own photos, online photos with a copy for offline, the first letter, the switch.
 * SHOTS=<folder> also saves screenshots.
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
// The live site's own security rule, so a photo it would refuse is refused here too.
const csp = JSON.parse(
  fs.readFileSync(path.join(root, "firebase.json"), "utf8"),
)
  .hosting.headers.flatMap((h) => h.headers)
  .find((h) => h.key === "Content-Security-Policy").value;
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
      "content-security-policy": csp.replace("upgrade-insecure-requests", ""),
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
const png = fs.readFileSync(path.join(root, "assets/icon-192.png"));
const CLOUD = "https://res.cloudinary.com/shop/image/upload/";

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://localhost:" + server.address().port;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  const asked = [];
  await ctx.route("https://res.cloudinary.com/**", (r) => {
    const u = r.request().url();
    asked.push(u);
    // "big": the host refuses the small version. "gone": no photo at all.
    if (/gone/.test(u) || (/big/.test(u) && /w_96/.test(u)))
      return r.fulfill({ status: 404 });
    return r.fulfill({
      status: 200,
      contentType: "image/png",
      headers: { "access-control-allow-origin": "*" },
      body: png,
    });
  });
  const shot = async (name) => {
    if (process.env.SHOTS)
      await page.screenshot({ path: path.join(process.env.SHOTS, name) });
  };
  const load = async () => {
    await page.goto(base + "/");
    await page.waitForSelector("#productGrid .product-card, #emptyProducts");
    await page.waitForTimeout(500);
  };
  const photo = (id) =>
    page.evaluate((i) => {
      const el = document.querySelector(`[data-add="${i}"] .p-photo`);
      if (!el) return null;
      const im = el.querySelector("img");
      return im
        ? im.src.slice(0, 15) + (im.naturalWidth ? "" : " broken")
        : el.dataset.letter;
    }, id);
  const until = async (fn, what) => {
    for (let i = 0; i < 60; i++) {
      if (await fn()) return;
      await page.waitForTimeout(100);
    }
    throw new Error("never: " + what);
  };

  await load();
  await page.evaluate(async (cloud) => {
    const c = document.createElement("canvas");
    c.width = c.height = 96;
    const x = c.getContext("2d");
    x.fillStyle = "#c96";
    x.fillRect(0, 0, 96, 96);
    const own = c.toDataURL("image/jpeg");
    const put = (id, name, price, image, over = {}) =>
      POSDB.put("products", {
        id,
        name,
        price,
        stock: 9,
        sku: "",
        image,
        updatedAt: 1,
        ...over,
      });
    await put("own", "Rice 5kg", 12, own, {
      packs: [{ id: "k1", name: "Carton", units: 4, price: 44 }],
    });
    await put("net", "Coconut Oil", 6, cloud + "v1/oil.jpg");
    await put("big", "Tinned Fish", 3.5, cloud + "v1/big.jpg");
    await put("gone", "Sugar 1kg", 2.8, cloud + "v1/gone.jpg");
    await put("none", "Long Name Laundry Powder Family Pack 2kg", 14.9, "");
    await put(
      "bad",
      '"><img src=x onerror=alert(1)>',
      3,
      "javascript:alert(1)",
    );
    await refresh();
  }, CLOUD);

  console.log("On Quick sale");
  eq(await photo("own"), "data:image/jpeg", "a photo added on the till");
  await until(async () => /^data/.test(await photo("net")), "the online photo");
  ok(true, "a photo from mwakete.com");
  eq(
    asked.filter((u) => /oil/.test(u)),
    [CLOUD + "c_fill,w_96,h_96,q_auto,f_jpg/v1/oil.jpg"],
    "downloaded once, in the small version",
  );
  await until(async () => /^data/.test(await photo("big")), "the full photo");
  ok(true, "no small version: the photo itself is used");
  await until(() => asked.filter((u) => /gone/.test(u)).length === 2, "tried");
  eq(
    [await photo("gone"), await photo("none"), await photo("bad")],
    ["S", "L", "I"],
    "no photo, or one that cannot be loaded: the first letter",
  );
  eq(
    await page.evaluate(async () => {
      const p = await POSDB.get("products", "net");
      return [p.image, p.updatedAt];
    }),
    [CLOUD + "v1/oil.jpg", 1],
    "the copy is not put in the product, so it is never sent online",
  );
  eq(
    await page.getByRole("button", { name: /^Rice 5kg/ }).count(),
    1,
    "a screen reader hears the name, not the letter or the photo",
  );
  const n = asked.length;
  await page.fill("#productSearch", "oil");
  await page.fill("#productSearch", "");
  await page.waitForTimeout(300);
  eq(asked.length, n, "a search downloads nothing again");

  console.log("In the cart");
  await page.click('[data-add="net"]');
  await page.click('[data-add="none"]');
  eq(
    await page.locator("#cartItems .cart-line .p-photo.small").count(),
    2,
    "a small one on each line",
  );
  eq(
    await page.locator("#cartItems .cart-line .p-photo img").count(),
    1,
    "with the photo, or the letter",
  );
  ok(
    !(await page.evaluate(() =>
      JSON.stringify(document.querySelector("#cartItems").innerText).includes(
        "undefined",
      ),
    )),
    "and the line reads as before",
  );
  await shot("photos-computer.png");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#productGrid").scrollIntoViewIfNeeded();
  await page.evaluate(() =>
    document.getElementById("productSearch").scrollIntoView(),
  );
  ok(
    await page.evaluate(() =>
      [
        ...document.querySelectorAll("#productGrid .product-card, .cart-line"),
      ].every((b) => b.scrollWidth <= b.clientWidth + 1),
    ),
    "nothing is cut off on a phone",
  );
  await shot("photos-phone.png");
  await page.getByRole("button", { name: /2 items/ }).click();
  await page.waitForTimeout(400);
  ok(
    await page.locator("#cartItems .p-photo.small").first().isVisible(),
    "the phone's cart shows them too",
  );
  await shot("photos-phone-cart.png");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 900 });

  console.log("Offline");
  await until(
    () => page.evaluate(() => !!navigator.serviceWorker.controller),
    "the app works offline",
  );
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('[data-add="net"]');
  await until(async () => /^data/.test(await photo("net")), "offline photo");
  eq(asked.length, n, "the photo shows from the copy, after opening again");
  await page.evaluate(async (cloud) => {
    await POSDB.put("products", {
      id: "new",
      name: "Honey",
      price: 8,
      stock: 2,
      image: cloud + "v1/honey.jpg",
    });
    await refresh();
  }, CLOUD);
  eq(await photo("new"), "H", "one never seen before: its letter");
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await until(async () => /^data/.test(await photo("new")), "Honey's photo");
  ok(true, "the internet is back: the photo comes by itself");

  console.log("Copies nobody needs are removed");
  await page.evaluate(() => POSDB.remove("products", "net"));
  await load();
  const kept = await page.evaluate(
    () =>
      new Promise((done) => {
        indexedDB.open("mwakete-pos-photos").onsuccess = (e) => {
          e.target.result
            .transaction("photos")
            .objectStore("photos")
            .getAllKeys().onsuccess = (x) => done(x.target.result);
        };
      }),
  );
  eq(
    kept,
    [CLOUD + "v1/big.jpg", CLOUD + "v1/honey.jpg"],
    "only used ones stay",
  );

  console.log("Pack buttons");
  await page.evaluate(async () => {
    await POSDB.put("settings", { key: "tier", value: "wholesale" });
  });
  await load();
  eq(
    await page.locator('[data-add-pack="own"] .p-photo img').count(),
    1,
    "show the product's photo",
  );

  console.log("The switch");
  await page.click('.tab[data-view="setup"]');
  const box = page.locator('#settingsForm [name="productPhotos"]');
  ok(await box.isChecked(), "on from the start");
  await page.fill('#settingsForm [name="businessName"]', "Teuea Store");
  await box.uncheck();
  await page.click('#settingsForm button[type="submit"]');
  await until(
    async () => !(await page.locator(".p-photo").count()),
    "photos gone",
  );
  eq(
    await page.locator("#productGrid .with-photo").count(),
    0,
    "off: the buttons are as before",
  );
  await load();
  eq(await page.locator(".p-photo").count(), 0, "also after opening again");
  await page.click('.tab[data-view="setup"]');
  await box.check();
  await page.click('#settingsForm button[type="submit"]');
  await until(async () => !!(await photo("own")), "photos back");
  ok(true, "and on again");

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
