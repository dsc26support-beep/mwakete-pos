/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/links.e2e.js
 * The name of another page in a helper text, message or guide is a link to it, and there is a way back to the guide.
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
  await page.goto(base + "/");
  await page.waitForSelector("#year");
  await page.waitForTimeout(500);
  const view = () =>
    page.evaluate(() => document.querySelector(".tab.active").dataset.view);
  const guide = async (id) => {
    await page.click('.tab[data-view="help"]');
    if (await page.locator("[data-guide-back]").count())
      await page.click("[data-guide-back]");
    await page.fill("#helpSearch", "");
    await page.evaluate((x) => {
      const c = document.createElement("button");
      c.dataset.guide = x;
      document.getElementById("helpList").append(c);
      c.click();
    }, id);
    await page.waitForSelector(".guide-detail");
  };
  const link = (to) => page.locator(`.guide-detail a[data-go="${to}"]`).first();

  console.log("Links in a helper text");
  await page.click(".empty a[data-go='view:products']");
  eq(await view(), "products", "an empty product list leads to Products");
  ok(await page.isHidden("#backToGuide"), "no guide to go back to");

  console.log("Links in a guide, and back");
  await guide("g-backup");
  await link("setup:backupPanel").click();
  eq(await view(), "setup", "Backup opens Business setup");
  ok(
    await page.evaluate(() => document.getElementById("backupPanel").open),
    "with that section open",
  );
  ok(
    /Back to guide: Download and restore/.test(
      await page.innerText("#backToGuide"),
    ),
    "a button names the guide",
  );
  await page.click("#backToGuide");
  eq(await view(), "help", "it goes back");
  ok(
    /Download and restore/.test(await page.innerText(".guide-detail h3")),
    "to the same guide",
  );
  ok(await page.isHidden("#backToGuide"), "and the button is gone");

  console.log("A page this business type does not have");
  await guide("g-register");
  await link("view:register").click();
  eq(await view(), "setup", "it opens Business setup");
  ok(
    await page.evaluate(() => document.getElementById("tierPanel").open),
    "at Business type",
  );
  ok(
    /Register is in Retail and Wholesale/.test(await page.innerText("#toast")),
    "and says which types have it",
  );
  await page.click('[data-tier="retail"]');
  await page.click("#backToGuide");
  await link("view:register").click();
  eq(await view(), "register", "after the change the same link opens it");

  console.log("mwakete.com opens beside the POS");
  await guide("g-marketplace");
  const ext = page
    .locator('.guide-detail a[href*="integrations.html"]')
    .first();
  eq(
    [
      await ext.getAttribute("target"),
      await ext.getAttribute("rel"),
      await ext.innerText(),
    ],
    ["_blank", "noopener noreferrer", "POS & Integrations"],
    "in a new tab",
  );

  console.log("Messages the app writes later");
  await page.evaluate(() =>
    setSyncUI(
      "Sync needs attention",
      "1 rejected by your ledger. See Accounts.",
    ),
  );
  await page.waitForSelector('#syncDetail a[data-go="view:accounts"]');
  ok(true, "a new message gets its link");
  await page.evaluate(() => setSyncUI("Ready", "Nothing to see."));
  eq(await page.locator("#syncDetail a").count(), 0, "and loses it again");
  eq(
    await page.locator("a a, button a.page-link, label a.page-link").count(),
    0,
    "no link sits inside a button, a label or another link",
  );

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
