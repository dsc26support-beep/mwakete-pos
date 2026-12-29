/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/brand.e2e.js
 * Store logo and name: initials in a circle by default, upload shrinks and shows in the header, sign-in panel and receipt,
 * survives a reload (cached for first paint), refuses unsafe files, can be removed, and nothing leaves the device.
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
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const page = await ctx.newPage();
  await require("../helpers/open-setup")(page);
  const errors = [];
  const outbound = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (
      m.type() === "error" &&
      !/fonts\.g|ERR_|Failed to load resource/.test(m.text())
    )
      errors.push(m.text());
  });
  page.on("request", (r) => {
    if (
      !r.url().startsWith(base) &&
      !r.url().startsWith("data:") &&
      !r.url().startsWith("blob:") &&
      !/fonts\.(googleapis|gstatic)\.com|gstatic\.com\/firebasejs\//.test(
        r.url(),
      )
    )
      outbound.push(r.method() + " " + r.url());
  });
  await page.goto(base + "/");
  await page.waitForSelector("#brandName");
  await page.waitForFunction(
    () => window.BrandUI && typeof POSDB !== "undefined",
  );

  const header = () =>
    page.evaluate(() => {
      const m = document.querySelector(".topbar .brand-mark");
      return {
        text: m.textContent,
        img: !!m.querySelector("img"),
        initials: m.classList.contains("is-initials"),
        name: document.getElementById("brandName").textContent,
        sub: document.getElementById("brandSub").textContent,
        others: [
          document.title,
          document.getElementById("pageHeading").textContent,
          document.getElementById("footerName").textContent,
        ],
      };
    });

  console.log("No name, no logo: the usual M");
  eq(
    await header(),
    {
      text: "M",
      img: false,
      initials: false,
      name: "Add your business name",
      sub: "Mwakete POS",
      others: ["Mwakete POS", "Simple sales. Even offline.", "Mwakete POS"],
    },
    "header shows the M mark and asks for the business name",
  );
  await page.click(".topbar .brand");
  ok(
    await page.evaluate(
      () =>
        document.activeElement.name === "businessName" &&
        !document.getElementById("view-setup").classList.contains("hidden"),
    ),
    "tapping it opens Business setup at the name box",
  );
  await page.click('.tab[data-view="sale"]');

  console.log("Name only: initials in a circle");
  await page.evaluate(async () => {
    await POSDB.put("settings", {
      key: "businessName",
      value: "Sunrise Fish Market",
    });
    await BrandUI.render();
  });
  eq(
    await header(),
    {
      text: "SF",
      img: false,
      initials: true,
      name: "Sunrise Fish Market",
      sub: "",
      others: [
        "Sunrise Fish Market",
        "Sunrise Fish Market",
        "Sunrise Fish Market",
      ],
    },
    "header, tab, heading and footer show the store name only",
  );
  await page.click(".topbar .brand");
  ok(
    await page.isVisible("#view-sale"),
    "with a name, tapping the header leaves the screen as it is",
  );
  const radius = await page.evaluate(
    () =>
      getComputedStyle(document.querySelector(".topbar .brand-mark"))
        .borderRadius,
  );
  ok(/50%|18px/.test(radius), "initials mark is a circle (" + radius + ")");

  console.log("Saving the name in Business setup updates the header");
  await page.click('.tab[data-view="setup"]');
  await page.fill('#settingsForm [name="businessName"]', "Teuea Store");
  await page.click('#settingsForm button[type="submit"]');
  await page.waitForFunction(
    () => document.getElementById("brandName").textContent === "Teuea Store",
  );
  eq((await header()).text, "TS", "header initials follow the saved name");

  console.log("Upload a big logo");
  const big = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 600;
    c.height = 300;
    const g = c.getContext("2d");
    g.fillStyle = "#e91e63";
    g.fillRect(0, 0, 600, 300);
    g.fillStyle = "#fff";
    g.fillRect(100, 100, 400, 100);
    return c.toDataURL("image/png");
  });
  await page.setInputFiles("#logoFile", {
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(big.split(",")[1], "base64"),
  });
  await page.waitForSelector(".topbar .brand-mark img");
  const stored = await page.evaluate(async () => {
    const v = (await POSDB.get("settings", "businessLogo")).value;
    const dims = await new Promise((res) => {
      const i = new Image();
      i.onload = () => res([i.naturalWidth, i.naturalHeight]);
      i.src = v;
    });
    return { prefix: v.slice(0, 22), dims, len: v.length };
  });
  eq(stored.prefix, "data:image/png;base64,", "stored as a PNG data URL");
  eq(stored.dims, [256, 128], "shrunk to 256 px on the long side, shape kept");
  ok(stored.len <= 400000, "stored logo is small (" + stored.len + " chars)");
  const after = await header();
  ok(after.img && !after.initials, "header now shows the logo, not initials");
  ok(
    await page.evaluate(
      () => !!document.querySelector("#cloudPanel .brand-mark img"),
    ),
    "sign-in panel shows the logo",
  );
  ok(
    await page.evaluate(() => !!document.querySelector(".logo-preview img")),
    "settings preview shows the logo",
  );
  ok(await page.isVisible("#logoRemove"), "Remove logo button appears");

  console.log("Receipt shows the logo above the text");
  await page.evaluate(() => RetailUI.showText("RECEIPT TEXT\nTotal 5.00"));
  await page.waitForSelector("#receiptBody .receipt-brand img");
  ok(
    /RECEIPT TEXT/.test(await page.innerText("#receiptBody pre.receipt")),
    "receipt text is still plain text",
  );
  eq(
    await page.innerText("#receiptBody .receipt-brand strong"),
    "Teuea Store",
    "receipt shows the store name",
  );
  await page.evaluate(() => RetailUI.showText("SECOND"));
  eq(
    await page.locator("#receiptBody .receipt-brand").count(),
    1,
    "opening another receipt does not stack logos",
  );
  await page.click("#receiptClose");

  console.log("Reload: logo is back at once and still saved");
  await page.reload();
  await page.waitForSelector(".topbar .brand-mark img");
  ok(true, "header logo is there after reload");
  ok(
    await page.evaluate(() => !!localStorage.getItem("mwakete.brand")),
    "a device copy is kept for the first paint",
  );

  console.log("Unsafe files are refused");
  const before = await page.evaluate(
    async () => (await POSDB.get("settings", "businessLogo")).value,
  );
  await page.setInputFiles("#logoFile", {
    name: "x.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>',
    ),
  });
  await page.waitForFunction(() =>
    /PNG, JPG or WebP/.test(document.getElementById("toast").textContent),
  );
  ok(true, "SVG is refused with a plain message");
  await page.setInputFiles("#logoFile", {
    name: "fake.png",
    mimeType: "image/png",
    buffer: Buffer.from("this is not a picture"),
  });
  await page.waitForFunction(() =>
    /could not use that picture/.test(
      document.getElementById("toast").textContent,
    ),
  );
  ok(true, "a broken picture is refused with a plain message");
  eq(
    await page.evaluate(
      async () => (await POSDB.get("settings", "businessLogo")).value,
    ),
    before,
    "the saved logo is unchanged by refused files",
  );

  console.log("Remove the logo");
  await page.click('.tab[data-view="setup"]');
  await page.click("#logoRemove");
  await page.waitForFunction(
    () => !document.querySelector(".topbar .brand-mark img"),
  );
  eq((await header()).text, "TS", "initials come back");
  ok(await page.isHidden("#logoRemove"), "Remove button hides again");
  eq(
    await page.evaluate(
      async () => (await POSDB.get("settings", "businessLogo")) || null,
    ),
    null,
    "logo is gone from the device",
  );

  // The shared category list (js/marketplace-categories.js): a plain download, nothing is sent.
  const LIST =
    "GET https://mwakete.com/assets/data/marketplace-categories.json";
  eq(
    outbound.filter((r) => r !== LIST),
    [],
    "no request left this page for the logo (app's own fonts and Firebase scripts aside)",
  );
  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " checks passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
