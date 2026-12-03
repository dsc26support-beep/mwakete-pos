/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/backend-confirm.e2e.js
 * The sample Google Apps Script cannot check who is calling it, so the owner must confirm its address once before
 * anything is sent to it. An unconfirmed address (for example one saved by an older version) sends nothing.
 */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { openView } = require("./helpers/till.js");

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
const eq = (a, b, m) => {
  assert.deepEqual(a, b, m);
  passed++;
  console.log("  ✓ " + m);
};
// Poll from Node: a Playwright wait with an async function is always true.
async function until(fn, label, ms = 10000) {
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
  let calls = 0;
  await ctx.route("https://script.google.com/**", (route) => {
    calls++;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ ok: true, acceptedIds: [] }),
    });
  });
  const page = await ctx.newPage();
  const errors = [];
  const dialogs = [];
  let answer = true;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    return answer ? d.accept() : d.dismiss();
  });
  await page.goto(base + "/");
  await page.waitForSelector("#year");
  await openView(page, "setup");
  const setting = (k) =>
    page.evaluate(async (key) => (await POSDB.get("settings", key))?.value, k);
  const saveUrl = async (url) => {
    // The business name is a required field; without it the browser blocks the submit.
    await page.fill('#settingsForm [name="businessName"]', "Test Shop");
    await page.fill('#settingsForm [name="apiUrl"]', url);
    await page.click('#settingsForm button[type="submit"]');
  };
  const A = "https://script.google.com/macros/s/AAA/exec";
  const B = "https://script.google.com/macros/s/BBB/exec";

  console.log("Declining the notice saves nothing");
  answer = false;
  await saveUrl(A);
  await until(
    async () => /not confirmed/i.test(await page.innerText("#toast")),
    "decline message",
  );
  ok(
    dialogs.some((m) => /cannot check who is calling/.test(m)),
    "the notice says the script cannot check who is calling",
  );
  eq(await setting("apiUrl"), undefined, "the address was not saved");
  eq(await setting("apiUrlAck"), undefined, "and nothing was confirmed");

  console.log("Accepting saves and confirms that exact address");
  answer = true;
  await saveUrl(A);
  await until(async () => (await setting("apiUrl")) === A, "address saved");
  eq((await setting("apiUrlAck")).url, A, "the confirmation names the address");
  const asked = dialogs.length;
  await saveUrl(A);
  await page.waitForTimeout(800);
  eq(dialogs.length, asked, "saving the same address again does not ask again");
  await saveUrl(B);
  await until(async () => (await setting("apiUrl")) === B, "new address saved");
  ok(dialogs.length > asked, "a different address asks again");

  console.log(
    "An unconfirmed address (saved by an older version) sends nothing",
  );
  await page.evaluate(async () => {
    await POSDB.remove("settings", "apiUrlAck");
    await POSDB.put("sales", {
      id: "s1",
      createdAt: Date.now(),
      currency: "AUD",
      items: [{ productId: "p1", name: "Tea", unitPrice: 2.5, quantity: 2 }],
      total: 5,
      paymentMethod: "cash",
      paymentVerified: true,
      syncStatus: "pending",
    });
  });
  calls = 0;
  await page.click("#syncNow");
  await until(
    async () =>
      /has not been confirmed/i.test(
        (await page.innerText("#toast")) +
          " " +
          (await page.innerText("#syncStatus")),
      ),
    "unconfirmed message",
  );
  eq(calls, 0, "no request reached the backend");
  const sale = await page.evaluate(() => POSDB.get("sales", "s1"));
  eq(sale.syncStatus, "pending", "the sale is still safe and pending");

  console.log("Confirming it again lets syncing continue");
  await saveUrl(B);
  await until(async () => !!(await setting("apiUrlAck")), "confirmed again");
  await page.click("#syncNow");
  await until(async () => calls > 0, "a request was made");
  ok(true, "the backend is used once its address is confirmed");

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
