/* Browser test (not part of `npm test`): needs Playwright + Chromium.
 *   NODE_PATH=$(npm root -g) node tests/e2e/setup.e2e.js
 * Business setup: the drop-downs, their order and status, the reason when Connect to Mwakete fails,
 * mwakete.com's address in the Google box, and email verification.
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
  const dialogs = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (
      m.type() === "error" &&
      !/fonts\.g|ERR_|Failed to load resource/.test(m.text())
    )
      errors.push(m.text());
  });
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    d.accept();
  });
  const MW =
    "https://script.google.com/macros/s/AKfycby70Y4gCJtA5g2-4hKjdKoAxSJG22T0Tm_9bgup4fmPyid8YVdoYr23BbkB6Nh-kaSn/exec";
  // mwakete.com, as far as this test needs it.
  let answer = { ok: false, error: "This account could not be found." };
  const calls = [];
  await page.route("https://script.google.com/**", (r) => {
    const body = JSON.parse(r.request().postData() || "{}");
    calls.push(body);
    return r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        typeof answer === "function" ? answer(body) : answer,
      ),
    });
  });
  const load = async () => {
    await page.goto(base + "/");
    await page.waitForSelector("#year");
    await page.waitForFunction(
      () => document.querySelector("#tierPanel .setup-status").textContent,
    );
  };
  await load();
  const goSetup = () => page.click('.tab[data-view="setup"]');
  const isOpen = (id) =>
    page.evaluate((x) => document.getElementById(x).open, id);
  const status = (id) => page.innerText("#" + id + " > summary .setup-status");
  const wait = (id, text) =>
    page.waitForFunction(
      ([i, t]) =>
        document.querySelector("#" + i + " > summary .setup-status")
          .textContent === t,
      [id, text],
    );
  const setting = (k) =>
    page.evaluate(async (x) => (await POSDB.get("settings", x))?.value, k);
  const toggle = (id) => page.click("#" + id + " > summary");

  console.log("Order, and what is open");
  await goSetup();
  eq(
    await page
      .locator("#view-setup details.setup-sec:visible > summary h2")
      .allInnerTexts(),
    [
      "Your store",
      "Business type",
      "Diagnostics for support",
      "Cloud account",
      "Mwakete store",
      "Receipt printer",
      "This device and screen lock",
      "Activity log",
      "Backup",
      "Sync history",
      "Install the app",
      "Advanced: Google connection",
      "Erase this till",
    ],
    "your store first, then business type; Tax only shows in Wholesale",
  );
  eq(
    await page.evaluate(() =>
      [...document.querySelectorAll("details.setup-sec[open]")].map(
        (d) => d.id,
      ),
    ),
    ["storePanel"],
    "only your store is open",
  );
  ok(await page.isVisible("#logoFile + *, .logo-pick"), "with the logo");
  for (const n of ["businessName", "stockGuard", "cashRounding"])
    ok(await page.isVisible(`#storePanel [name="${n}"]`), "and " + n);
  ok(
    /Currency\s+AUD, Australian Dollars/.test(
      await page.innerText("#storePanel"),
    ),
    "the currency is shown as AUD",
  );
  eq(
    await page.locator("#storePanel [name=apiUrl]").count(),
    0,
    "the Google address is not there",
  );
  eq(
    [
      await status("storePanel"),
      await status("tierPanel"),
      await status("cloudPanel"),
      await status("backupPanel"),
    ],
    ["Add your business name", "Counter", "Not signed in", "No backup yet"],
    "closed sections say how things stand",
  );
  await toggle("tierPanel");
  await toggle("cloudPanel");
  eq(
    [
      await isOpen("storePanel"),
      await isOpen("tierPanel"),
      await isOpen("cloudPanel"),
    ],
    [true, true, true],
    "several can be open",
  );
  await toggle("cloudPanel");
  ok(await page.isHidden("#cloudForm"), "and closed again");

  console.log("Saving the store, and the status follows");
  await page.fill('#settingsForm [name="businessName"]', "Teuea Store");
  await page.click('#storePanel button[type="submit"]');
  await wait("storePanel", "Teuea Store");
  ok(true, "the heading shows the saved name");
  await page.click('[data-tier="wholesale"]');
  await wait("tierPanel", "Wholesale");
  ok(await page.isVisible("#taxPanel"), "Tax appears with Wholesale");

  eq(
    await page.innerText("#taxPanel > summary h2"),
    "TAX",
    "and it is called TAX",
  );
  await toggle("taxPanel");
  const tax = await page.innerText("#taxPanel");
  ok(
    /If your prices are already VAT inclusive, leave it at 0%\./.test(tax) &&
      /Your Tax registration number from the Ministry of Finance/.test(tax),
    "with the owner's words",
  );
  eq(
    [
      await status("taxPanel"),
      await page.inputValue('#taxForm [name="taxRate"]'),
    ],
    ["0%", "0"],
    "a new shop starts at 0%",
  );
  await page.fill('#taxForm [name="taxRate"]', "12.5");
  await page.click('#taxForm button[type="submit"]');
  await wait("taxPanel", "12.5%");
  await page.fill('#taxForm [name="taxRate"]', "0");
  await page.fill('#taxForm [name="taxNumber"]', "");
  await page.click('#taxForm button[type="submit"]');
  await wait("taxPanel", "0%");
  ok(true, "0% saves, and the number may stay empty");
  await toggle("taxPanel");

  console.log("Activity log is its own section");
  await page.waitForFunction(() =>
    /^\d+ entr(y|ies)$/.test(
      document.querySelector("#auditPanel > summary .setup-status").textContent,
    ),
  );
  ok(await page.isHidden("#auditList"), "closed, with the number of entries");
  await toggle("auditPanel");
  ok(
    (await page.isVisible("#auditList")) &&
      (await page.isVisible("#auditExport")),
    "opened: the list and Export",
  );
  eq(
    await page.locator("#securityPanel #auditList").count(),
    0,
    "it is no longer inside the screen lock section",
  );
  await toggle("auditPanel");

  console.log("Links from elsewhere open the right section");
  await page.click('.tab[data-view="sale"]');
  await page.evaluate(async () => {
    await POSDB.put("sales", {
      id: "s1",
      createdAt: 1,
      total: 1,
      items: [],
      paymentMethod: "cash",
      syncStatus: "pending",
    });
    await POSSynchroniser.run().catch(() => {});
  });
  await page.click("#syncSetup");
  ok(
    (await isOpen("cloudPanel")) && (await page.isVisible("#cloudForm")),
    "Set Up Now opens Cloud account",
  );

  console.log("Diagnostics for support, and an email button that always works");
  await goSetup();
  await wait("supportPanel", "No problems");
  await page.evaluate(() => Diagnostics.log({ message: "Printer jam" }));
  await wait("supportPanel", "1 recent problem");
  await toggle("supportPanel");
  await page.waitForFunction(() =>
    /Printer jam/.test(document.getElementById("diagText").textContent),
  );
  eq(
    [
      await page.getAttribute("#diagMessenger", "href"),
      await page.innerText("#diagPhone"),
    ],
    ["https://m.me/moote.nakau", "Phone +686 73008629"],
    "Messenger and phone are there",
  );
  const size = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 740 });
  eq(
    await page.evaluate(() => {
      const box = document
        .getElementById("supportPanel")
        .getBoundingClientRect();
      return [
        ...document.querySelectorAll("#supportPanel .button, #diagText"),
      ].filter((el) => el.getBoundingClientRect().right > box.right).length;
    }),
    0,
    "nothing runs off a small phone screen",
  );
  await page.setViewportSize(size);
  await page.click("#diagMail");
  ok(await page.isVisible("#mailPanel"), "Email support opens the choices");
  eq(
    await page.innerText("#mailAddress"),
    "admin@mwakete.com",
    "the address is on the screen",
  );
  const gmail = new URL(await page.getAttribute("#mailGmail", "href"));
  ok(
    gmail.host === "mail.google.com" &&
      gmail.searchParams.get("to") === "admin@mwakete.com" &&
      /Printer jam/.test(gmail.searchParams.get("body")),
    "Gmail opens with the address and the diagnostics",
  );
  ok(
    /^mailto:admin@mwakete\.com\?subject=.*Printer%20jam/.test(
      await page.getAttribute("#mailApp", "href"),
    ),
    "so does the email app",
  );
  await page.click("#mailCopyAddress");
  await page.waitForFunction(
    () => document.getElementById("mailState").textContent !== "",
  );
  eq(await page.innerText("#mailState"), "Address copied.", "it can be copied");
  const colour = () =>
    page.$eval("#mailState", (e) => getComputedStyle(e).color);
  eq(await colour(), "rgb(10, 95, 198)", "the message is blue");
  await page.click("#mailCopyText");
  await page.waitForFunction(() =>
    /^Message copied/.test(document.getElementById("mailState").textContent),
  );
  eq(await colour(), "rgb(10, 95, 198)", "also for the message text");
  ok(
    !/none set up/.test(await page.innerText("#mailPanel")),
    "no sentence about a missing email app",
  );
  await page.click("#mailCopyAddress");
  await page.waitForFunction(() =>
    /^Address copied/.test(document.getElementById("mailState").textContent),
  );
  eq(
    await page.evaluate(() => navigator.clipboard.readText()),
    "admin@mwakete.com",
    "the clipboard has the address",
  );
  await page.click("#mailClose");
  await toggle("supportPanel");
  await page.click('.tab[data-view="help"]');
  await page.click('a.contact-link[href^="mailto:"]');
  ok(
    (await page.isVisible("#mailPanel")) &&
      (await page.isHidden("#mailCopyText")),
    "the email link on the Help page asks too",
  );
  await page.click("#mailClose");

  await goSetup();

  console.log("Connect to Mwakete keeps the reason on the screen");
  const signedIn = (verified) =>
    page.evaluate((v) => {
      window.__verified = v;
      Object.assign(FirebaseBackend, {
        isSignedIn: () => true,
        isVerified: () => window.__verified,
        email: () => "shop@example.com",
        getIdToken: async () => "test-token",
        refresh: async () => window.__verified,
      });
    }, verified);
  await toggle("mwaketePanel");
  await page.click("#mwConnect");
  await page.waitForTimeout(200);
  ok(
    /Sign in to your cloud account first/.test(
      await page.innerText("#mwReason"),
    ),
    "signed out: it says to sign in first, and stays",
  );
  await signedIn(true);
  await page.click("#mwConnect");
  await page.waitForTimeout(300);
  eq(
    await page.innerText("#mwReason"),
    "Could not connect. Mwakete said: This account could not be found.",
    "Mwakete's own reason stays on the screen",
  );
  ok(await page.isEnabled("#mwConnect"), "and it can be tried again");
  await signedIn(false);
  await page.click("#mwConnect");
  await page.waitForTimeout(300);
  ok(
    /email is not verified yet/.test(await page.innerText("#mwReason")),
    "an unverified email is pointed out",
  );
  await signedIn(true);
  answer = { ok: false, error: "Sign-in failed - please try again" };
  await page.click("#mwConnect");
  await page.waitForSelector("#mwReason.mw-problem");
  ok(
    /setting on mwakete\.com/.test(await page.innerText("#mwReason")) &&
      /Sign-in failed/.test(await page.innerText("#toast")),
    "a refusal by Mwakete's server is explained, in the message too",
  );
  ok(
    await page.evaluate(
      () =>
      {
        // In the same line as its button, or above it on a phone; never on top of it.
        const r = (id) => document.getElementById(id).getBoundingClientRect();
        const a = r("mwReason"),
          b = r("mwConnect");
        return (
          a.height > 0 && (a.right <= b.left || a.bottom <= b.top || a.top >= b.bottom)
        );
      },
    ),
    "the reason is beside the button, not covered by it",
  );

  console.log("An existing Mwakete account is linked with an emailed code");
  const linkAnswers = {
    firebaseSignIn: {
      ok: true,
      linkRequired: true,
      provider: "firebase",
      providerLinkToken: "link-1",
      email: "shop@example.com",
    },
    loginCustomer: {
      ok: true,
      pendingToken: "code-1",
      sentTo: "s***@example.com",
    },
    verifyCustomerLogin: {
      ok: false,
      error: "Incorrect code, please try again",
    },
    ownerFromCustomer: { ok: true, noStore: true },
  };
  answer = (body) => linkAnswers[body.action];
  await page.click("#mwConnect");
  await page.waitForSelector("#mwTwoFA:not(.hidden)");
  ok(
    /already have a Mwakete account[\s\S]*s\*\*\*@example\.com/.test(
      await page.innerText("#mwReason"),
    ),
    "it says where the code went",
  );
  ok(await page.isEnabled("#mwConnect"), "a lost code can be replaced");
  await page.fill("#mwCode", "000000");
  await page.click("#mwVerify");
  await page.waitForSelector("#mwReason.mw-problem");
  ok(
    /Incorrect code/.test(await page.innerText("#mwReason")) &&
      (await page.isVisible("#mwTwoFA")),
    "a wrong code can be typed again",
  );
  linkAnswers.verifyCustomerLogin = { ok: true, token: "customer" };
  await page.fill("#mwCode", "123456");
  await page.click("#mwVerify");
  await page.waitForFunction(() =>
    /no store yet/.test(document.getElementById("mwReason").textContent),
  );
  const sentLink = calls
    .filter((x) => x.action === "verifyCustomerLogin")
    .pop();
  eq(
    [sentLink.token, sentLink.code, sentLink.providerLinkToken],
    ["code-1", "123456", "link-1"],
    "the code is sent with the link token",
  );
  ok(await page.isHidden("#mwTwoFA"), "and the code box is gone");

  console.log("Connected once: it reconnects by itself after a restart");
  answer = {
    ok: true,
    token: "session",
    owner: { StoreName: "Teuea Online" },
    products: [],
  };
  await page.click("#mwConnect");
  await wait("mwaketePanel", "Connected");
  ok(true, "the heading says Connected");
  await load();
  await goSetup();
  eq(await status("mwaketePanel"), "Optional, not linked", "after a restart");
  await signedIn(true);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await wait("mwaketePanel", "Connected");
  ok(true, "signed in again, it reconnects without a tap");
  await toggle("mwaketePanel");
  await page.click("#mwDisconnect");
  await wait("mwaketePanel", "Optional, not linked");

  console.log("mwakete.com's address in the Google box");
  await toggle("advancedPanel");
  await page.fill('[name="apiUrl"]', MW);
  await page.click('#advancedPanel button[type="submit"]');
  await page.waitForTimeout(200);
  ok(
    /own address, not your Google backend/.test(await page.innerText("#toast")),
    "it is refused",
  );
  eq(await setting("apiUrl"), undefined, "and not saved");
  const other =
    "https://script.google.com/macros/s/AKfycbOwnBackend000000/exec";
  await page.fill('[name="apiUrl"]', other);
  await page.click('#advancedPanel button[type="submit"]');
  await wait("advancedPanel", "Google backend set");
  eq(
    [await setting("apiUrl"), await setting("businessName")],
    [other, "Teuea Store"],
    "a business's own backend is saved, with the store settings kept",
  );
  // A till where it was saved before this version.
  await page.evaluate(async (u) => {
    await POSDB.put("settings", { key: "apiUrl", value: u });
    await POSDB.put("settings", { key: "mwaketeHubPush", value: true });
    await POSDB.put("settings", { key: "currency", value: "USD" });
    // It charged VAT at the old automatic 12.5%: no rate was ever saved.
    await POSDB.remove("settings", "taxRate");
    await POSDB.put("sales", {
      id: "vat1",
      createdAt: 2,
      total: 112.5,
      items: [],
      paymentMethod: "cash",
      syncStatus: "synced",
      invoice: { number: "INV-1", mode: "paid", taxRate: 12.5, total: 112.5 },
    });
  }, MW);
  calls.length = 0;
  await load();
  eq(
    [await setting("apiUrl"), await setting("mwaketeHubPush")],
    [undefined, false],
    "an address saved earlier is removed at the next start",
  );
  eq(await setting("currency"), "AUD", "another currency becomes AUD");
  eq(
    await setting("taxRate"),
    12.5,
    "a till that invoiced with VAT and never saved a rate keeps 12.5%",
  );
  await page.click("#syncNow");
  await page.waitForTimeout(300);
  eq(
    calls.filter((c) => c.type === "pos_sync"),
    [],
    "and no sales are sent to it",
  );
  eq(
    await page.evaluate(
      async () => (await POSDB.get("sales", "s1")).syncStatus,
    ),
    "pending",
    "the sale is still here, waiting",
  );
  await goSetup();
  eq(await status("advancedPanel"), "Address removed", "the heading says so");
  await toggle("advancedPanel");
  ok(await page.isVisible("#googleCleared"), "and the section says why");
  await page.click("#googleCleared [data-open-setup]");
  ok(await isOpen("cloudPanel"), "with a way to the cloud account");

  console.log("A wrong value in a closed section is shown");
  await page.fill('[name="apiUrl"]', "not an address");
  await toggle("advancedPanel");
  ok(!(await isOpen("advancedPanel")), "Advanced is closed");
  await page.click('#storePanel button[type="submit"]');
  await page.waitForTimeout(150);
  ok(await isOpen("advancedPanel"), "saving opens it");
  await page.fill('[name="apiUrl"]', "");

  console.log("The sync card sends the verification email");
  // The real refusal of an unverified account, from the real sync.
  await signedIn(false);
  await page.evaluate(() => {
    window.__sent = 0;
    window.__synced = 0;
    Object.assign(FirebaseBackend, {
      role: () => "owner",
      isDirty: () => false,
      sendVerification: async () => void window.__sent++,
      refresh: async () => (window.__verified = !!window.__opened),
      sync: async () => {
        if (window.__verified) window.__synced++;
        throw Object.assign(
          new Error("Send verification email to shop@example.com"),
          { noBackoff: true },
        );
      },
    });
    window.dispatchEvent(new Event("online"));
  });
  await page.waitForFunction(
    () =>
      document.getElementById("syncDetail").textContent ===
      "Send verification email to shop@example.com",
  );
  eq(
    [await page.innerText("#syncStatus"), await page.innerText("#syncNow")],
    ["Sync needs attention", "Send Email"],
    "the button and the text ask for the email",
  );
  await page.click("#syncNow");
  await page.waitForFunction(() => window.__sent === 1);
  await page.waitForFunction(() =>
    /We sent a link to shop@example\.com/.test(
      document.getElementById("syncDetail").textContent,
    ),
  );
  ok(true, "it is sent, and the text says where to");
  await page.click("#syncNow");
  await page.waitForFunction(() =>
    /a moment ago/.test(document.getElementById("toast").textContent),
  );
  eq(
    await page.evaluate(() => window.__sent),
    1,
    "a second tap does not send another",
  );
  await page.evaluate(() => (window.__opened = true)); // the link, on a phone
  await page.click("#syncNow");
  await page.waitForFunction(() => window.__synced === 1);
  eq(
    [
      await page.innerText("#syncNow"),
      await page.evaluate(() => window.__sent),
    ],
    ["Sync now", 1],
    "verified elsewhere: it syncs, and the button is Sync now again",
  );

  console.log("Email verification is noticed when the person comes back");
  await signedIn(false);
  await page.evaluate(() => {
    window.__verified = false;
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForTimeout(150);
  await page.evaluate(() => (window.__verified = false));
  await page.waitForTimeout(5100);
  await page.evaluate(() => {
    FirebaseBackend.refresh = async () => (window.__verified = true);
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForTimeout(200);
  ok(
    /Email verified/.test(await page.innerText("#toast")),
    "the link worked: the app says so by itself",
  );

  console.log("On a phone");
  await page.setViewportSize({ width: 360, height: 740 });
  ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "nothing scrolls sideways",
  );
  ok(
    await page.evaluate(() =>
      [...document.querySelectorAll(".setup-sec:not(.hidden) > summary")].every(
        // Install the app is not on a phone's screen at all.
        (s) => s.offsetHeight >= 44 || s.parentElement.id === "installPanel",
      ),
    ),
    "headings are big enough to tap",
  );

  eq(errors, [], "no page errors");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
