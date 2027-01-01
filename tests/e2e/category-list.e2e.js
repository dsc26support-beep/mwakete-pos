/* Browser test: the category list of mwakete.com reaches the till under the security rules of the live site (firebase.json).
 * Until 1 January 2027 those rules refused it, without a word: the till went on with the list that is built in.
 * Not part of `npm test`: NODE_PATH=$(npm root -g) node tests/e2e/category-list.e2e.js */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const MC = require("../../js/marketplace-categories.js");

const root = path.join(__dirname, "../..");
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/json",
};
const csp = JSON.parse(
  fs.readFileSync(path.join(root, "firebase.json"), "utf8"),
)
  .hosting.headers.flatMap((h) => h.headers)
  .find((h) => /^content-security-policy$/i.test(h.key)).value;
const server = http.createServer((req, res) => {
  let p = req.url.split("?")[0];
  if (p === "/") p = "/index.html";
  fs.readFile(path.join(root, p), (e, d) => {
    res.writeHead(e ? 404 : 200, {
      "content-type": types[path.extname(p)] || "text/plain",
      "content-security-policy": csp.replace(/upgrade-insecure-requests;?/, ""),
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

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  await ctx.route(/gstatic\.com|googleapis\.com|script\.google/, (r) =>
    r.abort(),
  );
  await ctx.route(/mwakete\.com/, (r) =>
    r.fulfill({
      headers: { "access-control-allow-origin": "*" }, // as GitHub Pages sends it
      json: {
        schema: 1,
        categories: [
          ...MC.BUNDLED,
          {
            id: "brand-new",
            label: "Brand New Category",
            order: 50,
            types: ["product"],
          },
        ],
      },
    }),
  );
  const page = await ctx.newPage();
  const refused = [];
  page.on("console", (m) => {
    if (/Content Security Policy/.test(m.text())) refused.push(m.text());
  });
  await page.goto("http://localhost:" + server.address().port + "/");
  await page.waitForFunction(
    () => MarketplaceCategories.byId("brand-new"),
    null,
    { timeout: 8000 },
  );
  ok(true, "a category that is new on mwakete.com is on the till");
  await page.evaluate(() =>
    POSDB.put("products", { id: "x", name: "X", price: 1 }),
  );
  await page.reload();
  await page.waitForTimeout(600);
  ok(
    await page.evaluate(() => !!MarketplaceCategories.byId("brand-new")),
    "and stays there",
  );
  ok(
    !refused.some((t) => /mwakete\.com/.test(t)),
    "the security rules do not refuse the list",
  );
  const other = await page.evaluate(() =>
    fetch("https://mwakete.com/other.json").then(
      () => "read",
      () => "refused",
    ),
  );
  ok(
    other === "refused",
    "nothing else of mwakete.com may be read by the page",
  );
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("FAILED", e);
  process.exit(1);
});
