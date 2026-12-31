/* Browser test: a till that updates gets the new files, also when the browser still holds the old ones.
 * The site lets browsers keep files for an hour. Two releases within that hour: the new service worker filled its store
 * with the OLD files, so the till said the new version and ran the old code, until the release after (31 Dec 2026).
 * The server below sends the headers the live site sent then, so the service worker must cope by itself.
 * Not part of `npm test`: NODE_PATH=$(npm root -g) node tests/e2e/update.e2e.js */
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
let release = 1; // which release the site has
const server = http.createServer((req, res) => {
  let p = req.url.split("?")[0];
  if (p === "/") p = "/index.html";
  fs.readFile(path.join(root, p), (e, d) => {
    if (e) {
      res.writeHead(404);
      return res.end();
    }
    if (p === "/service-worker.js")
      d = String(d).replace(
        /mwakete-pos-shell-v\d+/,
        "mwakete-pos-shell-test" + release,
      );
    if (p === "/js/photos.js") d = d + "\nwindow.__release = " + release + ";";
    res.writeHead(200, {
      "content-type": types[path.extname(p)] || "text/plain",
      "cache-control": p === "/service-worker.js" ? "no-cache" : "max-age=3600",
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

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://localhost:" + server.address().port + "/";
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const store = () => page.evaluate(() => caches.keys());
  const settled = async (name) => {
    for (let i = 0; i < 80; i++) {
      const keys = await store();
      if (
        keys.length === 1 &&
        keys[0].endsWith(name) &&
        (await page.evaluate(() => !!navigator.serviceWorker.controller))
      )
        return;
      await page.waitForTimeout(150);
    }
    throw new Error(
      "the service worker did not change to " + name + ": " + (await store()),
    );
  };
  await page.goto(url);
  await settled("test1");
  await page.reload();
  eq(await page.evaluate(() => window.__release), 1, "the first release runs");

  release = 2;
  await page.evaluate(async () =>
    (await navigator.serviceWorker.getRegistration()).update(),
  );
  await settled("test2");
  await page.waitForSelector("#updateBar:not(.hidden)");
  await page.click("#updateReload");
  await page.waitForFunction(() => window.__release !== undefined);
  eq(
    await page.evaluate(() => window.__release),
    2,
    "a minute later the next one: Reload now runs the new code, not the old",
  );

  await ctx.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.__release !== undefined);
  eq(
    await page.evaluate(() => window.__release),
    2,
    "and it still does without internet",
  );

  const headers = JSON.parse(
    fs.readFileSync(path.join(root, "firebase.json"), "utf8"),
  ).hosting.headers;
  eq(
    headers
      .find((h) => h.source === "**")
      .headers.find((h) => h.key === "Cache-Control")?.value,
    "no-cache",
    "the live site asks browsers to check every file, too",
  );
  console.log("\n" + passed + " checks passed");
  await browser.close();
  server.close();
})().catch((e) => {
  console.error("\nFAILED: " + e.message);
  process.exit(1);
});
