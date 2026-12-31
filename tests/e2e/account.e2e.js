/* Browser test: a till that signs in to another cloud account keeps its products and asks what to do with them.
 * Not part of `npm test`: NODE_PATH=$(npm root -g) node tests/e2e/account.e2e.js
 * The cloud is a stand-in inside the page; the rules of the choice are in tests/product-account.test.js. */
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
  let answer = true;
  page.on("dialog", (d) => (answer ? d.accept() : d.dismiss()));
  await page.goto(base + "/");
  await page.waitForSelector("#year");
  await page.evaluate(async () => {
    window.cloud = { id: "A", lists: { A: {}, B: { tea: { id: "tea", name: "Tea", price: 1, stock: 1, updatedAt: 5 } } } };
    const F = FirebaseBackend;
    F.isSignedIn = F.isVerified = () => true;
    F.role = F.staffRole = () => "owner";
    F.email = () => cloud.id.toLowerCase() + "@x.test";
    F.uid = F.businessId = () => cloud.id;
    F.listStaff = async () => [];
    F.sync = async (p) => {
      const list = cloud.lists[cloud.id];
      for (const x of p.products) list[x.id] = { id: x.id, name: x.name, price: x.price, stock: x.stock, updatedAt: x.updatedAt };
      return {
        acceptedIds: p.transactions.map((s) => s.id),
        acceptedPaymentIds: [],
        acceptedExtra: {},
        rejected: [],
        acceptedAudit: p.audit.map((x) => x.id),
        acceptedProducts: p.products.map((x) => ({ id: x.id, updatedAt: x.updatedAt })),
        cloudProducts: Object.values(list),
      };
    };
    for (const id of ["Socks", "Rice"])
      await POSDB.put("products", { id, name: id, price: 5, stock: 10, costPrice: 3, updatedAt: 100 });
    await refresh();
  });
  const sync = () => page.evaluate(() => POSSynchroniser.run());
  const here = () => page.evaluate(async () => (await POSDB.all("products")).map((p) => p.id).sort().join());
  const inCloud = (a) => page.evaluate((x) => Object.keys(cloud.lists[x]).sort().join(), a);
  const signIn = (a) => page.evaluate((x) => void (cloud.id = x), a);
  const notice = () => page.locator("#cloudHeld").getAttribute("class").then((c) => !/\bhidden\b/.test(c));

  console.log("In step with account A");
  await sync();
  ok((await inCloud("A")) === "Rice,Socks" && !(await notice()), "both products are in account A, no message");

  console.log("Signed in to account B");
  await signIn("B");
  await sync();
  ok((await here()) === "Rice,Socks", "both products are still on the till");
  ok((await inCloud("B")) === "tea", "nothing was sent to account B");
  await page.click('.tab[data-view="sale"]');
  ok(/2 product\(s\) on this till belong to another cloud account/.test(await page.textContent("#syncDetail")), "the sync message says so");
  await page.click("#syncSetup");
  await page.waitForSelector("#cloudHeldKeep", { state: "visible" });
  ok(true, "Choose now opens the choice");
  if (process.env.SHOTS) await page.locator("#cloudPanel").screenshot({ path: process.env.SHOTS + "/account.png" });

  console.log("The choice");
  answer = false;
  await page.click("#cloudHeldDrop");
  await page.waitForTimeout(300);
  ok((await here()) === "Rice,Socks" && (await notice()), "Remove, then Cancel: nothing changes");
  await signIn("A");
  await sync();
  ok(!(await notice()) && (await here()) === "Rice,Socks", "back in account A: the message is gone");
  await signIn("B");
  await sync();
  answer = true;
  await page.click("#cloudHeldKeep");
  await until(async () => (await inCloud("B")) === "Rice,Socks,tea", "products added to B");
  await until(async () => (await here()) === "Rice,Socks,tea", "and B's own product arrives");
  ok(!(await notice()), "Add: both lists together, the message is gone");
  ok((await page.evaluate(async () => (await POSDB.get("products", "Rice")).costPrice)) === 3, "cost prices are kept");
  await signIn("A");
  await sync();
  await page.click("#cloudHeldDrop");
  await until(async () => (await here()) === "Rice,Socks", "only account A's products");
  ok(!(await notice()), "Remove: the till has the products of this account only");

  ok(errors.length === 0, "no page errors: " + errors.join(" | "));
  console.log("\n" + passed + " checks passed");
  await browser.close();
  server.close();
})().catch((e) => {
  console.error("\nFAILED: " + e.message);
  process.exit(1);
});
