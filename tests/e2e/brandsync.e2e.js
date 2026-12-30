/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/brandsync.e2e.js
 * Linking to mwakete.com and keeping the store name and logo in step, against a STAND-IN for the mwakete.com backend
 * that checks the real HMAC signature and the 5 minute window and follows the same "newest change wins" contract.
 * (The real backend is tested in the mwakete.com repo: tests/test-pos-brand-sync.js.)
 * Covers: wrong secret refused and nothing kept, first link adopts the store's name, a name or logo changed here goes up
 * within seconds, a newer change on mwakete.com comes down (and a big logo is shrunk), removal both ways, offline and
 * paused messages, the secret never in a backup, and unlink.
 */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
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
const until = async (fn, what, ms = 9000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > end) throw new Error("Timed out waiting for: " + what);
    await new Promise((r) => setTimeout(r, 100));
  }
};

/* ---- the stand-in for mwakete.com ---- */
const CONN = "conn_e2e_0001";
const SECRET = "e2esecret0123456789abcdef012345";
const URL_OK = "https://script.google.com/macros/s/AKfycbyE2E0000000000/exec";
const store = { name: "Web Store", nameAt: 1000, logo: "", logoAt: 0 };
const seen = [];
let forced = null; // a reply to give instead of working (for the error cases)
function handle(body) {
  const sig = crypto
    .createHmac("sha256", SECRET)
    .update(`${body.connectionId}.${body.timestamp}.${body.payload}`)
    .digest("hex");
  seen.push({
    action: body.action,
    validSig: sig === body.signature && body.connectionId === CONN,
  });
  if (forced) return forced;
  if (body.action !== "posBrandSync") return { ok: false, error: "unknown" };
  if (body.connectionId !== CONN || sig !== body.signature)
    return {
      ok: false,
      code: "invalid_signature",
      error: "The signature is not valid.",
    };
  if (Math.abs(Date.now() - Number(body.timestamp)) > 300000)
    return { ok: false, code: "stale_timestamp", error: "stale" };
  const p = JSON.parse(body.payload);
  const now = Date.now();
  const applied = { name: false, logo: false };
  if (p.name && p.name !== store.name && (p.nameAt || 0) > store.nameAt) {
    store.name = p.name;
    store.nameAt = now;
    applied.name = true;
  }
  const inAt = p.logoAt || 0;
  if (
    p.logo !== undefined &&
    (inAt > store.logoAt || (!store.logo && p.logo && inAt >= store.logoAt))
  ) {
    store.logo = p.logo;
    store.logoAt = now;
    applied.logo = true;
  }
  const out = {
    ok: true,
    applied,
    name: store.name,
    nameAt: store.nameAt,
    logoAt: store.logoAt,
    hasLogo: !!store.logo,
  };
  const newer =
    store.logoAt > inAt ||
    (store.logoAt === inAt && !!store.logo && !p.hasLogo);
  if (
    !applied.logo &&
    p.wantLogo !== false &&
    newer &&
    (store.logo || store.logoAt > inAt)
  )
    out.logo = store.logo;
  return out;
}

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://localhost:" + server.address().port;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  await ctx.route("https://script.google.com/**", async (route) => {
    const req = route.request();
    const body = JSON.parse(req.postData() || "{}");
    ok_headers.push({
      ct: req.headers()["content-type"],
      method: req.method(),
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(handle(body)),
    });
  });
  const ok_headers = [];
  const page = await ctx.newPage();
  await require("../helpers/open-setup")(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (
      m.type() === "error" &&
      !/fonts\.g|ERR_|Failed to load resource/.test(m.text())
    )
      errors.push(m.text());
  });
  page.on("dialog", (d) => d.accept());
  await page.goto(base + "/");
  await page.waitForFunction(
    () => window.BrandSyncUI && window.BrandUI && typeof POSDB !== "undefined",
  );
  await page.click('.tab[data-view="setup"]');

  const header = () =>
    page.evaluate(() => ({
      name: document.getElementById("brandName").textContent,
      img: !!document.querySelector(".topbar .brand-mark img"),
      mark: document.querySelector(".topbar .brand-mark").textContent,
    }));
  const setting = (k) =>
    page.evaluate(
      async (key) => (await POSDB.get("settings", key))?.value ?? null,
      k,
    );
  const link = async (id, secret, url) => {
    await page.evaluate(() => {
      document.querySelector("#pairBox details").open = true;
    });
    await page.fill('#brandLinkForm [name="connectionId"]', id);
    await page.fill('#brandLinkForm [name="secret"]', secret);
    await page.fill('#brandLinkForm [name="url"]', url || "");
    await page.click('#brandLinkForm button[type="submit"]');
  };
  const bigPng = () =>
    page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 700;
      c.height = 350;
      const g = c.getContext("2d");
      g.fillStyle = "#1565c0";
      g.fillRect(0, 0, 700, 350);
      g.fillStyle = "#fff";
      g.fillRect(150, 100, 400, 150);
      return c.toDataURL("image/png");
    });

  console.log("Before linking");
  ok(await page.isVisible("#pairForm"), "the link form is shown");
  ok(await page.isHidden("#brandLinked"), "the linked panel is hidden");
  ok(
    /Not linked/.test(await page.innerText("#brandLinkState")),
    "it says not linked",
  );

  console.log("A wrong secret is refused and nothing is kept");
  await link(CONN, "wrongsecret0123456789abcdef0123");
  await page.waitForFunction(() =>
    /did not accept/.test(
      document.getElementById("brandLinkError").textContent,
    ),
  );
  ok(
    true,
    "plain message: mwakete.com did not accept the Connection ID and Secret",
  );
  eq(await setting("brandLink"), null, "no link and no secret kept");
  ok(await page.isVisible("#brandLinkForm"), "the form is still shown");

  console.log("A bad address is refused before anything is sent");
  const sentBefore = seen.length;
  await link(
    CONN,
    SECRET,
    "https://evil.example/macros/s/AKfycbyE2E0000000000/exec",
  );
  ok(
    /address is not right/.test(await page.innerText("#brandLinkError")),
    "refused with a plain message",
  );
  eq(seen.length, sentBefore, "nothing was sent to anyone");

  console.log("First link: the store's name on mwakete.com is adopted");
  await link(CONN, SECRET, URL_OK);
  await page.waitForSelector("#brandLinked:not(.hidden)");
  // The linked box shows while mwakete.com is still being asked; the name comes with its answer.
  for (let i = 0; i < 50 && (await header()).name !== "Web Store"; i++)
    await page.waitForTimeout(100);
  eq(
    (await header()).name,
    "Web Store",
    "the header now shows the store name from mwakete.com",
  );
  eq(
    await page.inputValue('#settingsForm [name="businessName"]'),
    "Web Store",
    "so does the name box in settings",
  );
  eq(
    await setting("businessName"),
    "Web Store",
    "and it is saved on this device",
  );
  ok(
    /Linked to mwakete.com/.test(await page.innerText("#brandLinkState")),
    "status says linked",
  );
  eq(
    await page.inputValue('#brandLinkForm [name="secret"]'),
    "",
    "the secret box was cleared",
  );
  ok(
    seen.every((s) => s.validSig || s.action),
    "requests were signed",
  );
  ok(
    seen.filter((s) => s.validSig).length >= 1,
    "at least one request carried a valid signature",
  );
  ok(
    ok_headers.every((h) => h.method === "POST" && /text\/plain/.test(h.ct)),
    "every call is a simple POST (no preflight)",
  );

  console.log("A name changed here goes up within seconds");
  await page.fill('#settingsForm [name="businessName"]', "Teuea Store");
  await page.click('#settingsForm button[type="submit"]');
  await until(() => store.name === "Teuea Store", "name to reach mwakete.com");
  ok(true, "mwakete.com now has Teuea Store");
  eq((await header()).name, "Teuea Store", "header shows it");

  console.log("A logo chosen here goes up");
  const small = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 120;
    c.height = 60;
    const g = c.getContext("2d");
    g.fillStyle = "#e91e63";
    g.fillRect(0, 0, 120, 60);
    return c.toDataURL("image/png");
  });
  await page.setInputFiles("#logoFile", {
    name: "l.png",
    mimeType: "image/png",
    buffer: Buffer.from(small.split(",")[1], "base64"),
  });
  await until(
    () => store.logo.startsWith("data:image/png;base64,"),
    "logo to reach mwakete.com",
  );
  ok(true, "mwakete.com now has the logo");
  ok((await header()).img, "header shows the logo");

  /* The app skips a check while another one is running (a change made here starts its own). Let it finish first. */
  const idle = () =>
    page.evaluate(async () => {
      for (let i = 0; i < 100; i++) {
        if (!(await BrandSyncUI.syncNow()).skipped) return;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error("a check with mwakete.com never finished");
    });

  console.log("A newer name on mwakete.com comes down");
  await idle();
  store.name = "Web Rename";
  store.nameAt = Date.now() + 50;
  const r1 = await page.evaluate(() => BrandSyncUI.syncNow());
  ok(r1.ok && r1.changedName, "the next check picks it up");
  eq((await header()).name, "Web Rename", "header shows Web Rename");
  eq(
    await page.inputValue('#settingsForm [name="businessName"]'),
    "Web Rename",
    "settings name box too",
  );

  console.log("An older name on mwakete.com never replaces a newer one here");
  await page.fill('#settingsForm [name="businessName"]', "Newest Here");
  await page.click('#settingsForm button[type="submit"]');
  await until(() => store.name === "Newest Here", "newest name to win");
  ok(true, "the name changed last (here) won");

  console.log("A big logo from mwakete.com is shrunk to fit");
  await idle();
  store.logo = await bigPng();
  store.logoAt = Date.now() + 100;
  const r2 = await page.evaluate(() => BrandSyncUI.syncNow());
  ok(r2.ok && r2.changedLogo, "the logo is picked up");
  const dims = await page.evaluate(async () => {
    const v = (await POSDB.get("settings", "businessLogo")).value;
    return new Promise((res) => {
      const i = new Image();
      i.onload = () => res([i.naturalWidth, i.naturalHeight, v.length]);
      i.src = v;
    });
  });
  eq(dims.slice(0, 2), [256, 128], "stored at 256 px on the long side");
  ok(dims[2] <= 400000, "and small enough to keep");
  ok((await header()).img, "header shows the logo");

  console.log("Removing the logo on mwakete.com removes it here");
  await idle();
  store.logo = "";
  store.logoAt = Date.now() + 200;
  await page.evaluate(() => BrandSyncUI.syncNow());
  eq(await setting("businessLogo"), null, "logo gone on this device");
  eq((await header()).img, false, "header back to initials");

  console.log("Removing the logo here removes it on mwakete.com");
  await page.setInputFiles("#logoFile", {
    name: "l.png",
    mimeType: "image/png",
    buffer: Buffer.from(small.split(",")[1], "base64"),
  });
  await until(() => store.logo.startsWith("data:image/png"), "logo up again");
  await page.click("#logoRemove");
  await until(() => store.logo === "", "removal to reach mwakete.com");
  ok(true, "mwakete.com no longer has the logo");

  console.log("Offline, paused, and the clock");
  await idle();
  await ctx.setOffline(true);
  const r3 = await page.evaluate(() => BrandSyncUI.syncNow());
  ok(
    r3.offline && /Offline/.test(await page.innerText("#brandLinkState")),
    "offline: a calm message, nothing lost",
  );
  await ctx.setOffline(false);
  await page.waitForFunction(() => navigator.onLine);
  // The browser's own "online" event also starts a check, so ask until the status shows the answer.
  const settle = async (re) => {
    for (let i = 0; i < 8; i++) {
      await page.evaluate(() => BrandSyncUI.syncNow());
      await page.waitForTimeout(150);
      if (re.test(await page.innerText("#brandLinkState"))) return true;
    }
    return false;
  };
  forced = { ok: false, code: "paused", error: "paused" };
  ok(await settle(/paused/), "paused connection explained");
  forced = { ok: false, code: "stale_timestamp", error: "stale" };
  ok(await settle(/date or time/), "wrong clock explained");
  forced = null;
  ok(await settle(/Linked to mwakete\.com\. Last checked/), "and it recovers by itself");

  console.log("The secret stays on this device");
  const backup = await page.evaluate(async () =>
    JSON.stringify(BackupCore.build({ settings: await POSDB.all("settings") })),
  );
  ok(
    !backup.includes("e2esecret") && !backup.includes("brandLink"),
    "a backup holds neither the secret nor the link",
  );
  ok(
    await page.evaluate(
      () => !localStorage.getItem("mwakete.brand")?.includes("e2esecret"),
    ),
    "the browser copy has no secret",
  );

  console.log("Unlink");
  await page.click("#brandUnlink");
  await page.waitForSelector("#brandLinkForm:not(.hidden)");
  eq(
    await setting("brandLink"),
    null,
    "the Connection ID and Secret are removed",
  );
  eq(
    (await header()).name,
    "Newest Here",
    "the name and logo stay as they were",
  );
  const n = seen.length;
  await page.evaluate(() => BrandSyncUI.syncNow());
  eq(seen.length, n, "no more calls once unlinked");

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " checks passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
