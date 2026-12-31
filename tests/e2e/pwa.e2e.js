/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/pwa.e2e.js
 * Installability: manifest + icons served, install prompt button, update banner (never auto-reloads), sync backlog count,
 * and that a second visit works offline from the service worker cache.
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

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://localhost:" + server.address().port;
  const browser = await chromium.launch();
  const ctx = await browser.newContext(); // service worker allowed here
  // Real Chromium fires beforeinstallprompt by itself for this app; the checks below send their own
  // events so the result does not depend on when the browser decides to. Only genuine ones are dropped.
  await ctx.addInitScript(() =>
    window.addEventListener(
      "beforeinstallprompt",
      (e) => e.isTrusted && e.stopImmediatePropagation(),
      true,
    ),
  );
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
  await page.goto(base + "/");
  await page.waitForSelector("#year");

  console.log("Manifest and icons");
  const man = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]').href;
    const m = await (await fetch(link)).json();
    const sizes = [];
    for (const i of m.icons) {
      const r = await fetch(new URL(i.src, link));
      sizes.push([
        i.src.split("/").pop(),
        r.status,
        r.headers.get("content-type"),
      ]);
    }
    return { m, sizes };
  });
  ok(
    man.sizes.every((s) => s[1] === 200),
    "every icon in the manifest is served",
  );
  ok(
    man.sizes.some((s) => s[0] === "icon-512.png" && s[2] === "image/png"),
    "a 512 PNG icon exists",
  );
  ok(
    man.m.icons.some((i) => i.purpose === "maskable"),
    "there is a maskable icon",
  );

  console.log("Install pop-up and button");
  await page.click('[data-view="setup"]');
  ok(
    (await page.innerText("#installText")).length > 10,
    "install advice is shown",
  );
  ok(await page.isVisible("#installBtn"), "the button is always there on a computer");
  ok(
    await page.isHidden("#installPopup"),
    "no pop-up on a desktop browser that has not offered install",
  );
  await page.click("#installBtn");
  ok(await page.isVisible("#installPopup"), "the browser offers nothing: pressing it opens the steps");
  ok(/In Chrome/.test(await page.innerText("#installPopupSteps li")), "the steps for this browser");
  ok(await page.isHidden("#installPopupGo"), "without an Install button that could do nothing");
  ok(await page.evaluate(() => document.querySelector("#installPopup .modal-card").scrollWidth <= document.querySelector("#installPopup .modal-card").clientWidth), "and they fit");
  await page.click("#installPopupLater");
  ok(await page.isHidden("#installPopup"), "Got it closes them");
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  await page.click("#installCopy");
  await page.waitForTimeout(150);
  eq(await page.evaluate(() => navigator.clipboard.readText()), "https://mwakete-pos.web.app", "Copy install link copies the address of the POS");
  await page.reload();
  await page.waitForSelector("#year");
  await page.waitForTimeout(600);
  await page.click('[data-view="setup"]');
  const offer = () =>
    page.evaluate(() => {
      window.__prompted = false;
      const e = new Event("beforeinstallprompt", { cancelable: true });
      e.prompt = () => (window.__prompted = true);
      e.userChoice = Promise.resolve({ outcome: "accepted" });
      window.dispatchEvent(e);
    });
  await offer();
  ok(
    await page.isVisible("#installPopup"),
    "the pop-up appears when the browser offers install",
  );
  ok(
    (await page.innerText("#installPopupTitle")).includes("Install"),
    "it asks whether to install",
  );
  ok(await page.isVisible("#installPopupGo"), "it has an Install button");
  await page.click("#installPopupGo");
  await page.waitForTimeout(150);
  ok(
    await page.evaluate(() => window.__prompted === true),
    "Install in the pop-up shows the browser's install prompt",
  );
  ok(await page.isHidden("#installPopup"), "the pop-up closes");
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  ok(await page.isHidden("#installBtn"), "installed: no button any more");
  ok(/is installed/.test(await page.innerText("#installText")), "it says so");
  ok(await page.isVisible("#installCopy"), "the link stays, for another till");
  await page.reload();
  await page.waitForSelector("#year");
  await page.waitForTimeout(600);
  await page.click('[data-view="setup"]');
  ok(await page.isHidden("#installBtn"), "also on the next visit");
  await offer();
  await page.click("#installPopupLater");
  await offer();
  ok(
    await page.isHidden("#installPopup"),
    "once closed it does not pop up again during the same visit",
  );
  ok(
    await page.isVisible("#installBtn"),
    "removed since, so the browser offers it again: the button is back",
  );
  await page.click("#installBtn");
  await page.waitForTimeout(150);
  ok(
    await page.evaluate(() => window.__prompted === true),
    "pressing it shows the browser's install prompt",
  );
  await page.click("#installBtn");
  ok(await page.isVisible("#installPopupSteps"), "pressed again without a new offer: the steps");
  await offer();
  ok((await page.isVisible("#installPopupGo")) && (await page.isHidden("#installPopupSteps")), "an offer that comes while they are open turns them into Install");
  await page.click("#installPopupLater");

  // "Not now" closes it, and a fresh visit asks again.
  await page.reload();
  await page.waitForSelector("#year");
  await page.waitForTimeout(600); // let the app attach its install listener
  await offer();
  ok(
    await page.isVisible("#installPopup"),
    "a new visit shows the pop-up again",
  );
  await page.click("#installPopupLater");
  ok(await page.isHidden("#installPopup"), "Not now closes the pop-up");
  ok(
    await page.evaluate(() => window.__prompted === false),
    "Not now does not start an install",
  );

  console.log("App Install tab on an iPhone");
  {
    const ios = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
      viewport: { width: 390, height: 800 },
    });
    const ip = await ios.newPage();
    await ip.goto(base + "/");
    await ip.waitForSelector("#installTab:not(.hidden)", { timeout: 6000 });
    ok(await ip.isHidden("#installPopup"), "the tab shows, not the pop-up");
    await ip.click("#installTabGo");
    ok(
      /Share/.test(await ip.innerText("#installHint")),
      "a tap shows the Share, Add to Home Screen steps",
    );
    await ip.click("#pageHeading");
    ok(await ip.isHidden("#installHint"), "a tap elsewhere closes them");
    await ip.click("#installTabHide");
    ok(await ip.isHidden("#installTab"), "the x hides the tab");
    await ip.click('.bn-item[data-nav="products"]');
    ok(await ip.isHidden("#installTab"), "and it stays hidden for this visit");
    await ip.reload();
    await ip.waitForSelector("#installTab:not(.hidden)", { timeout: 6000 });
    ok(true, "the next visit shows it again");
    await ios.close();
  }

  console.log("App Install tab on an Android phone and a tablet");
  {
    const and = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36",
      viewport: { width: 390, height: 800 },
    });
    await and.addInitScript(() =>
      window.addEventListener(
        "beforeinstallprompt",
        (e) => e.isTrusted && e.stopImmediatePropagation(),
        true,
      ),
    );
    const ap = await and.newPage();
    const offerTo = (outcome) =>
      ap.evaluate((o) => {
        window.__prompted = 0;
        const e = new Event("beforeinstallprompt", { cancelable: true });
        e.prompt = () => window.__prompted++;
        e.userChoice = Promise.resolve({ outcome: o });
        window.dispatchEvent(e);
      }, outcome);
    await ap.goto(base + "/");
    await ap.waitForSelector("#year");
    await ap.waitForTimeout(600);
    await offerTo("dismissed");
    ok(
      await ap.isVisible("#installTab"),
      "it shows as soon as install is offered",
    );
    ok(await ap.isHidden("#installPopup"), "with no pop-up");
    const over = (sel) =>
      ap.evaluate((s) => {
        const r = document
          .querySelector("#installTabGo")
          .getBoundingClientRect();
        const el = document.elementFromPoint(r.x + r.width / 2, r.y + 10);
        return !!el && !!el.closest(s);
      }, sel);
    ok(await over("#installTab"), "on top of the page");
    await ap.evaluate(() => document.body.classList.add("cart-open"));
    await ap.waitForTimeout(350);
    ok(!(await over("#installTab")), "but under the open cart");
    await ap.evaluate(() => {
      document.body.classList.remove("cart-open");
      document.getElementById("heldPanel").classList.remove("hidden");
    });
    ok(!(await over("#installTab")), "and under a dialog");
    await ap.evaluate(() =>
      document.getElementById("heldPanel").classList.add("hidden"),
    );
    await ap.waitForTimeout(350);
    await ap.click("#installTabGo");
    eq(
      await ap.evaluate(() => window.__prompted),
      1,
      "a tap opens the browser's install prompt",
    );
    ok(await ap.isVisible("#installTab"), "cancelled: the tab stays");
    await ap.setViewportSize({ width: 820, height: 1180 });
    ok(await ap.isVisible("#installTab"), "a tablet shows it too");
    await ap.setViewportSize({ width: 1280, height: 800 });
    ok(await ap.isHidden("#installTab"), "a computer does not");
    await ap.setViewportSize({ width: 390, height: 800 });
    await offerTo("accepted");
    await ap.click("#installTabGo");
    await ap.waitForSelector("#installTab", { state: "hidden" });
    await ap.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
    await ap.reload();
    await ap.waitForSelector("#year");
    await ap.waitForTimeout(3200);
    ok(await ap.isHidden("#installTab"), "installed: it does not come back");
    await and.close();
  }

  console.log("Update banner");
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Reload until the page starts under a service worker (the banner only exists for an UPDATE of an installed app).
  for (let i = 0; i < 4; i++) {
    await page.reload();
    await page.waitForSelector("#year");
    if (await page.evaluate(() => !!navigator.serviceWorker.controller)) break;
    await page.waitForTimeout(1000);
  }
  ok(
    await page.evaluate(() => !!navigator.serviceWorker.controller),
    "the app is running under the service worker",
  );
  ok(await page.isHidden("#updateBar"), "no banner on a normal start");
  const urlBefore = page.url();
  await page.evaluate(() =>
    navigator.serviceWorker.dispatchEvent(new Event("controllerchange")),
  );
  ok(await page.isVisible("#updateBar"), "a new version shows the banner");
  await page.waitForTimeout(500);
  eq(page.url(), urlBefore, "the page did not reload by itself");
  await page.click("#updateLater");
  ok(await page.isHidden("#updateBar"), "Later hides the banner");

  console.log("Sync backlog count");
  await page.evaluate(async () => {
    await POSDB.put("sales", {
      id: "w1",
      createdAt: Date.now(),
      paymentMethod: "cash",
      total: 1,
      items: [{ productId: "x", name: "X", unitPrice: 1, quantity: 1 }],
      syncStatus: "pending",
    });
    await POSDB.put("sales", {
      id: "w2",
      createdAt: Date.now(),
      paymentMethod: "cash",
      total: 1,
      items: [{ productId: "x", name: "X", unitPrice: 1, quantity: 1 }],
      syncStatus: "rejected",
    });
    await PwaUI.now();
  });
  ok(
    /1 waiting to sync, 1 refused by the cloud/.test(
      await page.innerText("#pendingCount"),
    ),
    "the sync card shows what is waiting",
  );

  console.log("Works offline on the next visit");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(2500);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector("#year");
  await page.waitForFunction(
    () => typeof PwaUI !== "undefined" && document.getElementById("syncStatus"),
    null,
    { timeout: 10000 },
  );
  ok(await page.isVisible("#syncStatus"), "the app opens offline");
  await page
    .waitForFunction(
      () =>
        /Offline/i.test(document.getElementById("connectionText").textContent),
      null,
      { timeout: 10000 },
    )
    .catch(() => {});
  ok(
    /Offline/i.test(await page.innerText("#connectionText")),
    "the connection badge says offline",
  );
  await ctx.setOffline(false);

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
