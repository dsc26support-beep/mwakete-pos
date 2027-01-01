/* "Connect to Mwakete" from the button to the products: the real POS app in a browser against the REAL mwakete.com
 * backend sources, in memory. How to run: docs/INTEGRATION_TEST.md (part 1).
 * Two things are stand-ins: the cloud sign-in on the till, and Google's answer when mwakete.com asks whose sign-in it is.
 * That answer follows what the real service did on 31 December 2026: a key limited to the POS web address works in the
 * app and is refused from a server (403); a made-up sign-in with a good key is a 400. */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.join(__dirname, "../..");
const market = [
  process.env.MARKET_REPO,
  path.join(root, "../simple-kiri-shop"),
  path.join(root, "../dsc26support-beep/simple-kiri-shop"),
].find((d) => d && fs.existsSync(path.join(d, "tests/lib/gas-harness.js")));
if (!market) {
  console.error(
    "The marketplace repo was not found. Clone simple-kiri-shop beside this repo, or set MARKET_REPO.",
  );
  process.exit(2);
}
const { makeBox } = require(path.join(market, "tests/lib/gas-harness.js"));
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
    res.writeHead(e ? 404 : 200, {
      "content-type": types[path.extname(p)] || "text/plain",
    });
    res.end(e ? "" : d);
  });
});
let passed = 0;
const eq = (a, b, m) => {
  assert.deepEqual(a, b, m);
  passed++;
  console.log("  ✓ " + m);
};
const ok = (c, m) => eq(!!c, true, m);

/* ---- one seller: a Mwakete account and a store with the same email ---- */
const EMAIL = "seller@x.test";
const UID = "firebase-uid-1";
const box = makeBox({
  Owners: [
    [
      "OwnerId",
      "StoreSlug",
      "StoreName",
      "Email",
      "Status",
      "Island",
      "StoreType",
      "TwoFAEnabled",
      "CustomerId",
      "ApprovalStatus",
    ],
    [
      "own_t",
      "test",
      "Test Store",
      EMAIL,
      "active",
      "Kiritimati",
      "retailer",
      "",
      "",
      "",
    ],
  ],
  Sessions: [["Token", "OwnerId", "CreatedAt", "ExpiresAt"]],
  Customers: [
    [
      "CustomerId",
      "Name",
      "Email",
      "Phone",
      "EmailVerified",
      "CreatedAt",
      "UpdatedAt",
    ],
    ["cus_s", "Seller", EMAIL, "73000002", "true", "", ""],
  ],
  CustomerSessions: [["Token", "CustomerId", "CreatedAt", "ExpiresAt"]],
  CustomerCodes: [["Token", "Email", "Code", "Purpose", "Name", "Phone", "CreatedAt", "ExpiresAt", "Attempts", "LinkHash", "PasswordHash"]],
  TwoFACodes: [["Token", "OwnerId", "Code", "Purpose", "CreatedAt", "ExpiresAt", "Attempts"]],
  Products: [
    [
      "ProductId",
      "OwnerId",
      "StoreSlug",
      "Name",
      "Description",
      "Category",
      "ListingType",
      "ImageUrl",
      "Status",
      "SortOrder",
      "CreatedAt",
      "UpdatedAt",
    ],
    [
      "p1",
      "own_t",
      "test",
      "Socks",
      "",
      "fashion",
      "product",
      "",
      "active",
      0,
      "",
      "",
    ],
  ],
  Variants: [
    [
      "VariantId",
      "ProductId",
      "OwnerId",
      "Label",
      "Price",
      "SKU",
      "StockQty",
      "Status",
    ],
    ["v1", "p1", "own_t", "Standard", 5, "TEST-SOCKS", 10, "active"],
  ],
  Orders: [["OrderId", "OwnerId", "Status", "CreatedAt", "Total"]],
});
Object.assign(box.__props, {
  FIREBASE_PROJECT_ID: "mwakete-pos",
  FIREBASE_API_KEY: "web-key", // limited to the POS web address
  SITE_BASE_URL: "https://mwakete.example",
});
box.ContentService = {
  createTextOutput: (s) => ({
    s,
    setMimeType() {
      return this;
    },
  }),
  MimeType: { JSON: "json" },
};
box.Utilities.base64DecodeWebSafe = (s) =>
  Array.from(Buffer.from(String(s), "base64url"));
const newBlob = box.Utilities.newBlob;
box.Utilities.newBlob = (b, ...rest) =>
  Object.assign(newBlob(b, ...rest), {
    getDataAsString: () => Buffer.from(b).toString("utf8"),
  });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const idToken =
  b64({ alg: "RS256" }) +
  "." +
  b64({
    aud: "mwakete-pos",
    iss: "https://securetoken.google.com/mwakete-pos",
    exp: Math.floor(Date.now() / 1000) + 3600,
    sub: UID,
  }) +
  ".sig";
box.UrlFetchApp.fetch = (url, params) => {
  const answer = (code, body) => ({
    getResponseCode: () => code,
    getContentText: () => JSON.stringify(body),
  });
  if (!url.startsWith("https://identitytoolkit.googleapis.com/"))
    return answer(200, {});
  const fromServer = !(
    params.headers &&
    (params.headers.Referer || params.headers.referer)
  );
  if (url.endsWith("key=web-key") && fromServer)
    return answer(403, {
      error: {
        code: 403,
        message: "Permission denied on the service.",
        status: "PERMISSION_DENIED",
      },
    });
  if (JSON.parse(params.payload).idToken !== idToken)
    return answer(400, { error: { code: 400, message: "INVALID_ID_TOKEN" } });
  return answer(200, {
    users: [
      {
        localId: UID,
        email: EMAIL,
        emailVerified: true,
        displayName: "Seller",
      },
    ],
  });
};
const post = (body) => {
  for (const k of Object.keys(box.__cache))
    if (k.includes("ratelimit")) delete box.__cache[k];
  return JSON.parse(
    box.doPost({ postData: { contents: JSON.stringify(body) } }).s,
  );
};
/* The newest code that was emailed: for the Mwakete account, or for the store. It must stand in the last email. */
const code = (tab) => {
  const c = String(box.__sheets[tab].objects().pop().Code);
  assert.ok(JSON.stringify(box.__mail.slice(-1)).includes(c), "the code is in the email");
  return c;
};

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const page = await ctx.newPage();
    await require("../helpers/open-setup")(page);
    const errors = [];
    const asked = [];
    const sentPhotos = [];
    let photoFails = false;
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await ctx.route("https://script.google.com/**", (route) => {
      const body = JSON.parse(route.request().postData() || "{}");
      asked.push(body.action);
      if (body.action === "uploadProductPhoto") {
        if (photoFails)
          return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ ok: false, error: "Try later" }) });
        sentPhotos.push(body);
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify(post(body)),
      });
    });
    const signedIn = () =>
      page.evaluate(
        ([t, email]) => {
          FirebaseBackend.isSignedIn = FirebaseBackend.isVerified = () => true;
          FirebaseBackend.email = () => email;
          FirebaseBackend.getIdToken = async () => t;
          // The till reads the shop's cloud account before it adds products, so none is added twice.
          FirebaseBackend.businessId = FirebaseBackend.uid = () => "firebase-uid-1";
          FirebaseBackend.role = FirebaseBackend.staffRole = () => "owner";
          FirebaseBackend.sync = async (p) => ({
            acceptedIds: p.transactions.map((x) => x.id),
            acceptedPaymentIds: [],
            acceptedExtra: {},
            rejected: [],
            acceptedAudit: [],
            acceptedProducts: [],
          });
        },
        [idToken, EMAIL],
      );
    const says = async (want, what) => {
      let got = "";
      for (let i = 0; i < 40; i++) {
        got = await page.locator("#mwReason").textContent();
        if (want.test(got)) break;
        await page.waitForTimeout(150);
      }
      ok(want.test(got), what + (want.test(got) ? "" : " [" + got + "]"));
    };
    const click = (sel) =>
      page.evaluate((q) => document.querySelector(q).click(), sel);
    const enter = async (c) => {
      await page.evaluate(
        (v) => (document.getElementById("mwCode").value = v),
        c,
      );
      await click("#mwVerify");
    };
    const base = "http://localhost:" + server.address().port + "/";

    console.log("The key on mwakete.com is limited to the POS web address");
    await page.goto(base);
    await page.waitForTimeout(600);
    await signedIn();
    await click('.tab[data-view="setup"]');
    await click("#mwConnect");
    await says(
      /Could not connect.*setting on mwakete\.com, not a mistake you made/,
      "refused, and the seller is told it is not their mistake",
    );
    eq(
      await page.locator("#mwStatus").textContent(),
      "Not connected",
      "not connected",
    );

    console.log("With a key for servers");
    box.__props.POS_HUB = "on"; // as on mwakete.com; the sign-in way needs it too
    box.__props.FIREBASE_API_KEY = "server-key";
    const seen = (sel) => page.evaluate((q) => document.querySelector(q).getClientRects().length > 0, sel);

    const openPanel = () =>
      page.evaluate(() => {
        document.querySelector('.tab[data-view="setup"]').click();
        document.getElementById("mwaketePanel").open = true;
      });

    // The Mwakete account exists, but its email was never confirmed: a code is announced and none is sent.
    box.__props.PEPPER = box.__props.PEPPER || "test-only-pepper-0123456789abcdef";
    const customers = box.__sheets.Customers;
    const confirmed = customers.grid[0].indexOf("EmailVerified") + 1;
    customers.getRange(2, confirmed).setValue("");
    const accounts = customers.objects().length;
    const mails = box.__mail.length;
    await openPanel();
    ok(!(await seen("#mwNoCode")), "no help about codes before one is asked for");
    await click("#mwConnect");
    await says(/enter the code we emailed/, "email never confirmed: the same words as always");
    eq(box.__mail.length, mails, "but no email was sent");
    ok(await seen("#mwNoCodeAccount"), "the help under the box says what to do");
    ok(!(await seen("#mwNoCodeStore")), "for the account, not for the store's own code");
    eq(
      await page.getAttribute("#mwNoCode a", "href"),
      "https://mwakete.com/customer-login.html?tab=signup",
      "with a link to Create account",
    );
    const again = post({ action: "registerCustomer", name: "Seller", email: EMAIL, password: "Lagoon-Canoe-4821" });
    const done = post({ action: "verifyCustomerEmail", token: again.pendingToken, code: code("CustomerCodes") });
    eq(
      [done.ok, customers.objects()[0].EmailVerified, customers.objects().length],
      [true, "true", accounts],
      "followed on mwakete.com: the same account is confirmed, no second one",
    );
    await click("#mwConnect");
    await says(
      /enter the code we emailed/,
      "the first time, a code is emailed to link the two accounts",
    );
    await enter("000000");
    await says(/Incorrect code.*tap Connect to Mwakete again/, "a wrong code is refused");
    await click("#mwConnect");
    await says(/enter the code we emailed/, "a new code");
    await enter(code("CustomerCodes"));
    await says(
      /Connected as Test Store/,
      "the right code: connected to the store",
    );
    let socks = null;
    for (let i = 0; i < 60 && !socks; i++) {
      await page.waitForTimeout(250);
      socks = await page.evaluate(() => POSDB.get("products", "mw_p1"));
    }
    eq(
      [socks && socks.name, socks && socks.stock],
      ["Socks", 10],
      "the online products and their stock arrive",
    );

    console.log("Publish: photos go along");
    // A picture of 1600 x 1200, as from a phone.
    const picture = (colour) =>
      page.evaluate((c) => {
        const x = document.createElement("canvas");
        x.width = 1600;
        x.height = 1200;
        const g = x.getContext("2d");
        g.fillStyle = c;
        g.fillRect(0, 0, 1600, 1200);
        g.fillStyle = "#fff";
        g.fillRect(500, 300, 600, 600);
        return x.toDataURL("image/jpeg", 0.9).split(",")[1];
      }, colour);
    const file = async (colour) => ({ name: "shoe.jpg", mimeType: "image/jpeg", buffer: Buffer.from(await picture(colour), "base64") });
    const addProduct = async (name, category, photo) => {
      await click('.tab[data-view="products"]');
      await page.evaluate(
        ([n, c]) => {
          const f = document.getElementById("productForm").elements;
          f.name.value = n;
          f.price.value = "52.80";
          f.stock.value = "7";
          f.noBarcode.checked = true;
          f.category.value = c;
        },
        [name, category],
      );
      if (photo) await page.setInputFiles('#productForm [name="imageFile"]', photo);
      await page.evaluate(() => document.getElementById("productForm").requestSubmit());
      await page.waitForFunction(() => document.getElementById("productForm").elements.name.value === ""); // saved, and the form is empty again
      await page.waitForTimeout(150);
    };
    const publish = async () => {
      for (let i = 0; i < 60 && (await page.locator("#mwPublish").isDisabled()); i++) await page.waitForTimeout(200);
      await page.waitForTimeout(400);
      await click("#mwPublish");
      let t = "";
      for (let i = 0; i < 80 && !/\d+ published/.test(t); i++) {
        await page.waitForTimeout(200);
        t = await page.locator("#mwPublishStatus").textContent();
      }
      return t;
    };
    const listed = (name) => box.__sheets.Products.objects().find((p) => p.Name === name);
    const photosOf = (name) => JSON.parse((listed(name) || {}).ImagesJson || "[]");
    const width = (b64) =>
      page.evaluate(
        (d) =>
          new Promise((r) => {
            const i = new Image();
            i.onload = () => r(i.naturalWidth);
            i.onerror = () => r(0);
            i.src = "data:image/jpeg;base64," + d;
          }),
        b64,
      );
    await addProduct("Sunday Shoes", "Fashion & Beauty", await file("#803020"));
    await addProduct("Old Sandals", "Fashion & Beauty", await file("#205080"));
    await addProduct("Qwxyz Blue", "", await file("#208020"));
    // As on a till from before v78: only the small photo is there.
    await page.evaluate(async () => {
      const p = (await POSDB.all("products")).find((x) => x.name === "Old Sandals");
      await Photos.dropSharp(p.id);
    });
    let said = await publish();
    ok(/2 published/.test(said) && /2 photo\(s\) added/.test(said), "two products and their photos are online [" + said.slice(0, 60) + "]");
    ok(/1 not published\.\s+Not published: Qwxyz Blue: set its category/.test(said), "the one without a category is named, with the reason");
    eq(photosOf("Sunday Shoes").length, 1, "the listing has the photo");
    // No barcode: the till's internal SKU goes along, so both sides know the product by the same code.
    const skuHere = await page.evaluate(async () => (await POSDB.all("products")).find((p) => p.name === "Sunday Shoes").sku);
    const skuThere = box.__sheets.Variants.objects().find((v) => v.ProductId === listed("Sunday Shoes").ProductId).SKU;
    ok(/^MW-[2-9A-Z]{5}$/.test(skuHere) && skuThere === skuHere, "the same internal SKU on the till and on mwakete.com [" + skuHere + ", " + skuThere + "]");
    const sizeOf = async (name) => width(sentPhotos.filter((x) => x.productId === listed(name).ProductId).pop().imageBase64);
    eq(await sizeOf("Sunday Shoes"), 1000, "sharp: 1000 pixels wide, not the 96 of the till");
    eq(await sizeOf("Old Sandals"), 96, "an older photo goes up as small as it is");
    ok(/small and can look unsharp online: Old Sandals\./.test(said), "and the till says which one, and what to do");
    ok(
      await page.evaluate(async () => (await POSDB.all("products")).filter((p) => /Shoes|Sandals/.test(p.name)).every((p) => p.image.length < 20000)),
      "on the till the photos stay small",
    );
    const times = sentPhotos.length;
    said = await publish();
    ok(sentPhotos.length === times && /0 published/.test(said), "again: nothing is sent twice");

    // The photo of the old one is chosen again.
    await click('.tab[data-view="products"]');
    await page.evaluate(async () => {
      const p = (await POSDB.all("products")).find((x) => x.name === "Old Sandals");
      document.querySelector('[data-edit="' + p.id + '"]').click();
    });
    await page.setInputFiles('#productEditForm [name="imageFile"]', await file("#a05080"));
    await page.evaluate(() => document.getElementById("productEditForm").requestSubmit());
    await page.waitForFunction(() => document.getElementById("productEditPanel").classList.contains("hidden"));
    said = await publish();
    ok(photosOf("Old Sandals").length === 1 && (await sizeOf("Old Sandals")) === 1000, "chosen again: the sharp photo takes the place of the small one");

    // A photo that fails is not a product that fails.
    await addProduct("Beach Hat", "Fashion & Beauty", await file("#f0c020"));
    photoFails = true;
    said = await publish();
    ok(/1 published, .*1 photo\(s\) not added/.test(said) && /Online, but without the photo: Beach Hat/.test(said), "a photo that fails: the product is online, and it says so [" + said.slice(0, 90) + "]");
    photoFails = false;
    said = await publish();
    eq(photosOf("Beach Hat").length, 1, "Publish again adds it");
    ok(!/Shoppers do not see/.test(said), "all can be seen: nothing is said about it");

    // Archived, hidden or held on mwakete.com: the till still has them, shoppers do not.
    const state = (name, v) => {
      const sheet = box.__sheets.Products;
      const i = sheet.objects().findIndex((p) => p.Name === name);
      sheet.getRange(i + 2, sheet.grid[0].indexOf("Status") + 1).setValue(v);
    };
    state("Beach Hat", "archived");
    state("Old Sandals", "hidden");
    state("Sunday Shoes", "review");
    said = await publish();
    ok(
      /Shoppers do not see these 3: /.test(said) && /Beach Hat \(archived\)/.test(said) && /Old Sandals \(hidden\)/.test(said) && /Sunday Shoes \(being checked by Mwakete\)/.test(said),
      "three that shoppers do not see: named, with the reason [" + said.slice(-190) + "]",
    );
    ok(/1 already online/.test(said), "and they are not counted as online");
    for (const n of ["Beach Hat", "Old Sandals", "Sunday Shoes"]) state(n, "active");

    console.log("The section stays tidy");
    await openPanel();
    for (const w of [1200, 360]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.waitForTimeout(150);
      const look = await page.evaluate(() => {
        const panel = document.getElementById("mwaketePanel");
        const box = (id) => document.getElementById(id).getBoundingClientRect();
        const buttons = [...panel.querySelectorAll("button")].filter((b) => b.checkVisibility());
        const rows = [...panel.querySelectorAll(".mw-list > li")].filter((l) => l.checkVisibility()).map((l) => l.getBoundingClientRect());
        return {
          names: buttons.map((b) => b.textContent.trim()),
          tight: rows.slice(1).some((r, i) => r.top < rows[i].bottom),
          below: box("mwPublishStatus").top >= box("mwPublish").bottom,
          wide: box("mwPublishStatus").width / box("mwPublishRow").width,
          over: panel.scrollWidth > panel.clientWidth,
        };
      });
      ok(new Set(look.names).size === look.names.length && !look.names.includes("Connect to Mwakete"), w + " px: every button once, no Connect while connected [" + look.names.join(", ") + "]");
      ok(!look.tight && look.below && look.wide > 0.98 && !look.over, w + " px: the message has its own line under the button");
    }
    await page.setViewportSize({ width: 1280, height: 720 });

    console.log("The four buttons under the last product");
    {
      const box2 = async (id, on) => {
        await page.evaluate(([i, o]) => {
          const b = document.getElementById(i);
          if (b.checked !== o) {
            b.checked = o;
            b.dispatchEvent(new Event("change", { bubbles: true }));
          }
        }, [id, on]);
        await page.waitForTimeout(200);
      };
      const there = () => page.evaluate(() => [...document.querySelectorAll("[data-mw-action]")].filter((b) => b.checkVisibility()).map((b) => b.dataset.mwAction).join(" "));
      const until = async (f) => { for (let i = 0; i < 75 && !(await f()); i++) await page.waitForTimeout(200); };
      const said = () => page.locator("#mwActionSaid").textContent();
      await click('.tab[data-view="products"]');
      eq(await there(), "", "both boxes ticked: none");
      await box2("mwAutoAdd", false);
      eq(await there(), "seed import sync", "no longer adding by itself: the imports and sync come");
      await box2("mwAutoPublish", false);
      eq(await there(), "seed import publish sync", "both unticked: all four");
      for (const w of [1200, 360]) {
        await page.setViewportSize({ width: w, height: 800 });
        await page.waitForTimeout(150);
        const g = await page.evaluate(() => {
          const r = (e) => e.getBoundingClientRect();
          const a = document.getElementById("mwActions");
          document.querySelector('[data-mw-action="publish"]').click();
          const c = document.querySelector("#mwActionPanel .modal-card"), x = document.getElementById("mwActionClose");
          const out = {
            below: r(a).top >= r(document.getElementById("productTable")).bottom,
            round: getComputedStyle(x).borderRadius === "50%" && r(x).width === r(x).height && r(x).width >= 40,
            corner: r(c).right - r(x).right < 16 && r(x).top - r(c).top < 16,
            clear: r(document.getElementById("mwActionTitle")).right <= r(x).left,
            fits: r(c).left >= 0 && r(c).right <= innerWidth && document.documentElement.scrollWidth <= innerWidth,
          };
          return out;
        });
        ok(Object.values(g).every(Boolean), w + " px: under the last product; the popup has its x in a circle at the top right " + JSON.stringify(g));
        const sent = box.__sheets.Products.objects().length;
        ok(/where customers can see and order them/.test(await page.locator("#mwActionText").textContent()) && (await said()) === "" && box.__sheets.Products.objects().length === sent, w + " px: it says what it does, and has done nothing yet");
        if (w === 1200) await page.keyboard.press("Escape");
        else await page.locator("#mwActionClose").click();
        ok(!(await page.locator("#mwActionPanel").isVisible()), w + " px: closed");
      }
      await page.setViewportSize({ width: 1280, height: 720 });
      const go = async (id) => { await page.locator('[data-mw-action="' + id + '"]').click(); await page.locator("#mwActionStart").click(); };
      await go("publish");
      await until(async () => /\d+ published/.test(await said()));
      ok(/\d+ published/.test(await said()) && (await said()) === (await page.locator("#mwPublishStatus").textContent()), "Publish: Start does it, and the answer is in the popup");
      await page.locator("#mwActionClose").click();
      await go("sync");
      await until(async () => /In step with Mwakete/.test(await said()));
      ok(/In step with Mwakete/.test(await said()), "Sync");
      await page.locator("#mwActionClose").click();
      // One more online, with a code, that this till does not have.
      box.appendRowFromObject(box.getSheet("Products"), { ProductId: "p_new", OwnerId: "own_t", StoreSlug: "test", Name: "Rain Coat", Category: "fashion", ListingType: "product", Status: "active" });
      box.appendRowFromObject(box.getSheet("Variants"), { VariantId: "v_new", ProductId: "p_new", OwnerId: "own_t", Label: "Standard", Price: 30, SKU: "RAIN1", StockQty: 4, Status: "active" });
      const has = (n) => page.evaluate(async (x) => (await POSDB.all("products")).some((p) => p.name === x), n);
      await go("seed");
      await page.waitForSelector("#mwActionYes:visible");
      ok(/Rain Coat/.test(await said()) && !(await has("Rain Coat")), "Import: the list first, nothing saved");
      await page.locator("#mwActionNo").click();
      await until(async () => /cancelled/i.test(await said()));
      ok(!(await has("Rain Coat")) && (await page.locator("#mwActionStart").isVisible()), "Cancel: nothing changed, and it can start again");
      await page.locator("#mwActionStart").click();
      await page.waitForSelector("#mwActionYes:visible");
      await page.locator("#mwActionYes").click();
      await until(() => has("Rain Coat"));
      ok(await has("Rain Coat"), "Import these products: it is on the till");
      await page.locator("#mwActionClose").click();
      box.appendRowFromObject(box.getSheet("Products"), { ProductId: "p_new2", OwnerId: "own_t", StoreSlug: "test", Name: "Sun Hat", Category: "fashion", ListingType: "product", Status: "active" });
      box.appendRowFromObject(box.getSheet("Variants"), { VariantId: "v_new2", ProductId: "p_new2", OwnerId: "own_t", Label: "Standard", Price: 9, SKU: "", StockQty: 4, Status: "active" });
      await go("import");
      await until(async () => /added/.test(await said()));
      ok(/1 added/.test(await said()) && (await has("Sun Hat")), "The whole catalogue: also one without a code [" + (await said()) + "]");
      await page.locator("#mwActionClose").click();
      await box2("mwAutoAdd", true);
      eq(await there(), "publish sync", "ticked again: the imports go");
      await box2("mwAutoPublish", true);
      eq(await there(), "", "both ticked: all gone");
      // As it was, for what follows.
      for (const [p, v] of [["p_new", "v_new"], ["p_new2", "v_new2"]]) {
        for (const [tab, id, col] of [["Products", p, "ProductId"], ["Variants", v, "VariantId"]]) {
          const sh = box.__sheets[tab];
          sh.getRange(sh.objects().findIndex((r) => r[col] === id) + 2, sh.grid[0].indexOf("Status") + 1).setValue("deleted");
        }
      }
      await page.evaluate(async () => { for (const p of await POSDB.all("products")) if (["Rain Coat", "Sun Hat"].includes(p.name)) await POSDB.remove("products", p.id); });
    }

    console.log("New products go online by themselves: one with a Kiribati name does not stop the others");
    {
      const add = (name) => page.evaluate((n) => POSDB.put("products", { id: "new-" + n, name: n, price: 4, stock: 2, category: "Fashion", taxRate: 0, mwaketeNew: true }), name);
      const state = () => page.locator("#mwAutoState").textContent();
      const isOn = (n) => box.__sheets.Products.objects().some((p) => p.Name === n);
      const run = async (f) => { for (let i = 0; i < 30 && !(await f()); i++) { await page.evaluate(() => MwaketeUI.publishNew()); await page.waitForTimeout(200); } };
      await add("Kabae"); await add("Wool scarf");
      await run(() => isOn("Wool scarf"));
      ok(isOn("Wool scarf") && !isOn("Kabae"), "the English name is online, the Kiribati one is not");
      await run(async () => /Kabae/.test(await state()));
      ok(/Not put online yet: .*Kabae: Please use an English name/.test(await state()), "and the till says why [" + (await state()) + "]");
      await page.evaluate(() => POSDB.update("products", "new-Kabae", (p) => ({ ...p, name: "Belt (kabae)" })));
      await run(() => isOn("Belt (kabae)"));
      ok(isOn("Belt (kabae)") && !/English name/.test(await state()), "renamed on the till: online too");
      for (const n of ["Wool scarf", "Belt (kabae)"]) {
        const sh = box.__sheets.Products;
        const id = sh.objects().find((p) => p.Name === n).ProductId;
        for (const t of ["Products", "Variants"]) {
          const s = box.__sheets[t];
          s.getRange(s.objects().findIndex((r) => r.ProductId === id) + 2, s.grid[0].indexOf("Status") + 1).setValue("deleted");
        }
      }
      await page.evaluate(async () => { for (const p of await POSDB.all("products")) if (p.id.startsWith("new-")) await POSDB.remove("products", p.id); });
    }

    console.log("Categories to check: corrected online, asked on the till");
    {
      const row = (n) => box.__sheets.Products.objects().find((p) => p.Name === n);
      const local = (n) => page.evaluate(async (x) => (await POSDB.all("products")).find((p) => p.name === x).category, n);
      const sync = async (f) => { for (let i = 0; i < 40 && !(await f()); i++) { await page.evaluate(() => StockLink.round().catch(() => {})); await page.waitForTimeout(150); } };
      const ask = (n) => JSON.parse(row(n).CategoryAsk || "null");
      const line = () => page.evaluate(() => { const b = document.getElementById("catAsk"); return b.classList.contains("hidden") ? "" : document.getElementById("catAskOpen").textContent; });
      const later = (n) => {
        const s = box.__sheets.Products, a = { ...ask(n), nextAt: Date.now() - 1 };
        s.getRange(s.objects().findIndex((p) => p.Name === n) + 2, s.grid[0].indexOf("CategoryAsk") + 1).setValue(JSON.stringify(a));
      };
      for (const [n, c] of [["Fishing line", "Home & Living"], ["Propeller", "Home & Living"], ["Rubber boots", "Fashion & Beauty"]])
        await page.evaluate(([name, category]) => POSDB.put("products", { id: "cat-" + name.replace(/ /g, ""), name, category, price: 4, stock: 2, taxRate: 0, mwaketeNew: true, updatedAt: 1 }), [n, c]);
      await page.evaluate(() => MwaketeUI.publishNew());
      await sync(async () => (await line()) !== "");
      eq([row("Fishing line").Category, row("Fishing line").SubcategoryId], ["fishing", "fishing-lines-hooks"], "online: corrected, with its subcategory");
      eq([row("Rubber boots").Category, row("Rubber boots").SubcategoryId], ["fashion", "fashion-shoes"], "a fitting one only gets its subcategory");
      eq([row("Propeller").Category, await local("Fishing line")], ["home", "Home & Living"], "in doubt it stays online; and the till keeps its own word until the shop says yes");
      eq(await line(), "2 categories to check", "one line above the products");
      await click('.tab[data-view="products"]');
      await page.click("#catAskOpen");
      await page.waitForSelector("#catAskList li");
      const text = () => page.locator("#catAskList").innerText();
      ok(/Fishing line: better under Fishing & Marine\?/.test(await text()) && /Change all 2/.test(await text()), "both are named, and there is Change all");
      for (const w of [1280, 820, 390, 320]) {
        await page.setViewportSize({ width: w, height: 800 });
        const g = await page.evaluate(() => { const b = document.getElementById("catAsk").getBoundingClientRect(); return [...document.querySelectorAll("#catAsk button")].every((x) => { const r = x.getBoundingClientRect(); return r.left >= b.left && r.right <= b.right && r.height >= 44 && x.scrollWidth <= x.clientWidth + 1; }) && document.documentElement.scrollWidth <= innerWidth; });
        ok(g, w + " px: every button fits, 44 px high");
        if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/cat-" + w + ".png" });
      }
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.evaluate(() => StaffRights.use("cashier")); await page.evaluate(() => CategoryAsk.render());
      ok(/Fishing line/.test(await text()) && /Tell the owner or a manager/.test(await text()) && !(await page.locator("#catAskList button").count()), "a cashier sees it, without buttons");
      await page.evaluate(() => StaffRights.use("owner")); await page.evaluate(() => CategoryAsk.render());

      const reasons = [/^Now under|Now under Home/, /Shoppers who want this open Fishing & Marine first/, /On mwakete\.com it is already under Fishing & Marine/, /We won't ask again/];
      for (let i = 0; i < 4; i++) {
        if (i) { later("Fishing line"); await sync(async () => /Fishing line/.test(await text())); }
        ok(reasons[i].test(await page.locator("#catAskList li", { hasText: "Fishing line" }).innerText()), "time " + (i + 1) + ": its own reason");
        await page.locator('#catAskList button[aria-label="Keep mine: Fishing line"]').click();
        await sync(() => ask("Fishing line").no === i + 1);
      }
      eq([ask("Fishing line").no, row("Fishing line").Category, await local("Fishing line")], [4, "fishing", "Home & Living"], "after four times no: never again, online stays corrected, the till keeps its own");
      later("Fishing line"); await sync(async () => false).catch(() => {});
      eq(await line(), "1 category to check", "and it does not come back");

      // No internet: the answer waits.
      await page.evaluate(() => { window.__ask = window.fetch; window.fetch = () => Promise.reject(new Error("offline")); });
      await page.locator('#catAskList button[aria-label="Change it: Propeller"]').click();
      await page.waitForTimeout(300);
      eq([await local("Propeller"), await line(), row("Propeller").Category], ["Fishing & Marine", "", "home"], "Change it without internet: changed here, waiting for the store");
      await page.evaluate(() => { window.fetch = window.__ask; });
      await sync(() => row("Propeller").Category === "fishing");
      await sync(async () => !(await page.evaluate(() => POSDB.get("settings", "categoryAnswers"))));
      eq([row("Propeller").Category, row("Propeller").SubcategoryId, await local("Propeller"), row("Propeller").CategoryAsk], ["fishing", "fishing-engines", "Fishing & Marine", ""], "with internet: online too, and nothing is left to send");
      for (const n of ["Fishing line", "Propeller", "Rubber boots"]) {
        const id = row(n).ProductId;
        for (const tab of ["Products", "Variants"]) { const s = box.__sheets[tab]; s.getRange(s.objects().findIndex((r) => r.ProductId === id) + 2, s.grid[0].indexOf("Status") + 1).setValue("deleted"); }
      }
      await page.evaluate(async () => { for (const p of await POSDB.all("products")) if (p.id.startsWith("cat-")) await POSDB.remove("products", p.id); });
    }

    console.log("Archived on the till: mwakete.com too?");
    page.removeAllListeners("dialog");
    let dialogs = [];
    let yes = true;
    page.on("dialog", (d) => {
      dialogs.push(d.type() + ": " + d.message());
      if (/on mwakete\.com too\?/.test(d.message()) && !yes) d.dismiss();
      else d.accept();
    });
    const online = (name) => listed(name).Status;
    const shoppers = (name) =>
      JSON.parse(box.doGet({ parameter: { action: "listProducts", storeSlug: "test" } }).s).products.some((p) => p.name === name);
    const idOf = (name) => page.evaluate(async (n) => (await POSDB.all("products")).find((x) => x.name === n).id, name);
    const settle = async (f) => {
      for (let i = 0; i < 40 && !(await f()); i++) await page.waitForTimeout(100);
    };
    const setArchived = async (name, on) => {
      dialogs = [];
      await click('.tab[data-view="products"]');
      const id = await idOf(name);
      // An archived product is not in the usual list.
      await page.evaluate(async ([i, o]) => {
        const s = document.getElementById("prodFilterAvail");
        s.value = o ? "" : "archived";
        s.dispatchEvent(new Event("input", { bubbles: true }));
        document.querySelector('[data-edit="' + i + '"]').click();
        document.getElementById("productEditForm").elements.archived.checked = o;
        document.getElementById("productEditForm").requestSubmit();
      }, [id, on]);
      await page.waitForFunction(() => document.getElementById("productEditPanel").classList.contains("hidden"));
      await page.waitForTimeout(500);
    };
    const row = JSON.stringify(box.__sheets.Variants.objects().find((v) => v.ProductId === listed("Beach Hat").ProductId));

    yes = false;
    await setArchived("Beach Hat", true);
    ok(dialogs.length === 1 && /Stop selling Beach Hat on mwakete\.com too\?/.test(dialogs[0]), "it asks, by name");
    ok(online("Beach Hat") === "active" && shoppers("Beach Hat"), "Cancel: shoppers still see it");
    await setArchived("Beach Hat", false);
    eq(dialogs, [], "back on the till, and on sale online: nothing to say");

    yes = true;
    await setArchived("Beach Hat", true);
    await settle(() => online("Beach Hat") === "archived");
    ok(online("Beach Hat") === "archived" && !shoppers("Beach Hat"), "OK: archived online, shoppers no longer see it");
    eq(JSON.stringify(box.__sheets.Variants.objects().find((v) => v.ProductId === listed("Beach Hat").ProductId)), row, "its price and stock online are untouched");
    ok(online("Old Sandals") === "active" && online("Sunday Shoes") === "active", "and nothing else is archived");
    await setArchived("Beach Hat", false);
    await settle(() => dialogs.length);
    ok(/Beach Hat is still archived on mwakete\.com.*Unarchive/.test(dialogs[0] || ""), "back on the till: it says that online it is still archived");

    dialogs = [];
    await setArchived("Qwxyz Blue", true);
    eq(dialogs, [], "a product that is not online: no question");

    // Two at once.
    dialogs = [];
    await page.evaluate(async () => {
      const s = document.getElementById("prodFilterAvail");
      s.value = "";
      s.dispatchEvent(new Event("input", { bubbles: true }));
      for (const p of await POSDB.all("products"))
        if (["Old Sandals", "Sunday Shoes"].includes(p.name)) document.querySelector('[data-sel="' + p.id + '"]').click();
      document.getElementById("bulkType").value = "archive";
      document.getElementById("bulkApply").click();
    });
    await settle(() => online("Old Sandals") === "archived" && online("Sunday Shoes") === "archived");
    ok(online("Old Sandals") === "archived" && online("Sunday Shoes") === "archived", "several at once: one question, both archived");
    eq(dialogs.filter((a) => /these 2 products/.test(a)).length, 1, "with their number");

    // Another kind of the same listing is still sold on this till.
    dialogs = [];
    state("Sunday Shoes", "active");
    await page.evaluate(async (pid) => {
      await POSDB.put("products", { id: "kind_s", name: "Shoes S", price: 5, stock: 1, mwaketeProductId: pid, mwaketeVariantId: "v_s" });
      await POSDB.put("products", { id: "kind_l", name: "Shoes L", price: 5, stock: 1, mwaketeProductId: pid, mwaketeVariantId: "v_l" });
      const all = await POSDB.all("products");
      const s = all.find((p) => p.id === "kind_s");
      await OnlineArchive.changed([s], [{ ...s, archived: true }]);
      await POSDB.remove("products", "kind_s");
      await POSDB.remove("products", "kind_l");
    }, listed("Sunday Shoes").ProductId);
    ok(!dialogs.length && online("Sunday Shoes") === "active", "another kind still sold here: the listing stays, no question");

    // Removed for good.
    dialogs = [];
    state("Old Sandals", "active");
    await setArchived("Old Sandals", false);
    dialogs = [];
    await page.evaluate((i) => {
      const s = document.getElementById("prodFilterAvail");
      s.value = "";
      s.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector('[data-delete="' + i + '"]').click();
    }, await idOf("Old Sandals"));
    await settle(() => online("Old Sandals") === "archived");
    ok(online("Old Sandals") === "archived" && dialogs.some((a) => /Stop selling Old Sandals/.test(a)), "removed from the till: it asks too");

    // The till is not connected.
    await click('.tab[data-view="setup"]').catch(() => {});
    console.log("Orders and messages of the store, on every screen");
    {
      const until = async (f) => { for (let k = 0; k < 75 && !(await f()); k++) await page.waitForTimeout(200); };
      const tab = (n, rows) => { const t = box.SpreadsheetApp.getActive().getSheetByName(n) || box.SpreadsheetApp.getActive().insertSheet(n); if (!t.grid.length) t.grid = [rows[0]]; for (const r of rows.slice(1)) t.grid.push(t.grid[0].map((h) => r[rows[0].indexOf(h)] ?? "")); };
      const own = box.__sheets.Owners.objects().find((o) => o.StoreSlug === "test").OwnerId;
      tab("Orders", [["OrderId", "OwnerId", "StoreSlug", "CustomerName", "CustomerPhone", "Status", "CreatedAt"], ...Array.from({ length: 120 }, (_, k) => ["w" + k, own, "test", "Buyername", "73000001", "Paid", "2026-12-31"])]);
      tab("Conversations", [["ConversationId", "OwnerId", "CustomerId", "Status", "UnreadByVendor", "LastMessageAt", "CreatedAt"], ["k1", own, "x", "open", "true", "", ""], ["k2", own, "y", "open", "true", "", ""], ["k3", own, "z", "open", "true", "", ""]]);
      Object.keys(box.__cache).forEach((k) => delete box.__cache[k]);
      const shown = (id) => page.locator(id).innerText();
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await until(async () => (await shown("#mwOrdersCount")) === "99+");
      eq([await shown("#mwOrdersCount"), await shown("#mwMessagesCount")], ["99+", "3"], "120 orders: 99+; 3 unread chats: 3");
      eq(await page.locator("#onlineOrdersOpen").getAttribute("aria-label"), "Online orders 99+. 120 online orders waiting.", "a screen reader hears the real number");
      for (const w of [1200, 390, 320]) {
        await page.setViewportSize({ width: w, height: 800 });
        await page.waitForTimeout(150);
        const g = await page.evaluate(() => {
          const r = (q) => document.querySelector(q).getBoundingClientRect();
          const a = r("#onlineOrdersOpen"), n = r("#mwOrdersCount"), e = r(".welcome .eyebrow"), h = r("#pageHeading");
          return { big: a.width >= 44 && a.height >= 44, corner: n.right > a.right && n.top < a.top && n.left > a.left, above: a.bottom <= h.top + 1, near: a.top < e.bottom + 60, fits: document.documentElement.scrollWidth <= innerWidth };
        });
        ok(Object.values(g).every(Boolean), w + " px: beside the line, number at the top right corner, everything fits " + JSON.stringify(g));
        if (process.env.SHOTS) await page.screenshot({ path: require("node:path").join(process.env.SHOTS, "inbox-" + w + ".png") });
      }
      await page.setViewportSize({ width: 1280, height: 720 });
      for (const v of ["products", "sales", "setup", "sale"]) {
        await click('.tab[data-view="' + v + '"]');
        ok(await page.locator("#mwInbox").isVisible(), "seen on the " + v + " screen");
      }
      await click("#onlineOrdersOpen");
      await until(async () => /store account/.test(await page.locator("#onlineOrdersNote").innerText()));
      ok(/120 online orders waiting\. This till is connected with your store account/.test(await page.locator("#onlineOrdersNote").innerText()) && !/Buyername/.test(await page.content()), "tapped: no buyer here, it says where the list is");
      eq(await page.locator("#onlineOrdersPanel a.primary").getAttribute("href"), "https://mwakete.com/owner/orders.html", "with a button to Orders on mwakete.com");
      await click("#onlineOrdersClose");
      await click('.tab[data-view="setup"]');
    }
    await click("#mwDisconnect");
    for (let k = 0; k < 40 && (await page.locator("#mwInbox").isVisible()); k++) await page.waitForTimeout(100);
    ok(!(await page.locator("#mwInbox").isVisible()), "disconnected: the icons are gone");
    await page.waitForTimeout(300);
    ok(await page.evaluate(() => { document.getElementById("mwAutoAdd").checked = false; MwaketeActions.show(); const h = document.getElementById("mwActions").classList.contains("hidden"); document.getElementById("mwAutoAdd").checked = true; return h; }), "disconnected: no buttons under the products, whatever the boxes say");
    state("Beach Hat", "active");
    await setArchived("Beach Hat", true);
    ok(/^alert: Beach Hat may still be for sale on mwakete\.com.*not connected/.test(dialogs[0] || "") && online("Beach Hat") === "active", "not connected: it says that shoppers can still order [" + (dialogs[0] || "") + "]");

    console.log("After a restart");
    await page.reload();
    await page.waitForTimeout(600);
    await signedIn();
    await click("#mwConnect");
    await says(/Connected as Test Store/, "connected again, without a code");

    console.log("A store with two-step sign-in");
    box.__sheets.Owners.getRange(
      2,
      box.__sheets.Owners.grid[0].indexOf("TwoFAEnabled") + 1,
    ).setValue("true");
    await click("#mwDisconnect");
    await page.waitForTimeout(300);
    await click("#mwConnect");
    await says(/one-time code/, "the store's own code is asked for");
    await openPanel();
    ok(
      (await seen("#mwNoCodeStore")) && !(await seen("#mwNoCodeAccount")),
      "with its own help",
    );
    await enter(code("TwoFACodes"));
    await says(/Connected as Test Store/, "and connects");

    console.log("Somebody without a store");
    box.__sheets.Owners.getRange(
      2,
      box.__sheets.Owners.grid[0].indexOf("CustomerId") + 1,
    ).setValue("cus_other");
    await click("#mwDisconnect");
    await page.waitForTimeout(300);
    await click("#mwConnect");
    await says(/no store yet/, "is told to create one first");

    const kept = await page.evaluate(async () =>
      JSON.stringify([await POSDB.all("settings"), { ...localStorage }]),
    );
    ok(
      !kept.includes(idToken) && !/ownerToken|customerToken/.test(kept),
      "no sign-in is kept on the till",
    );
    eq(errors, [], "no errors on the page");
    console.log(`\n${passed} checks passed`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error("\nFAILED: " + e.message);
  process.exit(1);
});
