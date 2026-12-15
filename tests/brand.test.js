const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const B = require("../js/brand.js");

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("initials: two words, one word, symbols, empty", () => {
  assert.equal(B.initials("Sunrise Fish Market"), "SF");
  assert.equal(B.initials("  tebwebwe  "), "TE");
  assert.equal(B.initials("A"), "A");
  assert.equal(B.initials("Ana's Shop"), "AS");
  assert.equal(B.initials("!!! ???"), "M");
  assert.equal(B.initials(""), "M");
  assert.equal(B.initials(null), "M");
  assert.equal(B.initials(undefined), "M");
});

test("fitSize keeps shape and never enlarges", () => {
  assert.deepEqual(B.fitSize(1024, 512), { width: 256, height: 128 });
  assert.deepEqual(B.fitSize(100, 400), { width: 64, height: 256 });
  assert.deepEqual(B.fitSize(100, 50), { width: 100, height: 50 });
  assert.deepEqual(B.fitSize(1000, 1000, 100), { width: 100, height: 100 });
  assert.deepEqual(B.fitSize(0, 10), { width: 0, height: 0 });
  assert.deepEqual(B.fitSize("x", 10), { width: 0, height: 0 });
});

test("validateFile: types and size", () => {
  assert.equal(B.validateFile({ type: "image/png", size: 1000 }).ok, true);
  assert.equal(B.validateFile({ type: "image/jpeg", size: 1000 }).ok, true);
  assert.equal(B.validateFile({ type: "image/webp", size: 1000 }).ok, true);
  assert.equal(B.validateFile({ type: "image/svg+xml", size: 1000 }).ok, false);
  assert.equal(B.validateFile({ type: "image/gif", size: 1000 }).ok, false);
  assert.equal(B.validateFile({ type: "text/html", size: 10 }).ok, false);
  assert.equal(B.validateFile({ type: "image/png", size: 0 }).ok, false);
  assert.equal(B.validateFile({ type: "image/png", size: 6 * 1024 * 1024 }).ok, false);
  assert.equal(B.validateFile(null).ok, false);
});

test("safeLogo only passes small PNG/JPEG/WebP data URLs", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  assert.equal(B.safeLogo(png), png);
  assert.equal(B.safeLogo("data:image/jpeg;base64,/9j/4AAQ"), "data:image/jpeg;base64,/9j/4AAQ");
  assert.equal(B.safeLogo("data:image/svg+xml;base64,PHN2Zz4="), "");
  assert.equal(B.safeLogo("data:text/html;base64,PGI+"), "");
  assert.equal(B.safeLogo("https://evil.example/x.png"), "");
  assert.equal(B.safeLogo('data:image/png;base64,AAAA" onerror="x'), "");
  assert.equal(B.safeLogo("javascript:alert(1)"), "");
  assert.equal(B.safeLogo(42), "");
  assert.equal(B.safeLogo("data:image/png;base64," + "A".repeat(B.MAX_DATA)), "");
});

test("normalise cleans name and drops a bad logo", () => {
  const n = B.normalise({ name: "  Mwakete\u0007 Shop  ", logo: "http://x/y.png" });
  assert.equal(n.name, "Mwakete Shop");
  assert.equal(n.logo, "");
  assert.equal(n.initials, "MS");
  assert.equal(B.normalise(null).name, "");
  assert.equal(B.normalise({ name: "x".repeat(300) }).name.length, 100);
});

test("wiring: scripts loaded, precached, cache bumped, hooks in place", () => {
  const html = read("index.html");
  const sw = read("service-worker.js");
  assert.ok(html.includes('src="./js/brand.js"'));
  assert.ok(html.includes('src="./js/brand-ui.js"'));
  assert.ok(sw.includes('"./js/brand.js"') && sw.includes('"./js/brand-ui.js"'));
  assert.ok(html.indexOf("brand.js") < html.indexOf("brand-ui.js"));
  assert.ok(html.includes("data-brand-mark"));
  assert.ok(html.includes('id="logoFile"') && html.includes('id="logoRemove"'));
  assert.ok(read("js/app.js").includes("BrandUI.render"));
  assert.ok(read("js/retail-ui.js").match(/decorateReceipt/g).length === 2);
});

test("logo is never sent anywhere and never drawn as HTML", () => {
  const ui = read("js/brand-ui.js");
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(ui));
  assert.ok(!/innerHTML/.test(ui));
});

const Backup = require("../js/backup.js");
const backupDoc = (value) =>
  JSON.stringify({
    app: "mwakete-pos",
    format: 1,
    exportedAt: 1,
    stores: { settings: [{ key: "businessLogo", value }] },
  });

test("backup restore refuses an unsafe logo but accepts a safe one", () => {
  const good = Backup.parse(backupDoc("data:image/png;base64,iVBORw0KGgo="));
  assert.equal(good.ok, true);
  assert.equal(good.stores.settings[0].key, "businessLogo");
  for (const bad of [
    "data:image/svg+xml;base64,PHN2Zz4=",
    "https://evil.example/logo.png",
    "javascript:alert(1)",
    { x: 1 },
    "data:image/png;base64," + "A".repeat(B.MAX_DATA),
  ]) {
    const r = Backup.parse(backupDoc(bad));
    assert.equal(r.ok, false, "should refuse " + String(bad).slice(0, 30));
  }
});
