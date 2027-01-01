/* Browser test: barcode labels (js/labels.js). Who sees them, the window, internal codes, and that the printed labels are
 * read back by the till's own barcode reader and sell the right thing.
 * Not part of `npm test`: NODE_PATH=$(npm root -g) node tests/e2e/labels.e2e.js */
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
  ".wasm": "application/wasm",
  ".webmanifest": "application/json",
};
// The same security rules as the live site: the page size and the bar widths are styles made by the page.
const csp = JSON.parse(
  fs.readFileSync(path.join(root, "firebase.json"), "utf8"),
)
  .hosting.headers.flatMap((h) => h.headers)
  .find((h) => /^content-security-policy$/i.test(h.key)).value;
const server = http.createServer((req, res) => {
  let p = req.url.split("?")[0];
  if (p === "/") p = "/index.html";
  fs.readFile(path.join(root, p), (e, d) => {
    res.writeHead(e ? 404 : 200, {
      "content-type": types[path.extname(p)] || "text/plain",
      "content-security-policy": csp.replace(/upgrade-insecure-requests;?/, ""),
    });
    res.end(e ? "" : d);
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
const shots = process.env.SHOTS;

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://localhost:" + server.address().port + "/";
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 390, height: 780 },
  });
  await ctx.route(
    /gstatic\.com|googleapis\.com|mwakete\.com|script\.google/,
    (r) => r.abort(),
  );
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (
      /Content Security Policy/.test(m.text()) &&
      !/gstatic|googleapis|marketplace-categories/.test(m.text())
    )
      errors.push(m.text());
  });
  await page.addInitScript(() => {
    window.__prints = 0;
    window.print = () => window.__prints++;
  });
  await page.goto(url);
  await page.waitForTimeout(900);

  const tier = (t) =>
    page.evaluate(async (x) => {
      await TierCore.setTier(POSDB, x);
      await TierUI.apply();
    }, t);
  await page.evaluate(async () => {
    const put = (p) => POSDB.put("products", { stock: 50, updatedAt: 1, ...p });
    await put({
      id: "p1",
      name: "Breakfast tea 100 bags",
      price: 4.5,
      sku: "9300675024235",
      packs: [{ id: "pack1", name: "Carton", units: 24 }],
    });
    await put({
      id: "p2",
      name: "Local mat, large",
      price: 25,
      sku: "MW-7K4P2",
    });
    await put({ id: "p3", name: "Old product", price: 1.2, unit: "kg" });
    await POSDB.put("settings", { key: "businessName", value: "Corner Shop" });
    await refresh();
  });

  console.log("Wholesale only");
  await page.evaluate(() =>
    document.querySelector('.tab[data-view="products"]').click(),
  );
  for (const [t, on] of [
    ["counter", false],
    ["retail", false],
    ["wholesale", true],
  ]) {
    await tier(t);
    eq(
      await page.isVisible("#labelsOpen"),
      on,
      t + (on ? ": the button is there" : ": no button"),
    );
  }

  console.log("The window");
  const text = (s) => page.locator(s).innerText();
  await page.click("#labelsOpen");
  ok(
    /Tick the products/.test(await text("#toast")),
    "nothing ticked: it says what to do",
  );
  for (const id of ["p1", "p2", "p3"]) await page.check(`[data-sel="${id}"]`);
  await page.click("#labelsOpen");
  await page.waitForSelector("#labelPanel:not(.hidden)");
  const rows = (await page.locator(".label-row span").allInnerTexts()).map(
    (s) => s.replace(/\s+/g, " "),
  );
  eq(
    rows,
    [
      "Breakfast tea 100 bags 9300675024235",
      "Breakfast tea 100 bags Carton × 24 · No code yet",
      "Local mat, large MW-7K4P2",
      "Old product per kg · No code yet",
    ],
    "a line for each product and for the carton",
  );
  const qty = (i) => page.locator(`[data-label-qty="${i}"]`);
  eq(
    await page
      .locator("[data-label-qty]")
      .evaluateAll((x) => x.map((e) => e.value)),
    ["1", "0", "1", "1"],
    "one each, none of the carton",
  );
  await page.fill("#labelAll", "3");
  eq(
    await page
      .locator("[data-label-qty]")
      .evaluateAll((x) => x.map((e) => e.value)),
    ["3", "0", "3", "3"],
    "the same number for all, not for cartons",
  );
  await qty(1).fill("2");
  eq(
    await text("#labelStatus"),
    "2 of these have no code yet.",
    "it says that two have no code",
  );
  ok(
    await page.locator("#labelPrint").isDisabled(),
    "and does not print them like that",
  );
  await page.click("#labelCodes");
  await page.waitForFunction(
    () => !document.getElementById("labelPrint").disabled,
  );
  const now = await page.evaluate(() => POSDB.all("products"));
  const by = (id) => now.find((p) => p.id === id);
  const carton = by("p1").packs[0].sku;
  ok(
    /^MW-\w{5}$/.test(by("p3").sku) &&
      /^MW-\w{5}$/.test(carton) &&
      carton !== by("p3").sku,
    `one tap gives both an internal code [${by("p3").sku}, ${carton}]`,
  );
  eq(
    [by("p1").sku, by("p2").sku, by("p1").stock, by("p3").price],
    ["9300675024235", "MW-7K4P2", 50, 1.2],
    "nothing else of the products changed",
  );
  eq(
    await text("#labelStatus"),
    "11 labels, 1 sheet",
    "the numbers stay, and it counts the sheets",
  );
  await page.fill("#labelFirst", "20");
  eq(
    await text("#labelStatus"),
    "11 labels, 2 sheets",
    "a sheet that was used before",
  );
  for (const w of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width: w, height: 780 });
    ok(
      await page.evaluate(() => {
        const c = document.querySelector("#labelPanel .modal-card");
        return (
          c.scrollWidth <= c.clientWidth + 1 &&
          document.documentElement.scrollWidth <= innerWidth
        );
      }),
      "it fits at " + w,
    );
    if (shots && w === 390)
      await page
        .locator("#labelPanel .modal-card")
        .screenshot({ path: path.join(shots, "labels-390.png") });
  }

  console.log("On paper");
  const mm = (n) => (n * 96) / 25.4;
  /* Prints, and reads every label on the page with the reader that the camera uses, at the sharpness of a label printer. */
  async function printed(paper, first = "1") {
    await page.selectOption("#labelPaper", paper);
    if (paper === "a4") await page.fill("#labelFirst", first);
    await page.click("#labelPrint");
    await page.waitForFunction(() =>
      document.body.classList.contains("print-labels"),
    );
    await page.emulateMedia({ media: "print" });
    const pdf = await page.pdf({ preferCSSPageSize: true });
    const s = pdf.toString("latin1");
    const out = {
      pages: (s.match(/\/Type\s*\/Page\b/g) || []).length,
      size: s
        .match(/\/MediaBox\s*\[([^\]]+)\]/)[1]
        .trim()
        .split(/\s+/)
        .slice(2)
        .map((n) => Math.round((n / 72) * 25.4)),
      boxes: await page.locator("#labelSheet .label").evaluateAll((l) =>
        l.map((e) => {
          const r = e.getBoundingClientRect();
          return {
            x: r.x,
            y: r.y,
            w: r.width,
            h: r.height,
            text: e.innerText.replace(/\s+/g, " ").trim(),
            over: e.scrollHeight > e.clientHeight + 1,
            bars: e.querySelector("svg")?.getBoundingClientRect().height || 0,
          };
        }),
      ),
      others: await page.evaluate(
        () =>
          [...document.body.children].filter(
            (e) =>
              e.id !== "labelSheet" && getComputedStyle(e).display !== "none",
          ).length,
      ),
    };
    return { ...out, pdf };
  }
  async function read(png) {
    return page.evaluate(async (b64) => {
      if (!window.__reader) {
        if (!window.BarcodeDetectionAPI && !window.BarcodeDetector)
          await new Promise((res, rej) => {
            const t = document.createElement("script");
            t.src = ScanCore.VENDOR.script;
            t.onload = res;
            t.onerror = rej;
            document.head.append(t);
          });
        const api = window.BarcodeDetectionAPI;
        if (api.prepareZXingModule)
          api.prepareZXingModule({
            overrides: { locateFile: () => ScanCore.VENDOR.wasm },
          });
        window.__reader = new api.BarcodeDetector({
          formats: ScanCore.FORMATS,
        });
      }
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      return (await window.__reader.detect(bmp)).map((r) => r.rawValue);
    }, png.toString("base64"));
  }
  const screen = async () => {
    await page.emulateMedia({ media: "screen" });
    await page.click("#labelAll"); // a touch: the labels are cleared away
    eq(
      await page.evaluate(() => [
        document.body.className.includes("print-labels"),
        document.getElementById("labelSheet").innerHTML,
        document.getElementById("labelPage").textContent,
      ]),
      [false, "", ""],
      "after the next touch other prints are normal again",
    );
  };
  const a4 = await printed("a4", "20");
  eq([a4.pages, a4.size], [2, [210, 297]], "A4: two sheets, no empty page");
  eq(a4.others, 0, "only the labels are printed");
  const filled = a4.boxes.filter((b) => b.text);
  eq(
    [a4.boxes.slice(0, 19).filter((b) => b.text).length, filled.length],
    [0, 11],
    "the 19 used places stay empty",
  );
  ok(
    a4.boxes.every(
      (b) => Math.abs(b.w - mm(70)) < 1 && Math.abs(b.h - mm(37)) < 1,
    ) &&
      Math.abs(a4.boxes[1].x - mm(70)) < 1 &&
      Math.abs(a4.boxes[3].y - a4.boxes[0].y - mm(37)) < 1,
    "each label is on its place on the sheet",
  );
  ok(
    /^Corner Shop Breakfast tea 100 bags \$4\.50 9300675024235$/.test(
      filled[0].text,
    ),
    "shop, name, price and code [" + filled[0].text + "]",
  );
  const box = filled.find((b) => /Carton/.test(b.text));
  ok(
    /\$108\.00 Carton × 24/.test(box.text) && box.text.endsWith(carton),
    "the carton: its own price, size and code [" + box.text + "]",
  );
  if (shots) fs.writeFileSync(path.join(shots, "labels-a4.pdf"), a4.pdf);
  await screen();

  const prints = await page.evaluate(() => window.__prints);
  ok(prints === 1, "one print window for one tap");
  for (const [paper, size] of [
    ["40x30", [40, 30]],
    ["50x30", [50, 30]],
    ["58x40", [58, 40]],
  ]) {
    const r = await printed(paper);
    eq([r.pages, r.size], [11, size], paper + ": one page for each label");
    ok(
      r.boxes.every((b) => !b.over && b.bars >= mm(5.5)),
      paper +
        ": everything fits, bars high enough [" +
        Math.round((Math.min(...r.boxes.map((b) => b.bars)) / mm(1)) * 10) /
          10 +
        " mm]",
    );
    await screen();
  }
  eq(
    await page.evaluate(
      async () => (await POSDB.get("settings", "labelPaper")).value,
    ),
    "58x40",
    "the paper is remembered",
  );

  console.log("Scanning them");
  // 203 dots an inch, as a cheap label printer has.
  const dpi = await browser.newContext({
    deviceScaleFactor: 203 / 96,
    viewport: { width: 800, height: 1200 },
  });
  for (const paper of ["a4", "40x30", "50x30", "58x40"]) {
    const [html, codes] = await page.evaluate((id) => {
      const all = [
        ["Breakfast tea 100 bags", "9300675024235"],
        ["Local mat", "MW-7K4P2"],
        ["Eight", "12345670"],
        ["American", "036000291452"],
      ];
      return [
        LabelCore.print(
          all.map(([name, code]) => ({
            name,
            code,
            price: 4.5,
            size: "Carton × 24",
            qty: 1,
          })),
          id,
          { shop: "Corner Shop" },
        ).html,
        all.map((a) => a[1]),
      ];
    }, paper);
    const p = await dpi.newPage();
    await p.setContent(
      `<style>${fs.readFileSync(path.join(root, "css/app.css"), "utf8")}body{margin:0;background:#fff}</style>${html}`,
    );
    const got = [];
    for (let i = 0; i < codes.length; i++)
      got.push(...(await read(await p.locator(".label").nth(i).screenshot())));
    eq(got, codes, paper + ": the till's reader reads every code");
    if (shots)
      await p
        .locator(".label")
        .first()
        .screenshot({ path: path.join(shots, `label-${paper}.png`) });
    await p.close();
  }
  await page.click("#labelClose");
  const sold = await page.evaluate(async (c) => {
    const hit = ScanCore.findByCode(await POSDB.all("products"), c);
    return [hit.product.name, hit.pack && hit.pack.units];
  }, carton);
  eq(
    sold,
    ["Breakfast tea 100 bags", 24],
    "the code of the carton is the carton of 24",
  );

  eq(errors, [], "no page errors, and nothing refused by the security rules");
  await browser.close();
  server.close();
  console.log("\n" + passed + " browser checks passed");
})().catch((e) => {
  console.error("FAILED", e);
  process.exit(1);
});
