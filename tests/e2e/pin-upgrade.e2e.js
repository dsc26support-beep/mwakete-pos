/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/pin-upgrade.e2e.js
 * Screen-lock PIN: new PINs are PBKDF2; an old-format PIN still unlocks and is upgraded safely. [POS-157]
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
  await require("../helpers/open-setup")(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(base + "/");
  await page.waitForSelector("#year");
  const record = () =>
    page.evaluate(
      async () => (await POSDB.get("settings", "pinRecord"))?.value || null,
    );
  const lock = async () => {
    await page.click('[data-view="setup"]');
    await page.click("#lockNow");
    await page.waitForSelector("#lockScreen:not(.hidden)");
  };
  const tryPin = async (pin) => {
    await page.fill("#lockPin", pin);
    await page.click('#lockForm button[type="submit"]');
  };

  console.log("A new PIN is PBKDF2");
  await page.click('[data-view="setup"]');
  await page.fill('#pinForm [name="pin"]', "739204");
  await page.click('#pinForm button[type="submit"]');
  await until(async () => (await record())?.algo === "pbkdf2-sha256", "pbkdf2");
  const fresh = await record();
  ok(
    fresh.iter >= 100000,
    "the iteration count is stored (" + fresh.iter + ")",
  );
  ok(!JSON.stringify(fresh).includes("739204"), "the PIN itself is not stored");
  await lock();
  await tryPin("739204");
  await page.waitForSelector("#lockScreen", { state: "hidden" });
  ok(true, "the new PIN unlocks");

  console.log("No account, no bypass");
  await lock();
  await page.click("#lockForgot summary");
  await page.fill('#lockResetForm [name="password"]', "anything-at-all");
  await page.click('#lockResetForm button[type="submit"]');
  await until(
    async () => /not signed in/i.test(await page.innerText("#lockResetMsg")),
    "no-account message",
  );
  ok(await page.isVisible("#lockScreen"), "still locked without an account");
  ok(!!(await record()), "and the PIN is untouched");
  await tryPin("739204");
  await page.waitForSelector("#lockScreen", { state: "hidden" });

  console.log("An old-format PIN still unlocks, then is upgraded");
  await page.evaluate(async () => {
    const S = SecurityCore;
    const salt = "ab12cd34ef56ab12cd34ef56ab12cd34";
    let h = await S.sha256(salt + ":" + "739204");
    for (let i = 0; i < 10000; i++) h = await S.sha256(h + salt);
    await POSDB.put("settings", {
      key: "pinRecord",
      value: { salt, hash: h, rounds: 10000 },
    });
  });
  // The page reads the PIN record when it starts, so reload to behave like a real restart.
  await page.reload();
  await page.waitForSelector("#year");
  await until(async () => !(await record())?.algo, "legacy record in place");
  await page.waitForSelector("#lockScreen:not(.hidden)");
  await tryPin("000000");
  await until(
    async () => /not right/.test(await page.innerText("#lockError")),
    "wrong PIN message",
  );
  ok(!(await record()).algo, "a wrong PIN does not upgrade anything");
  await tryPin("739204");
  await page.waitForSelector("#lockScreen", { state: "hidden" });
  ok(true, "the old-format PIN unlocks");
  await until(
    async () => (await record())?.algo === "pbkdf2-sha256",
    "upgrade",
  );
  ok(true, "the record was upgraded to PBKDF2");
  await lock();
  await tryPin("000000");
  await until(
    async () => /not right/.test(await page.innerText("#lockError")),
    "wrong PIN after upgrade",
  );
  await tryPin("739204");
  await page.waitForSelector("#lockScreen", { state: "hidden" });
  ok(true, "the upgraded record unlocks, and a wrong PIN is still refused");

  console.log("If saving the upgrade fails, the old PIN keeps working");
  await page.evaluate(async () => {
    const S = SecurityCore;
    const salt = "cd34ef56ab12cd34ef56ab12cd34ef56";
    let h = await S.sha256(salt + ":" + "739204");
    for (let i = 0; i < 10000; i++) h = await S.sha256(h + salt);
    await POSDB.put("settings", {
      key: "pinRecord",
      value: { salt, hash: h, rounds: 10000 },
    });
  });
  await page.reload();
  await page.waitForSelector("#year");
  await until(async () => !(await record())?.algo, "legacy record again");
  await page.waitForSelector("#lockScreen:not(.hidden)");
  await page.evaluate(() => {
    const real = POSDB.update.bind(POSDB);
    window.__failPin = true;
    POSDB.update = (store, key, fn) =>
      window.__failPin && key === "pinRecord"
        ? Promise.reject(new Error("disk full"))
        : real(store, key, fn);
  });
  await tryPin("739204");
  await page.waitForSelector("#lockScreen", { state: "hidden" });
  ok(true, "unlock still works when the upgrade cannot be saved");
  ok(!(await record()).algo, "the old record is still in place");
  await page.evaluate(() => (window.__failPin = false));
  await page.reload();
  await page.waitForSelector("#year");
  await page.waitForSelector("#lockScreen:not(.hidden)");
  await tryPin("739204");
  await page.waitForSelector("#lockScreen", { state: "hidden" });
  await until(
    async () => (await record())?.algo === "pbkdf2-sha256",
    "later upgrade",
  );
  ok(true, "a later unlock upgrades it once saving works");

  console.log("A PIN changed during the upgrade is not overwritten");
  await page.evaluate(async () => {
    const S = SecurityCore;
    const salt = "ef56ab12cd34ef56ab12cd34ef56ab12";
    let h = await S.sha256(salt + ":" + "739204");
    for (let i = 0; i < 10000; i++) h = await S.sha256(h + salt);
    await POSDB.put("settings", {
      key: "pinRecord",
      value: { salt, hash: h, rounds: 10000 },
    });
  });
  await page.reload();
  await page.waitForSelector("#lockScreen:not(.hidden)");
  await page.evaluate(() => {
    const real = SecurityCore.upgradePin;
    SecurityCore.upgradePin = async (...a) => {
      const r = await real(...a);
      await POSDB.remove("settings", "pinRecord"); // removed by the shop meanwhile
      window.__upgraded = true;
      return r;
    };
  });
  await tryPin("739204");
  await until(() => page.evaluate(() => !!window.__upgraded), "upgrade ran");
  await page.waitForTimeout(500);
  ok((await record()) === null, "the removed PIN does not come back");

  console.log("Forgotten PIN, with an account signed in");
  await page.reload();
  await page.waitForSelector("#year");
  await page.click('[data-view="setup"]');
  await page.fill('#pinForm [name="pin"]', "739204");
  await page.click('#pinForm button[type="submit"]');
  await until(async () => !!(await record()), "PIN set again");
  await page.evaluate(() => {
    FirebaseBackend.isSignedIn = () => true;
    FirebaseBackend.reauthenticate = async (p) => {
      if (p !== "right-password")
        throw new Error("Email or password is incorrect.");
    };
  });
  await lock();
  await page.click("#lockForgot summary");
  await page.fill('#lockResetForm [name="password"]', "wrong");
  await page.click('#lockResetForm button[type="submit"]');
  await until(
    async () => /incorrect/.test(await page.innerText("#lockResetMsg")),
    "wrong password message",
  );
  ok(
    (await page.isVisible("#lockScreen")) && !!(await record()),
    "a wrong account password changes nothing",
  );
  await page.fill('#lockResetForm [name="password"]', "right-password");
  await page.click('#lockResetForm button[type="submit"]');
  await page.waitForSelector("#lockScreen", { state: "hidden" });
  ok(
    (await record()) === null,
    "the right one removes the PIN and opens the till",
  );
  ok(
    await page.evaluate(async () =>
      (await POSDB.get("settings", "auditLog")).value.some((e) =>
        /account password/.test(e.detail || ""),
      ),
    ),
    "and it is in the activity log",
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
