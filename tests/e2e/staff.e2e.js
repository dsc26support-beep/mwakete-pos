/* Browser test: what each staff role can see and do on a till (js/staff-rights.js). The till is started without internet,
 * so it works from the role it had last time; that must never open more than that role may do.
 * With real sign-ins and the real rules: tests/e2e/firebase-cloud.e2e.js.
 * Not part of `npm test`: NODE_PATH=$(npm root -g) node tests/e2e/staff.e2e.js */
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { RIGHTS } = require("../../js/staff-rights.js");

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

// control -> [page, the right it needs]
const CONTROLS = {
  "#productForm": ["products", "catalogue"],
  "[data-edit]": ["products", "catalogue"],
  "[data-ask-remove]": ["products", "catalogue"],
  "#bulkApply": ["products", "catalogue"],
  "#priceListForm": ["pricelists", "catalogue"],
  "#poForm": ["purchasing", "catalogue"],
  "#stockForm": ["stock", "stock"],
  "#takeApply": ["stock", "stock"],
  "#registerOpenForm": ["register", "sell"],
  "#quoteForm": ["quotes", "sell"],
  "#paymentForm": ["accounts", "sell"],
  "#customerForm": ["customers", "sell"],
  "#storePanel": ["setup", "settings"],
  "#tierPanel": ["setup", "settings"],
  "#mwaketePanel": ["setup", "settings"],
  "#taxPanel": ["setup", "settings"],
  "#advancedPanel": ["setup", "settings"],
  "#approvalForm": ["setup", "settings"],
  "#cloudReportPanel": ["reports", "report"],
};

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://localhost:" + server.address().port + "/";
  const browser = await chromium.launch();
  for (const role of Object.keys(RIGHTS)) {
    console.log(role);
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    await ctx.route(
      /gstatic\.com|googleapis\.com|mwakete\.com|script\.google/,
      (r) => r.abort(),
    );
    const page = await ctx.newPage();
    await require("../helpers/open-setup")(page);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept().catch(() => {}));
    await page.goto(url);
    await page.waitForTimeout(700);
    await page.evaluate(async (r) => {
      await TierCore.setTier(POSDB, "wholesale");
      for (const id of ["cola", "rice"])
        await POSDB.put("products", {
          id,
          name: id,
          price: 3,
          stock: 100,
          category: "Food",
          updatedAt: 1,
          cloudSyncedAt: 1,
        });
      await POSDB.put("customers", {
        id: "c1",
        name: "Trade Co",
        type: "trade",
        creditLimit: 500,
      });
      await POSDB.put("settings", {
        key: "productsAccount",
        value: "businesses/OWNER",
      });
      await POSDB.put("settings", { key: "businessName", value: "Our shop" });
      await POSDB.put("sales", {
        id: "s1",
        createdAt: Date.now(),
        currency: "AUD",
        items: [{ productId: "cola", name: "cola", unitPrice: 3, quantity: 2 }],
        total: 6,
        paymentMethod: "cash",
        paymentVerified: true,
        syncStatus: "synced",
      });
      if (r !== "owner")
        await POSDB.put("settings", {
          key: "cloudBusiness",
          value: { uid: "ME", businessId: "OWNER", role: r },
        });
    }, role);
    await page.reload();
    await page.waitForTimeout(1200);
    const open = async (v) => {
      await page.evaluate(
        (x) => document.querySelector('.tab[data-view="' + x + '"]').click(),
        v,
      );
      await page.waitForTimeout(80);
    };
    const wrong = [];
    for (const [sel, [view, right]] of Object.entries(CONTROLS)) {
      await open(view);
      const seen = await page.evaluate(
        (s) =>
          [...document.querySelectorAll(s)].some(
            (e) => e.getClientRects().length > 0,
          ),
        sel,
      );
      if (seen !== RIGHTS[role].includes(right))
        wrong.push(sel + (seen ? " can be seen" : " is missing"));
    }
    eq(wrong, [], "sees what the role may do, and nothing else");

    await open("sale");
    await page.evaluate(() => {
      document.querySelector('[data-add="cola"]').click();
      document.getElementById("checkout").click();
    });
    await page.waitForTimeout(500);
    eq(
      await page.evaluate(async () => (await POSDB.all("sales")).length),
      RIGHTS[role].includes("sell") ? 2 : 1,
      RIGHTS[role].includes("sell") ? "can sell" : "cannot sell",
    );

    if (role === "manager" || role === "inventory") {
      await page.evaluate(() => {
        document.getElementById("receiptPanel").classList.add("hidden");
        document.querySelector('[data-view="products"]').click();
        const b = document.createElement("button");
        b.dataset.delete = "rice";
        document.getElementById("productTable").append(b);
        b.click();
      });
      await page.waitForTimeout(400);
      const rice = await page.evaluate(() => POSDB.get("products", "rice"));
      eq(
        [!!rice, rice && rice.archived, rice && rice.updatedAt > 1],
        [true, true, true],
        "Remove archives the product, so the other tills hear of it",
      );
    }

    if (role === "auditor") {
      // Everything that can be pressed, on every page and in every window; then the shop's data must be as before.
      const data = () =>
        page.evaluate(async () => {
          const out = {};
          for (const s of [
            "products",
            "sales",
            "refunds",
            "stockMoves",
            "registers",
            "quotes",
            "purchaseOrders",
            "suppliers",
            "payments",
            "customers",
          ])
            out[s] = await POSDB.all(s);
          const keep = [
            "businessName",
            "tier",
            "taxRate",
            "taxNumber",
            "payMethods",
            "stockGuard",
            "cashRounding",
            "priceLists",
            "approvalPin",
            "approvalLimits",
            "brandLink",
            "stockLink",
            "productTombstones",
            "heldSales",
          ];
          out.settings = (await POSDB.all("settings")).filter((x) =>
            keep.includes(x.key),
          );
          return JSON.stringify(out);
        });
      const before = await data();
      const pressed = await page.evaluate(async () => {
        let n = 0;
        const fill = (root) => {
          for (const i of root.querySelectorAll("input,textarea"))
            if (!["checkbox", "radio", "file", "hidden"].includes(i.type))
              i.value =
                i.type === "number"
                  ? "3"
                  : i.type === "date"
                    ? "2026-12-30"
                    : "x";
        };
        const skip =
          "#cloudLeave,#cloudSignOut,#lockNow,.tab,[data-view],[data-nav],[download]";
        const views = [...document.querySelectorAll(".tab[data-view]")].map(
          (t) => t.dataset.view,
        );
        for (const v of views) {
          document.querySelector('.tab[data-view="' + v + '"]').click();
          await new Promise((r) => setTimeout(r, 60));
          const area = document.getElementById("view-" + v);
          fill(area);
          // Also what is hidden: a keyboard, an old page or a script must not get further than a finger.
          for (const b of [...area.querySelectorAll("button")])
            if (!b.matches(skip) && !b.closest("#cloudForm,#lockForm")) {
              b.click();
              n++;
            }
          for (const f of [...area.querySelectorAll("form")])
            if (!f.matches("#cloudForm,#joinForm,#pinForm")) {
              f.requestSubmit();
              n++;
            }
          await new Promise((r) => setTimeout(r, 60));
        }
        for (const m of document.querySelectorAll(".modal:not(#lockScreen,#approvePanel,#mailPanel)")) {
          m.classList.remove("hidden");
          fill(m);
          for (const b of [...m.querySelectorAll("button")])
            if (!b.matches(skip)) {
              b.click();
              n++;
            }
          for (const f of [...m.querySelectorAll("form")]) {
            f.requestSubmit();
            n++;
          }
          m.classList.add("hidden");
        }
        await new Promise((r) => setTimeout(r, 1200));
        return n;
      });
      assert.ok(pressed > 100, "pressed " + pressed);
      eq(
        await data(),
        before,
        "pressed every button (" +
          pressed +
          "): nothing in the shop's data changed",
      );
    }
    eq(errors, [], "no page errors");
    await ctx.close();
  }
  console.log("\n" + passed + " checks passed");
  await browser.close();
  server.close();
})().catch((e) => {
  console.error("\nFAILED: " + e.message);
  process.exit(1);
});
