/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/mwakete-link.e2e.js
 * Mwakete is NOT contacted: Playwright answers the script.google.com address with tests/helpers/fake-mwakete.js,
 * which checks the same rules the real backend checks (HMAC, 5-minute clock, duplicates, exact SKU, sessions).
 * So this proves the POS side only; it does not prove the live Mwakete service.
 */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { openView } = require("./helpers/till.js");
const { createFake } = require("../helpers/fake-mwakete.js");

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
  const fake = createFake();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const hosts = new Set();
  await ctx.route(/^https:\/\/(?!localhost)/, async (route) => {
    const req = route.request();
    if (req.method() !== "GET") hosts.add(new URL(req.url()).host);
    if (!/^https:\/\/script\.google\.com\//.test(req.url()))
      return route.abort();
    if (fake.state.offline) return route.abort();
    const out = await fake.fetchImpl(req.url(), {
      method: req.method(),
      headers: { "Content-Type": req.headers()["content-type"] },
      body: req.postData(),
    });
    return route.fulfill({
      status: out.status,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(await out.json()),
    });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/");
  await page.waitForSelector("#year");
  await openView(page, "setup");
  const status = () => page.innerText("#mwStatus");
  const toastText = () => page.innerText("#toast");
  const setting = (k) =>
    page.evaluate(async (key) => (await POSDB.get("settings", key))?.value, k);
  const posts = (action) => fake.state.calls.filter((c) => c.action === action);

  console.log("Before signing in");
  eq(await status(), "Not connected", "the status says not connected");
  eq(
    fake.state.calls.length,
    0,
    "nothing was sent to Mwakete just by opening the page",
  );

  console.log("A wrong password connects nothing and keeps nothing");
  await page.fill("#mwEmail", "seller@example.test");
  await page.fill("#mwPassword", "wrong-password");
  await page.click("#mwConnect");
  await until(
    async () => /incorrect/i.test(await toastText()),
    "refusal shown",
  );
  eq(await status(), "Not connected", "still not connected");
  eq(await setting("mwConnection"), undefined, "no sign-in was saved");
  eq(await page.inputValue("#mwPassword"), "", "the password box was cleared");

  console.log(
    "A wrong connection secret is caught by a ping before anything is saved",
  );
  await page.fill("#mwPassword", "right-password");
  await page.fill("#mwConnId", fake.state.connectionId);
  await page.fill("#mwSecret", "not-the-secret");
  await page.click("#mwConnect");
  await until(
    async () => /did not accept/i.test(await toastText()),
    "ping refused",
  );
  eq(await setting("mwConnection"), undefined, "nothing was saved");
  ok(
    posts("logoutOwner").length >= 1,
    "the half-finished sign-in was ended at Mwakete",
  );

  console.log("Connecting with the right details");
  await page.fill("#mwPassword", "right-password");
  await page.fill("#mwSecret", fake.state.secret);
  await page.click("#mwConnect");
  await until(
    async () => /^Connected to Test Store/.test(await status()),
    "connected",
  );
  const saved = await setting("mwConnection");
  ok(
    saved && saved.token && saved.connectedAt > 0,
    "the token and connect time are kept",
  );
  eq(await page.inputValue("#mwSecret"), "", "the secret box was cleared");
  eq(await page.inputValue("#mwPassword"), "", "the password box was cleared");
  const dump = await page.evaluate(async () => {
    const s = await POSDB.all("settings");
    return JSON.stringify(s);
  });
  ok(!dump.includes("right-password"), "the password is stored nowhere");
  ok(
    await page.isHidden("#mwForm"),
    "the sign-in form is hidden once connected",
  );
  ok(await page.isVisible("#mwSync"), "Sync now is shown");
  const sentWithPassword = fake.state.calls.filter((c) => c.body.password);
  ok(
    sentWithPassword.every((c) => c.action === "customerPasswordLogin"),
    "the password was sent only to the sign-in call",
  );
  ok(
    fake.state.calls.every((c) => c.contentType === "text/plain;charset=utf-8"),
    "every call is a plain-text POST (no CORS preflight)",
  );

  console.log("Products and sales");
  const t = Date.now();
  await page.evaluate(
    async ({ t }) => {
      await POSDB.put("products", {
        id: "p1",
        name: "Tea",
        sku: "TEA-1",
        price: 4.5,
        stock: 5,
      });
      await POSDB.put("products", {
        id: "p9",
        name: "Mystery",
        sku: "NOPE-9",
        price: 1,
        stock: 5,
      });
      const mk = (id, at, sku, pid) => ({
        id,
        createdAt: at,
        currency: "AUD",
        items: [
          { productId: pid, sku, name: "Item", unitPrice: 4.5, quantity: 1 },
        ],
        total: 4.5,
        paymentMethod: "cash",
        paymentVerified: true,
        syncStatus: "pending",
      });
      await POSDB.put("sales", mk("old1", t - 10 * 60 * 1000, "TEA-1", "p1"));
      await POSDB.put("sales", mk("new1", t + 1, "TEA-1", "p1"));
      await POSDB.put("sales", mk("odd1", t + 2, "NOPE-9", "p9"));
    },
    { t: saved.connectedAt },
  );
  await page.click("#mwSync");
  await until(async () => {
    const r = await page.evaluate(() => POSDB.all("mwOutbox"));
    return r.length === 2 && r.every((x) => x.status !== "pending");
  }, "outbox settled");
  const rows = await page.evaluate(() => POSDB.all("mwOutbox"));
  const by = Object.fromEntries(rows.map((r) => [r.id, r.status]));
  eq(
    by,
    { "sale:new1": "synced", "sale:odd1": "attention" },
    "only the new sales were queued; the match and the mismatch are told apart",
  );
  eq(fake.state.stock["TEA-1"], 9, "Mwakete's stock went down by exactly one");
  const s1 = await page.evaluate(() => POSDB.get("sales", "new1"));
  eq(
    s1.syncStatus,
    "pending",
    "the cloud-account sync status of the sale is untouched",
  );
  ok(
    /need you/.test(await status()),
    "the status says something needs the seller",
  );
  ok(
    await page.isVisible("#mwQueue button"),
    "the stuck sale shows a Retry button",
  );
  ok(
    /NOPE-9|could not be matched/i.test(await page.innerText("#mwQueue")),
    "and says why",
  );

  console.log("The read-only lists");
  await until(
    async () => /Products matched: 1/.test(await page.innerText("#mwLists")),
    "catalogue shown",
  );
  const lists = await page.innerText("#mwLists");
  ok(/not matched: 1/.test(lists), "unmatched Mwakete products are listed");
  ok(/Marketplace orders: 1/.test(lists), "the marketplace order is shown");
  ok(
    !/Ana|ana@example|Betio|\+686/.test(lists),
    "no customer name, email, phone or address is shown",
  );
  const pos = await page.evaluate(() => POSDB.get("products", "p1"));
  eq(pos.stock, 5, "reading Mwakete changed no POS stock");

  console.log("Mwakete down: the sale waits and is sent once when it is back");
  await page.evaluate(async () => {
    await POSDB.put("sales", {
      id: "late1",
      createdAt: Date.now(),
      currency: "AUD",
      items: [
        {
          productId: "p1",
          sku: "TEA-1",
          name: "Tea",
          unitPrice: 4.5,
          quantity: 2,
        },
      ],
      total: 9,
      paymentMethod: "cash",
      paymentVerified: true,
      syncStatus: "pending",
    });
  });
  fake.state.down = true;
  await page.click("#mwSync");
  await until(async () => {
    const r = await page.evaluate(() => POSDB.get("mwOutbox", "sale:late1"));
    return r && r.attempts === 1;
  }, "first failed attempt");
  let late = await page.evaluate(() => POSDB.get("mwOutbox", "sale:late1"));
  eq(late.status, "pending", "a sale Mwakete could not take stays pending");
  fake.state.down = false;
  await page.evaluate(async () => {
    const r = await POSDB.get("mwOutbox", "sale:late1");
    await POSDB.put("mwOutbox", { ...r, nextAt: 0 });
  });
  await page.click("#mwSync");
  await until(
    async () =>
      (await page.evaluate(() => POSDB.get("mwOutbox", "sale:late1")))
        .status === "synced",
    "synced after recovery",
  );
  eq(fake.state.stock["TEA-1"], 7, "two more units, counted once");
  await page.click("#mwSync");
  await page.waitForTimeout(500);
  eq(
    posts("posPush").filter((c) => /late1/.test(c.body.payload)).length >= 1,
    true,
    "it was sent",
  );
  eq(fake.state.stock["TEA-1"], 7, "syncing again changes nothing");

  console.log("Backups never carry the sign-in or the secret");
  const backup = await page.evaluate(async () => {
    const data = {};
    for (const s of Object.keys(BackupCore.STORES))
      data[s] = await POSDB.all(s);
    return JSON.stringify(BackupCore.build(data));
  });
  ok(!backup.includes(fake.state.secret), "the secret is not in a backup");
  ok(
    !backup.includes('"mwConnection"') && !backup.includes("mwOutbox"),
    "neither the connection nor the outbox is in a backup",
  );

  console.log("Sign out and disconnect");
  await page.click("#mwSignOut");
  await until(
    async () => /sign in again/i.test(await status()),
    "signed-out status",
  );
  eq((await setting("mwConnection")).token, "", "the token was forgotten");
  ok((await setting("mwConnection")).secret, "sales can still be sent");
  await page.waitForSelector("#mwForm", { state: "visible" });
  await page.fill("#mwEmail", "seller@example.test");
  await page.fill("#mwPassword", "right-password");
  await page.click("#mwConnect");
  await until(async () => /^Connected/.test(await status()), "signed in again");
  await page.click("#mwDisconnect");
  await until(async () => (await status()) === "Not connected", "disconnected");
  eq(
    await setting("mwConnection"),
    undefined,
    "disconnecting removes the connection and the secret",
  );

  eq(
    [...hosts],
    ["script.google.com"],
    "the only outside address anything was sent to is Mwakete's script address",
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
