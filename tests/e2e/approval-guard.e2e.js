/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/approval-guard.e2e.js
 * Approval PIN and limits: once set, they can only be changed or removed with the current approval PIN. [POS-075, POS-128]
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
  await openView(page, "setup");
  const setting = (k) =>
    page.evaluate(async (key) => (await POSDB.get("settings", key))?.value, k);
  const save = async ({
    current = "",
    pin = "",
    disc = "10",
    refund = "0",
  }) => {
    if (await page.isVisible("#approvalCurrentRow"))
      await page.fill('#approvalForm [name="currentPin"]', current);
    await page.fill('#approvalForm [name="pin"]', pin);
    await page.fill('#approvalForm [name="discountPct"]', disc);
    await page.fill('#approvalForm [name="refundAmount"]', refund);
    await page.click('#approvalForm button[type="submit"]');
    // Let the handler finish (it hashes the PIN) before anything is checked, so a refusal is real and not just early.
    await page.waitForTimeout(900);
  };
  const toastHas = (re) => async () => re.test(await page.innerText("#toast"));

  console.log("Setting it up the first time needs no PIN");
  ok(await page.isHidden("#approvalCurrentRow"), "no 'current PIN' box yet");
  await save({ pin: "739204", disc: "10" });
  await until(
    async () => !!(await setting("approvalPin")),
    "approval PIN saved",
  );
  eq((await setting("approvalLimits")).discountPct, 10, "the limit is saved");
  ok(
    await page.isVisible("#approvalCurrentRow"),
    "now the 'current PIN' box shows",
  );

  console.log("Changing the limit needs the current PIN");
  await save({ disc: "90" });
  await until(toastHas(/current approval PIN/i), "refusal message");
  eq(
    (await setting("approvalLimits")).discountPct,
    10,
    "no PIN: limit unchanged",
  );
  await save({ current: "000000", disc: "90" });
  await until(
    async () =>
      (await page.evaluate(() => POSDB.all("settings"))).some(
        (s) => s.key === "approvalFail" && s.value.fails === 2,
      ),
    "second wrong entry counted",
  );
  eq(
    (await setting("approvalLimits")).discountPct,
    10,
    "wrong PIN: limit unchanged",
  );
  await save({ current: "739204", disc: "90" });
  await until(
    async () => (await setting("approvalLimits")).discountPct === 90,
    "limit changed",
  );
  ok(true, "the right PIN changes the limit");

  console.log("Changing the PIN itself needs the current PIN");
  const before = await setting("approvalPin");
  await save({ pin: "482915", disc: "90" });
  await until(toastHas(/current approval PIN/i), "refusal for new PIN");
  eq((await setting("approvalPin")).hash, before.hash, "no PIN: PIN unchanged");
  await save({ current: "739204", pin: "482915", disc: "90" });
  await until(
    async () => (await setting("approvalPin")).hash !== before.hash,
    "PIN changed",
  );
  ok(true, "the right PIN lets the approval PIN be replaced");

  console.log("Removing it needs the current PIN");
  await page.click("#approvalClear");
  await until(toastHas(/current approval PIN/i), "refusal for remove");
  ok(
    !!(await setting("approvalPin")),
    "no PIN: the approval PIN is still there",
  );
  await page.fill('#approvalForm [name="currentPin"]', "482915");
  await page.click("#approvalClear");
  await until(async () => !(await setting("approvalPin")), "removed");
  ok(true, "the right PIN removes it");
  ok(await page.isHidden("#approvalCurrentRow"), "the box hides again");

  console.log("Guessing is limited");
  await save({ pin: "739204", disc: "10" });
  await until(async () => !!(await setting("approvalPin")), "set again");
  for (let i = 0; i < 5; i++) {
    await save({ current: "55555" + i, disc: "50" });
    await until(
      async () =>
        !(await page.isEnabled('#approvalForm button[type="submit"]')) || true,
      "tick",
      200,
    );
  }
  await until(
    async () => (await setting("approvalFail")).lockedUntil > Date.now(),
    "lock-out after five wrong PINs",
  );
  ok(true, "five wrong PINs start a wait");
  await save({ current: "739204", disc: "50" });
  await until(toastHas(/Wait \d+ seconds/), "wait message");
  eq(
    (await setting("approvalLimits")).discountPct,
    10,
    "even the right PIN waits",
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
