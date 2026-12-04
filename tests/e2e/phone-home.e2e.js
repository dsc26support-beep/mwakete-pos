/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/phone-home.e2e.js
 * Phone home screen (<= 699px): big buttons under an untouched header, and a scan screen with the camera strip on top,
 * the cart under it and a total + Next bar. The camera is faked (as in scan.e2e.js); a real phone camera is not covered.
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
  ".png": "image/png",
  ".webmanifest": "application/json",
  ".wasm": "application/wasm",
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
  const open = async (width, height) => {
    const ctx = await browser.newContext({
      viewport: { width, height },
      serviceWorkers: "block",
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.addInitScript(() => {
      window.__seen = null;
      window.BarcodeDetector = class {
        async detect() {
          return window.__seen ? [{ rawValue: window.__seen }] : [];
        }
      };
      const c = document.createElement("canvas");
      c.width = 16;
      c.height = 16;
      const g = c.getContext("2d");
      setInterval(() => {
        g.fillStyle =
          "#" +
          Math.floor(Math.random() * 0xffffff)
            .toString(16)
            .padStart(6, "0");
        g.fillRect(0, 0, 16, 16);
      }, 50);
      const md = navigator.mediaDevices;
      if (md) md.getUserMedia = async () => c.captureStream(20);
    });
    await page.goto(base + "/");
    await page.waitForSelector("#year", { state: "attached" });
    await page.evaluate(async () => {
      await TierCore.setTier(POSDB, "retail");
      await TierUI.apply();
      await POSDB.put("products", {
        id: "p1",
        name: "Tea",
        price: 4,
        stock: 9,
        sku: "9310000000012",
        updatedAt: 1,
      });
      await refresh();
      PhoneHomeUI.render();
    });
    return page;
  };
  const errors = [];
  const noScroll = (p) =>
    p.evaluate(
      () => document.documentElement.scrollHeight <= window.innerHeight + 1,
    );
  const cartQty = (p) => p.evaluate(() => cart.reduce((n, x) => n + x.qty, 0));
  const tiles = (p) =>
    p.$$eval("#phoneTiles [data-go]", (b) => b.map((x) => x.dataset.go));

  console.log("Phone home: buttons under an untouched header");
  const phone = await open(390, 844);
  ok(await phone.isVisible("#phoneHome"), "the home buttons are shown");
  ok(await phone.isVisible("#menuButton"), "the header is still there");
  const head = await phone.locator(".topbar").boundingBox();
  ok(head.height === 52 && head.y === 0, "the header keeps its 52 px bar");
  ok(
    (await phone.isVisible(".topbar .brand")) &&
      (await phone.isVisible("#syncNow")) &&
      (await phone.isVisible("#resumeSale")),
    "the logo, Sync and Held buttons are still in the header",
  );
  ok(
    await phone.isHidden("#productGrid"),
    "no product grid on the home screen",
  );
  ok(await phone.isHidden("#cartBarOpen"), "no cart bar on the home screen");
  const text = await phone.innerText("#phoneHome");
  ok(
    text
      .split("\n")
      .filter(Boolean)
      .every((l) => l.length <= 20),
    "only short button labels, no paragraphs",
  );
  const t = await tiles(phone);
  ok(
    t.includes("scan") && t.includes("sale") && t.includes("products"),
    "Scan, Quick sale and Products are offered",
  );
  ok(await noScroll(phone), "the page fits the window at 390 x 844");
  const box = await phone.locator('[data-go="scan"]').boundingBox();
  ok(
    box.height >= 48 && box.width >= 300,
    "the Scan button is big and full width",
  );

  console.log("Edition and role decide which buttons exist");
  await phone.evaluate(async () => {
    await TierCore.setTier(POSDB, "counter");
    await TierUI.apply();
    PhoneHomeUI.render();
  });
  ok(
    !(await tiles(phone)).includes("scan"),
    "no Scan button in the Counter edition (no barcode feature)",
  );
  ok(
    !(await tiles(phone)).includes("reports"),
    "no Reports button when reports are off",
  );
  await phone.evaluate(async () => {
    await TierCore.setTier(POSDB, "retail");
    await TierUI.apply();
    PhoneHomeUI.render();
  });
  ok(
    (await tiles(phone)).includes("scan"),
    "Scan comes back with the barcode feature",
  );

  console.log("Quick sale opens the till; Home comes back");
  await phone.click('[data-go="sale"]');
  ok(await phone.isVisible("#productGrid"), "the product grid shows");
  ok(await phone.isVisible("#cartBarOpen"), "and the cart bar");
  ok(
    await phone.isHidden("#phoneHome"),
    "the home buttons are hidden in the till",
  );
  ok(await noScroll(phone), "the till still fits the window (390 x 844)");
  await phone.click("#phoneBack");
  ok(await phone.isVisible("#phoneHome"), "Home returns to the buttons");

  console.log("A button opens an existing screen");
  await phone.click('[data-go="products"]');
  ok(await phone.isVisible("#view-products"), "Products opens");
  await phone.click("#menuButton");
  await phone.click('#drawer .tab[data-view="sale"]');
  ok(
    await phone.isVisible("#productGrid"),
    "the menu's Quick sale opens the till",
  );

  console.log("Scan screen: camera strip, cart list, total and Next");
  await phone.click("#phoneBack");
  await phone.click('[data-go="scan"]');
  await phone.waitForSelector("#scanPanel:not(.hidden)");
  ok(await phone.isVisible("#scanVideo"), "the camera is open");
  const v = await phone.locator("#scanVideo").boundingBox();
  const c = await phone.locator("#cartPanel").boundingBox();
  ok(
    v.width >= 389 && v.y >= 50 && v.height > 150 && v.height < 330,
    "the camera is a full-width strip at the top",
  );
  ok(c.y >= v.y + v.height - 1, "the cart list sits under the camera");
  ok(await phone.isVisible("#scanBar"), "the total and Next bar is shown");
  eq(await phone.isDisabled("#scanNext"), true, "Next waits for an item");
  await phone.evaluate(() => (window.__seen = "9310000000012"));
  await phone.waitForFunction(() => cart.length === 1);
  await phone.waitForTimeout(700);
  eq(await cartQty(phone), 1, "a scan adds the product once");
  ok(
    await phone.isVisible("#scanPanel"),
    "the camera stays open for the next scan",
  );
  ok(
    /Tea/.test(await phone.innerText("#cartItems")),
    "the item appears in the list under the camera",
  );
  eq(
    (await phone.innerText("#scanBarTotal")).trim(),
    "4.00",
    "the bar shows the total",
  );
  ok(await noScroll(phone), "the scan screen does not scroll the page");
  await phone.evaluate(() => (window.__seen = null));
  await phone.click("#scanNext");
  ok(await phone.isVisible("#paySheet"), "Next opens the payment sheet");
  await phone.click("#payClose");
  await phone.click("#scanClose");
  ok(await phone.isHidden("#scanPanel"), "Done closes the camera");
  ok(
    await phone.evaluate(
      () => document.getElementById("scanVideo").srcObject === null,
    ),
    "the camera stream is released",
  );
  ok(await phone.isVisible("#phoneHome"), "and returns to the home buttons");
  ok(await phone.isHidden("#scanBar"), "the Next bar is gone");
  eq(await cartQty(phone), 1, "the cart is kept");

  console.log("Wider than a phone: the till is unchanged");
  const wide = await open(1280, 720);
  ok(await wide.isHidden("#phoneHome"), "no home buttons on a wide screen");
  ok(await wide.isVisible("#productGrid"), "the product grid is shown");
  ok(await wide.isHidden("#phoneBack"), "no Home button on a wide screen");
  // the welcome card of a brand-new profile is dismissed first, as in till-layout.e2e.js
  await wide.evaluate(() =>
    document.getElementById("setupCard").classList.add("hidden"),
  );
  const dims = await wide.evaluate(
    () =>
      document.documentElement.scrollHeight +
      "/" +
      innerHeight +
      " card:" +
      !document.getElementById("setupCard").classList.contains("hidden"),
  );
  ok(await noScroll(wide), "no page scroll at 1280 x 720 (" + dims + ")");
  const tab = await open(800, 1280);
  ok(await tab.isHidden("#phoneHome"), "no home buttons on a tablet");

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
