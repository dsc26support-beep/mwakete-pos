/* Browser test (not part of `npm test`): owner + cashier flows against the Firebase Auth and Firestore EMULATORS.
 *   cd tests/e2e && NODE_PATH=$(npm root -g) npx -y firebase-tools@latest emulators:exec --only auth,firestore \
 *     --project mwakete-pos --config ../../firebase.json "node firebase-cloud.e2e.js"
 * Needs Playwright + Chromium and Java. Uses http://localhost:<port>/?emulator=1 (the adapter only connects to the
 * emulators on localhost). Real email verification is simulated by opening the link the Auth emulator "sends".
 */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { completeSale, navVisible, openView } = require("./helpers/till.js");

const root = path.join(__dirname, "../..");
const PROJECT = "mwakete-pos";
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
      "content-type": types[path.extname(p)] || "application/octet-stream",
    });
    res.end(d);
  });
});

const rest = (p) =>
  fetch(
    "http://127.0.0.1:8080/v1/projects/" +
      PROJECT +
      "/databases/(default)/documents/" +
      p,
    {
      headers: { Authorization: "Bearer owner" }, // the emulator treats this as an admin call (bypasses rules)
    },
  ).then((r) => r.json());
async function verifyEmailFor(email) {
  const j = await fetch(
    "http://127.0.0.1:9099/emulator/v1/projects/" + PROJECT + "/oobCodes",
  ).then((r) => r.json());
  const codes = j.oobCodes.filter(
    (c) => c.email === email && c.requestType === "VERIFY_EMAIL",
  );
  assert.ok(codes.length, "a verification email was 'sent' to " + email);
  await fetch(
    codes[codes.length - 1].oobLink.replace("localhost", "127.0.0.1"),
  );
}
const pages = [];
const PW = "Test-password-123";
const stamp = Date.now();

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://localhost:" + server.address().port + "/?emulator=1";
  const browser = await chromium.launch();
  const errors = [];
  const open = async (name) => {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    // Optional: serve the Firebase SDK from a local npm copy when the Google CDN is unreachable
    // (for example a sandbox). FIREBASE_SDK_DIR = node_modules/firebase of the same SDK version.
    if (process.env.FIREBASE_SDK_DIR) {
      await ctx.route("https://www.gstatic.com/firebasejs/**", (route) => {
        const file = require("path").join(
          process.env.FIREBASE_SDK_DIR,
          route.request().url().split("/").pop().split("?")[0],
        );
        return require("fs").existsSync(file)
          ? route.fulfill({
              path: file,
              contentType: "text/javascript",
              headers: { "access-control-allow-origin": "*" },
            })
          : route.abort();
      });
    }
    const page = await ctx.newPage();
    pages.push([name, page]);
    page.on("pageerror", (e) => errors.push(name + ": " + e.message));
    await page.goto(url, { waitUntil: "networkidle" });
    return page;
  };
  const tab = (p, v) => openView(p, v);
  const status = (p) => p.textContent("#cloudStatus");
  const waitStatus = (p, re) =>
    p.waitForFunction(
      (s) =>
        new RegExp(s).test(document.getElementById("cloudStatus").textContent),
      re,
      { timeout: 30000 },
    );
  const salesText = async (p) => {
    await tab(p, "sales");
    return (await p.textContent("#salesList")).replace(/\s+/g, " ");
  };
  const waitSales = (p, re) =>
    p.waitForFunction(
      (s) =>
        new RegExp(s).test(document.getElementById("salesList").textContent),
      re,
      { timeout: 30000 },
    );
  async function signUp(p, email) {
    await tab(p, "setup");
    await waitStatus(p, "Not signed in");
    await p.fill('#cloudForm [name="email"]', email);
    await p.fill('#cloudForm [name="password"]', PW);
    await p.click("#cloudSignUp");
    await waitStatus(p, "Signed in as");
  }
  async function sell(p) {
    await tab(p, "sale");
    await p.click("[data-add]");
    await completeSale(p);
    await p.waitForTimeout(250);
    // Retail and Wholesale open a receipt after each sale; close it so the page is usable.
    if (await p.locator("#receiptPanel:not(.hidden)").count())
      await p.click("#receiptClose");
  }

  /* ----- owner: unverified email blocks sync; verified email syncs ----- */
  const owner = await open("owner");
  const ownerEmail = "owner" + stamp + "@example.test";
  await signUp(owner, ownerEmail);
  assert.match(await status(owner), /not verified/i);
  assert.ok(await owner.isVisible("#cloudVerify"), "verify panel is shown");
  await tab(owner, "products");
  await owner.fill('#productForm [name="name"]', "Cola");
  await owner.fill('#productForm [name="price"]', "3.00");
  await owner.fill('#productForm [name="stock"]', "20");
  await owner.click('#productForm button[type="submit"]');
  await sell(owner);
  await owner.click("#syncNow");
  await owner.waitForTimeout(1500);
  assert.match(
    await salesText(owner),
    /pending/,
    "an unverified account does not sync",
  );
  assert.doesNotMatch(await salesText(owner), /synced/);
  console.log("ok: unverified email -> nothing syncs, sale stays pending");

  await verifyEmailFor(ownerEmail);
  await tab(owner, "setup");
  await owner.click("#cloudRefresh");
  await waitSales(owner, "synced");
  assert.doesNotMatch(await salesText(owner), /pending/);
  const ownerUid = await owner.textContent("#cloudBizCode");
  assert.ok(ownerUid.length >= 20);
  let products = await rest("businesses/" + ownerUid + "/products");
  assert.equal(
    (products.documents || []).length,
    1,
    "the owner's product reached the cloud",
  );
  assert.equal(products.documents[0].fields.name.stringValue, "Cola");
  console.log("ok: verified email -> sale synced, product pushed to the cloud");

  /* ----- cashier: signs up, owner adds them, they join and sell ----- */
  const cash = await open("cashier");
  const cashEmail = "cashier" + stamp + "@example.test";
  await signUp(cash, cashEmail);
  await verifyEmailFor(cashEmail);
  await tab(cash, "setup");
  await cash.click("#cloudRefresh");
  await cash.waitForSelector("#cloudStaffJoin:not(.hidden)", {
    timeout: 30000,
  });
  const staffCode = await cash.textContent("#cloudMyCode");

  await tab(owner, "setup");
  await owner.fill('#staffForm [name="staffCode"]', staffCode);
  await owner.fill('#staffForm [name="staffName"]', "Tina Cashier");
  await owner.click('#staffForm button[type="submit"]');
  await owner.waitForFunction(
    () => /Tina Cashier/.test(document.getElementById("staffList").textContent),
    null,
    { timeout: 30000 },
  );

  await cash.fill('#joinForm [name="bizCode"]', "wrongcodewrongcode1234");
  await cash.click('#joinForm button[type="submit"]');
  await cash.waitForTimeout(1500);
  assert.ok(
    await cash.isVisible("#cloudStaffJoin"),
    "a wrong business code does not join",
  );
  await cash.fill('#joinForm [name="bizCode"]', ownerUid);
  await cash.click('#joinForm button[type="submit"]');
  await cash.waitForSelector("#cloudCashier:not(.hidden)", { timeout: 30000 });
  await tab(cash, "products");
  await cash.waitForFunction(
    () => /Cola/.test(document.getElementById("productTable").textContent),
    null,
    { timeout: 30000 },
  );
  assert.equal(
    await cash.isVisible("#productForm"),
    false,
    "cashiers cannot add products",
  );
  console.log(
    "ok: cashier joined, owner's product list pulled, product form hidden",
  );

  await sell(cash);
  await cash.click("#syncNow");
  await waitSales(cash, "synced");
  const sales = await rest("businesses/" + ownerUid + "/sales");
  const docs = sales.documents || [];
  assert.equal(
    docs.length,
    2,
    "owner's sale + cashier's sale are both in the owner's business",
  );
  const cashUid = await cash.textContent("#cloudMyCode");
  assert.ok(
    docs.some((d) => d.fields.staffUid.stringValue === cashUid),
    "the cashier's sale is stamped with their uid",
  );
  assert.ok(
    docs.some((d) => d.fields.staffUid.stringValue === ownerUid),
    "the owner's sale is stamped with their uid",
  );
  console.log(
    "ok: cashier sale synced into the owner's business with their uid",
  );

  /* ----- credit notes reach the cloud, stamped with who recorded them ----- */
  for (const p of [owner, cash])
    await p.evaluate(async () => {
      await TierCore.setTier(POSDB, "retail");
      await TierUI.apply();
    });
  for (const p of [owner, cash]) {
    await tab(p, "sales");
    await p.click(".sale-row[data-sale-id]");
    await p.waitForSelector("#receiptPanel:not(.hidden)");
    await p.click("#receiptRefund");
    await p.fill('#refundLines [data-line="0"]', "1");
    await p.click("#refundConfirm");
    await p.waitForSelector("#receiptPanel:not(.hidden)");
    await p.click("#receiptClose");
    await p.click("#syncNow");
    await p.waitForFunction(
      () =>
        /Backed up/.test(document.getElementById("refundsList").textContent),
      null,
      { timeout: 30000 },
    );
  }
  const refundDocs =
    (await rest("businesses/" + ownerUid + "/refunds")).documents || [];
  assert.equal(
    refundDocs.length,
    2,
    "both credit notes are in the owner's business",
  );
  assert.ok(
    refundDocs.some((d) => d.fields.staffUid.stringValue === cashUid),
    "the cashier's credit note carries their uid",
  );
  assert.ok(
    refundDocs.every(
      (d) =>
        d.fields.method.stringValue === "cash" &&
        Number(d.fields.total.doubleValue ?? d.fields.total.integerValue) === 3,
    ),
  );
  console.log("ok: credit notes synced from owner and cashier");

  /* ----- stock movements, register shifts and purchase orders reach the cloud ----- */
  const backedUp = (p, id) =>
    p.waitForFunction(
      (x) => /Backed up/.test(document.getElementById(x).textContent),
      id,
      { timeout: 30000 },
    );
  for (const [p, qty] of [
    [owner, "5"],
    [cash, "7"],
  ]) {
    await tab(p, "stock");
    await p.selectOption("#stockAction", "receive");
    await p.fill('#stockForm [name="qty"]', qty);
    await p.click('#stockForm button[type="submit"]');
    await p.waitForFunction(
      () => /Backed up/.test(document.getElementById("stockMoves").textContent),
      null,
      { timeout: 30000 },
    );
    await tab(p, "register");
    await p.fill('#registerOpenForm [name="float"]', "10");
    await p.click('#registerOpenForm button[type="submit"]');
    await p.waitForSelector("#registerOpen:not(.hidden)");
    await p.fill('#registerCloseForm [name="counted"]', "10");
    await p.click('#registerCloseForm button[type="submit"]');
    await p.waitForSelector("#receiptPanel:not(.hidden)");
    await p.click("#receiptClose");
    await backedUp(p, "registerList");
  }
  const moveDocs =
    (await rest("businesses/" + ownerUid + "/stockMoves")).documents || [];
  assert.equal(
    moveDocs.length,
    2,
    "both stock movements are in the owner's business",
  );
  assert.ok(
    moveDocs.some(
      (d) =>
        d.fields.staffUid.stringValue === cashUid &&
        d.fields.reason.stringValue === "purchase",
    ),
    "the cashier's movement carries their uid",
  );
  const shiftDocs =
    (await rest("businesses/" + ownerUid + "/registers")).documents || [];
  assert.equal(
    shiftDocs.length,
    2,
    "both register shifts are in the owner's business",
  );
  assert.ok(
    shiftDocs.every(
      (d) =>
        Number(
          d.fields.difference.doubleValue ?? d.fields.difference.integerValue,
        ) === 0,
    ),
  );
  console.log(
    "ok: stock movements and register shifts synced from owner and cashier",
  );

  await owner.evaluate(async () => {
    await TierCore.setTier(POSDB, "wholesale");
    await TierUI.apply();
  });
  await cash.evaluate(async () => {
    await TierCore.setTier(POSDB, "wholesale");
    await TierUI.apply();
  });
  assert.equal(
    !(await navVisible(cash, "purchasing")),
    true,
    "cashiers do not get the Purchasing screen",
  );
  assert.equal(
    await navVisible(owner, "purchasing"),
    true,
    "the owner does",
  );
  await tab(owner, "purchasing");
  await owner.fill('#poForm [name="supplierName"]', "Pacific Traders");
  await owner.fill("#poQty", "12");
  await owner.fill("#poCost", "2.5");
  await owner.click("#poAddLine");
  await owner.click('#poForm button[type="submit"]');
  await backedUp(owner, "poList");
  let poDocs =
    (await rest("businesses/" + ownerUid + "/purchaseOrders")).documents || [];
  assert.equal(poDocs.length, 1);
  assert.equal(poDocs[0].fields.status.stringValue, "draft");
  await owner.click('[data-po-act="order"]');
  await owner.waitForFunction(() =>
    /Ordered/.test(document.getElementById("poList").textContent),
  );
  await backedUp(owner, "poList");
  poDocs =
    (await rest("businesses/" + ownerUid + "/purchaseOrders")).documents || [];
  assert.equal(
    poDocs[0].fields.status.stringValue,
    "ordered",
    "the order's new status reached the cloud",
  );
  assert.equal(
    ((await rest("businesses/" + ownerUid + "/suppliers")).documents || [])
      .length,
    1,
    "the supplier was backed up",
  );
  console.log(
    "ok: purchase order and supplier synced; cashier has no Purchasing screen",
  );

  /* ----- a quote becomes a real wholesale invoice; both reach the cloud under the hardened rules ----- */
  await tab(owner, "quotes");
  await owner.fill('#quoteForm [name="customerName"]', "Walk-in Trader");
  await owner.fill("#quoteQty", "2");
  await owner.click("#quoteAddLine");
  await owner.click('#quoteForm button[type="submit"]');
  await backedUp(owner, "quoteList");
  let quoteDocs =
    (await rest("businesses/" + ownerUid + "/quotes")).documents || [];
  assert.equal(quoteDocs.length, 1);
  assert.equal(quoteDocs[0].fields.status.stringValue, "open");
  await owner.click('[data-quote-act="invoice"]');
  await owner.waitForSelector("#view-sale:not(.hidden)");
  await completeSale(owner);
  await owner.waitForSelector("#receiptPanel:not(.hidden)");
  await owner.click("#receiptClose");
  await tab(owner, "quotes");
  await owner.waitForFunction(
    () =>
      /Made into an invoice/.test(
        document.getElementById("quoteList").textContent,
      ) && /Backed up/.test(document.getElementById("quoteList").textContent),
    null,
    { timeout: 30000 },
  );
  quoteDocs =
    (await rest("businesses/" + ownerUid + "/quotes")).documents || [];
  assert.equal(
    quoteDocs[0].fields.status.stringValue,
    "converted",
    "the converted quote reached the cloud",
  );
  const invoiceDocs = (
    (await rest("businesses/" + ownerUid + "/sales")).documents || []
  ).filter((d) => d.fields.invoice);
  assert.equal(
    invoiceDocs.length,
    1,
    "the wholesale tax invoice is in the cloud",
  );
  assert.equal(
    invoiceDocs[0].fields.id.stringValue,
    quoteDocs[0].fields.convertedSaleId.stringValue,
    "and the quote points at it",
  );
  console.log("ok: quote converted to an invoice, both synced");

  /* ----- the owner's whole-business report adds up every till and cashier ----- */
  await tab(owner, "reports");
  await owner.click('#cloudReportForm button[type="submit"]');
  await owner.waitForFunction(
    () =>
      /By person/.test(document.getElementById("cloudReportBody").textContent),
    null,
    { timeout: 30000 },
  );
  const rep = (await owner.innerText("#cloudReportBody")).replace(/\s+/g, " ");
  assert.match(
    rep,
    /3 sale\(s\)/,
    "3 sales: owner's sale, owner's invoice, cashier's sale",
  );
  assert.match(
    rep,
    /sales 12\.75/,
    "12.75 = 3.00 + 6.75 (invoice with tax) + 3.00",
  );
  assert.match(rep, /credit notes −6\.00 \(2\)/, "both credit notes");
  assert.match(rep, /net 6\.75/);
  assert.match(
    rep,
    /Tina Cashier 1 3\.00/,
    "the cashier appears by name with their one sale",
  );
  assert.match(rep, /Owner 2 9\.75/, "and the owner with two");
  assert.equal(
    await cash.evaluate(() =>
      document
        .getElementById("cloudReportPanel")
        .classList.contains("role-hidden"),
    ),
    true,
    "cashiers do not get the whole-business report",
  );
  console.log("ok: owner's whole-business report adds up both people");
  const salesBeforeDeactivation = (
    (await rest("businesses/" + ownerUid + "/sales")).documents || []
  ).length;

  /* ----- owner removes the cashier's access ----- */
  await tab(owner, "setup");
  await owner.click("#staffList [data-staff]");
  await owner.waitForFunction(
    () => /Removed/.test(document.getElementById("staffList").textContent),
    null,
    { timeout: 30000 },
  );
  await sell(cash);
  await cash.click("#syncNow");
  await waitSales(cash, "rejected|pending");
  await cash.waitForTimeout(1500);
  const after = await salesText(cash);
  assert.match(
    after,
    /rejected/,
    "a deactivated cashier's sale is refused by the cloud",
  );
  assert.equal(
    ((await rest("businesses/" + ownerUid + "/sales")).documents || []).length,
    salesBeforeDeactivation,
    "nothing new was stored",
  );
  console.log("ok: deactivated cashier is refused");

  /* ----- owner removes a product -> deleted in the cloud ----- */
  await tab(owner, "products");
  await owner.click("[data-delete]");
  await owner.click("#syncNow");
  await owner.waitForFunction(async (u) => true, ownerUid);
  for (let i = 0; i < 20; i++) {
    products = await rest("businesses/" + ownerUid + "/products");
    if (!(products.documents || []).length) break;
    await owner.waitForTimeout(500);
  }
  assert.equal(
    (products.documents || []).length,
    0,
    "the removal reached the cloud",
  );
  console.log("ok: product removal synced");

  /* ----- administrator [POS-156]: appointed by the owner, then manages other staff ----- */
  const adm = await open("administrator");
  const admEmail = "admin" + stamp + "@example.test";
  await signUp(adm, admEmail);
  await verifyEmailFor(admEmail);
  await tab(adm, "setup");
  await adm.click("#cloudRefresh");
  await adm.waitForSelector("#cloudStaffJoin:not(.hidden)", { timeout: 30000 });
  const admCode = await adm.textContent("#cloudMyCode");
  await tab(owner, "setup");
  await owner.fill('#staffForm [name="staffCode"]', admCode);
  await owner.fill('#staffForm [name="staffName"]', "Ada Administrator");
  await owner.selectOption('#staffForm [name="staffRole"]', "administrator");
  await owner.click('#staffForm button[type="submit"]');
  await owner.waitForFunction(
    () =>
      // Match the new row's name and role together; the word "Administrator" alone is also in every row's role menu.
      /Ada Administrator\s*Active/.test(
        document.getElementById("staffList").textContent,
      ),
    null,
    { timeout: 30000 },
  );
  await adm.fill('#joinForm [name="bizCode"]', ownerUid);
  await adm.click('#joinForm button[type="submit"]');
  await adm.waitForSelector("#cloudCashier:not(.hidden)", { timeout: 30000 });
  await adm.waitForSelector("#staffForm", { state: "visible", timeout: 30000 });
  assert.equal(
    await adm.evaluate(
      () =>
        document.querySelector('#staffForm option[value="administrator"]')
          .hidden,
    ),
    true,
    "an administrator cannot offer the Administrator role",
  );
  const list = () => adm.textContent("#staffList");
  await adm.waitForFunction(
    () => /Tina Cashier/.test(document.getElementById("staffList").textContent),
    null,
    { timeout: 30000 },
  );
  assert.doesNotMatch(
    await list(),
    /Ada Administrator/,
    "an administrator's list leaves out administrators",
  );
  await adm.click('#staffList [data-staff][data-name="Tina Cashier"]');
  await adm.waitForFunction(
    () =>
      /Active/.test(
        [...document.querySelectorAll("#staffList .sale-row")].find((r) =>
          /Tina Cashier/.test(r.textContent),
        )?.textContent || "",
      ),
    null,
    { timeout: 30000 },
  );
  console.log(
    "ok: administrator restored a cashier's access; cannot see or appoint administrators",
  );

  /* ----- role survives a reload; removed access is noticed on the next load ----- */
  // "load", not "networkidle": a signed-in page keeps its cloud connection open, so the network is never idle.
  await adm.reload({ waitUntil: "load" });
  await adm.waitForFunction(
    () => document.body.classList.contains("role-administrator"),
    null,
    { timeout: 30000 },
  );
  await tab(adm, "setup");
  assert.equal(
    await adm.isVisible("#staffForm"),
    true,
    "after a reload the administrator still manages staff",
  );
  assert.equal(
    await adm.evaluate(
      () =>
        document.querySelector('#staffForm option[value="administrator"]')
          .hidden,
    ),
    true,
    "and still cannot offer the Administrator role",
  );
  console.log("ok: the administrator's role is kept after a reload");
  await tab(owner, "setup");
  await owner.click('#staffList [data-staff][data-name="Ada Administrator"]');
  await owner.waitForFunction(
    () =>
      [...document.querySelectorAll("#staffList .sale-row")].some(
        (r) =>
          /Ada Administrator/.test(r.textContent) &&
          /Removed/.test(r.textContent),
      ),
    null,
    { timeout: 30000 },
  );
  await adm.reload({ waitUntil: "load" });
  await adm.waitForFunction(
    () => !document.body.classList.contains("role-administrator"),
    null,
    { timeout: 30000 },
  );
  await tab(adm, "setup");
  assert.equal(
    await adm.isVisible("#cloudCashier"),
    false,
    "after the owner removes access, the next load no longer uses that business",
  );
  console.log("ok: removed access is noticed on the next load");

  /* ----- forgotten lock PIN: the account password removes it, a wrong one does not ----- */
  await tab(owner, "setup");
  await owner.fill('#pinForm [name="pin"]', "739204");
  await owner.click('#pinForm button[type="submit"]');
  for (let i = 0; i < 60; i++) {
    if (await owner.evaluate(() => POSDB.get("settings", "pinRecord"))) break;
    await owner.waitForTimeout(250);
  }
  await owner.click("#lockNow");
  await owner.waitForSelector("#lockScreen:not(.hidden)");
  await owner.click("#lockForgot summary");
  await owner.fill('#lockResetForm [name="password"]', "Wrong-password-999");
  await owner.click('#lockResetForm button[type="submit"]');
  await owner.waitForFunction(
    () => document.getElementById("lockResetMsg").textContent.length > 0,
    null,
    { timeout: 30000 },
  );
  assert.equal(
    await owner.isVisible("#lockScreen"),
    true,
    "a wrong account password does not unlock",
  );
  assert.ok(
    await owner.evaluate(() => POSDB.get("settings", "pinRecord")),
    "and the PIN is still set",
  );
  await owner.fill('#lockResetForm [name="password"]', PW);
  await owner.click('#lockResetForm button[type="submit"]');
  await owner
    .waitForSelector("#lockScreen", { state: "hidden", timeout: 30000 })
    .catch(async (e) => {
      throw new Error(
        "PIN not cleared; message: " +
          (await owner.textContent("#lockResetMsg")) +
          " / " +
          e.message.split("\n")[0],
      );
    });
  assert.equal(
    await owner.evaluate(() => POSDB.get("settings", "pinRecord")),
    undefined,
    "the right account password removes the PIN",
  );
  assert.ok(
    (await owner.evaluate(() => POSDB.all("sales"))).length > 0,
    "and no sales were touched",
  );
  console.log("ok: forgotten PIN is cleared by the account password only");

  /* ----- cloud copy of the activity log [POS-117, POS-158] ----- */
  // With the current rules the entries arrive, in an unbroken hash chain, stamped with who wrote them. With the
  // PREVIOUS rules (OLD_RULES=1, no audit collection) nothing arrives, selling and syncing carry on, and the app says so.
  await tab(owner, "setup");
  await owner.click("#syncNow");
  const auditDocs = async () =>
    (await rest("businesses/" + ownerUid + "/audit")).documents || [];
  const toEntry = (d) => {
    const g = (k) => {
      const f = d.fields[k];
      if (!f) return undefined;
      if (f.stringValue !== undefined) return f.stringValue;
      return Number(f.integerValue ?? f.doubleValue);
    };
    return Object.fromEntries(
      [
        "id",
        "at",
        "action",
        "detail",
        "actor",
        "deviceId",
        "prev",
        "hash",
        "staffUid",
      ]
        .map((k) => [k, g(k)])
        .filter(([, v]) => v !== undefined),
    );
  };
  const SC = require("../../js/security.js");
  const inOrder = (entries) => {
    const hashes = new Set(entries.map((e) => e.hash));
    let cur = entries.find((e) => !hashes.has(e.prev));
    const out = [];
    while (cur) {
      out.push(cur);
      cur = entries.find((e) => e.prev === cur.hash);
    }
    return out;
  };
  if (process.env.OLD_RULES === "1") {
    await owner.waitForFunction(
      () =>
        /not enabled yet/.test(
          document.getElementById("auditCloudState").textContent,
        ),
      null,
      { timeout: 30000 },
    );
    assert.equal(
      (await auditDocs()).length,
      0,
      "with the previous rules nothing is stored",
    );
    console.log(
      "ok: previous rules -> sync and sales unaffected, app says the cloud copy is not enabled",
    );
  } else {
    for (let i = 0; i < 40 && (await auditDocs()).length < 3; i++)
      await owner.waitForTimeout(500);
    const entries = (await auditDocs()).map(toEntry);
    assert.ok(entries.length >= 3, "activity entries reached the cloud");
    const mine = inOrder(entries.filter((e) => e.staffUid === ownerUid));
    assert.ok(mine.length >= 3, "the owner's entries are there");
    assert.equal(
      mine.length,
      entries.filter((e) => e.staffUid === ownerUid).length,
      "and form one unbroken chain",
    );
    assert.deepEqual(await SC.verify(mine), { ok: true }, "the chain verifies");
    assert.ok(
      entries.some((e) => e.staffUid === cashUid),
      "the cashier's entries are stamped with the cashier",
    );
    await owner.waitForFunction(
      () =>
        /up to date/.test(
          document.getElementById("auditCloudState").textContent,
        ),
      null,
      { timeout: 30000 },
    );
    console.log(
      "ok: activity log copied to the cloud in an unbroken chain, stamped with the writer",
    );
  }

  /* ----- sign out returns the device to the sign-in form [POS-150] ----- */
  await tab(owner, "setup");
  await owner.click("#cloudSignOut");
  await owner.waitForFunction(
    () => !document.getElementById("cloudForm").classList.contains("hidden"),
    null,
    { timeout: 30000 },
  );
  assert.equal(
    await owner.evaluate(() =>
      document.getElementById("cloudSignOut").classList.contains("hidden"),
    ),
    true,
    "the sign-out button is hidden once signed out",
  );
  console.log("ok: sign out shows the sign-in form again");

  /* ----- a different account on the same device must not receive the first account's data ----- */
  const ownerSalesBefore = (
    (await rest("businesses/" + ownerUid + "/sales")).documents || []
  ).length;
  const otherEmail = "other" + stamp + "@example.test";
  await signUp(owner, otherEmail);
  await verifyEmailFor(otherEmail);
  await tab(owner, "setup");
  await owner.click("#cloudRefresh");
  await owner.waitForFunction(
    () => document.getElementById("cloudBizCode").textContent.length >= 20,
    null,
    { timeout: 30000 },
  );
  const otherUid = await owner.textContent("#cloudBizCode");
  assert.notEqual(otherUid, ownerUid, "a different account");
  await owner.click("#syncNow").catch(() => {});
  await owner.waitForTimeout(4000);
  const leaked = async (kind) =>
    ((await rest("businesses/" + otherUid + "/" + kind)).documents || [])
      .length;
  assert.equal(
    await leaked("sales"),
    0,
    "the first account's sales were not sent into the second account's business",
  );
  assert.equal(await leaked("products"), 0, "nor its products");
  assert.equal(
    ((await rest("businesses/" + ownerUid + "/sales")).documents || []).length,
    ownerSalesBefore,
    "and the first account's business is unchanged",
  );
  console.log(
    "ok: a second account on the same device receives nothing of the first",
  );

  assert.deepEqual(errors, [], "no page errors: " + errors.join(" | "));
  await browser.close();
  server.close();
  console.log("ALL FIREBASE E2E CHECKS PASSED");
})().catch(async (e) => {
  console.error("FAILED:", e.message);
  for (const [name, p] of pages) {
    const t = (sel) =>
      p.textContent(sel).then(
        (s) => String(s).replace(/\s+/g, " ").slice(0, 300),
        () => "-",
      );
    console.error(
      "  [" + name + "] status:",
      await t("#cloudStatus"),
      "| sync:",
      await t("#syncStatus"),
      "/",
      await t("#syncDetail"),
      "| staff:",
      await t("#staffList"),
      "| products:",
      await t("#productTable"),
      "| toast:",
      await t("#toast"),
    );
  }
  process.exit(1);
});
