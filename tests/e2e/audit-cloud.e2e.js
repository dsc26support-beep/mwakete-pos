/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/audit-cloud.e2e.js
 * The cloud copy of the activity log: refused, sent, sent once, and kept apart per business. [POS-158]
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
// Poll from Node: a Playwright wait with an async function is always true.
async function until(fn, label, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > end) throw new Error("timed out: " + label);
    await new Promise((r) => setTimeout(r, 100));
  }
}

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://localhost:" + server.address().port;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(base + "/");
  await page.waitForSelector("#year");
  await page.evaluate(async () => {
    window.cloud = { biz: "OWNER", refuse: false, got: [] };
    FirebaseBackend.isSignedIn = () => true;
    FirebaseBackend.role = () => "owner";
    FirebaseBackend.businessId = () => cloud.biz;
    FirebaseBackend.sync = async (p) => {
      if (!cloud.refuse)
        cloud.got.push(...p.audit.map((e) => cloud.biz + ":" + e.detail));
      return {
        acceptedIds: p.transactions.map((s) => s.id),
        acceptedPaymentIds: [],
        acceptedExtra: {},
        rejected: [],
        acceptedAudit: cloud.refuse ? [] : p.audit.map((e) => e.id),
        auditDenied: cloud.refuse && p.audit.length > 0,
      };
    };
  });
  const sync = () => page.evaluate(() => POSSynchroniser.run());
  const note = (d) => page.evaluate((x) => Audit.log("product-edit", x), d);
  const line = () => page.textContent("#auditCloudState");
  const got = () => page.evaluate(() => cloud.got);

  console.log("The cloud rules do not have the log yet");
  await page.evaluate(() => (cloud.refuse = true));
  await note("one");
  await page.evaluate(() =>
    POSDB.put("sales", {
      id: "s1",
      createdAt: 1,
      items: [],
      total: 1,
      syncStatus: "pending",
    }),
  );
  await sync();
  await until(async () => /not enabled yet/.test(await line()), "refused line");
  ok(true, "Settings says the cloud copy is not enabled yet");
  ok(
    (await page.evaluate(
      async () => (await POSDB.get("sales", "s1")).syncStatus,
    )) === "synced",
    "and sales sync as before",
  );

  console.log("The rules are published");
  await page.evaluate(() => (cloud.refuse = false));
  await sync();
  await until(async () => /up to date/.test(await line()), "up to date");
  ok((await got()).includes("OWNER:one"), "what was waiting is sent");
  await note("two");
  await until(async () => /1 entry waiting/.test(await line()), "one waiting");
  await sync();
  const list = await got();
  ok(
    list.filter((x) => x === "OWNER:one").length === 1 &&
      list.includes("OWNER:two"),
    "a new entry is sent once, the old ones are not sent again",
  );

  console.log("A long log goes up by itself");
  for (let i = 0; i < 12; i++)
    await page.evaluate(async (k) => {
      for (let j = 0; j < 10; j++) await Audit.log("product-edit", "n" + (k * 10 + j));
    }, i);
  await sync();
  await until(async () => (await got()).includes("OWNER:n119"), "all rounds");
  await until(async () => /up to date/.test(await line()), "up to date again");
  ok(true, "120 entries in rounds of 50");

  console.log("Another business signs in on the same device");
  await note("private to OWNER");
  await page.evaluate(() => (cloud.biz = "OTHER"));
  await sync();
  await note("three");
  await sync();
  ok(
    JSON.stringify((await got()).filter((x) => x.startsWith("OTHER:"))) ===
      '["OTHER:three"]',
    "it receives only its own entries",
  );

  ok(
    errors.length === 0,
    "no page errors" + (errors.length ? ": " + errors[0] : ""),
  );
  console.log("\n" + passed + " browser checks passed");
  await browser.close();
  server.close();
})().catch(async (e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
