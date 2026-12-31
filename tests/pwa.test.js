const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../js/pwa.js");

test("install advice by situation", () => {
  assert.equal(P.installAdvice({ standalone: true }).state, "installed");
  assert.equal(P.installAdvice({ navStandalone: true }).state, "installed");
  assert.equal(P.installAdvice({ canPrompt: true }).state, "prompt");
  assert.equal(
    P.installAdvice({ ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)" }).state,
    "ios",
  );
  assert.equal(
    P.installAdvice({ ua: "Mozilla/5.0 (Linux; Android 13)" }).state,
    "android",
  );
  assert.equal(
    P.installAdvice({ ua: "Mozilla/5.0 (X11; Linux)" }).state,
    "browser",
  );
  assert.equal(P.installAdvice({}).state, "browser");
});

test("first service-worker takeover is not an update", () => {
  assert.equal(P.updateReady(false, true), false);
  assert.equal(P.updateReady(true, true), true);
  assert.equal(P.updateReady(true, false), false);
});

test("backlog counts waiting and refused records", () => {
  const b = P.backlog({
    sales: [
      { syncStatus: "synced" },
      { syncStatus: "pending" },
      { syncStatus: "rejected" },
      {},
    ],
    refunds: [{ syncStatus: "pending" }],
    empty: null,
  });
  assert.deepEqual(b, { waiting: 3, refused: 1 });
  assert.equal(
    P.backlogText(b, true, true),
    "3 waiting to sync, 1 refused by the cloud",
  );
  assert.equal(
    P.backlogText(b, false, true),
    "3 waiting to sync, 1 refused by the cloud (offline)",
  );
  assert.equal(
    P.backlogText({ waiting: 0, refused: 0 }, true, true),
    "Everything is synced.",
  );
  assert.equal(P.backlogText({ waiting: 0, refused: 0 }, true, false), "");
});

test("manifest is installable: PNG icons at 192 and 512, a maskable icon, scope and start_url", () => {
  const root = path.join(__dirname, "..");
  const m = JSON.parse(
    fs.readFileSync(path.join(root, "manifest.webmanifest"), "utf8"),
  );
  assert.equal(m.display, "standalone");
  assert.ok(m.start_url && m.scope && m.id);
  const has = (size, purpose) =>
    m.icons.some(
      (i) =>
        i.sizes === size && i.type === "image/png" && i.purpose === purpose,
    );
  assert.ok(has("192x192", "any"));
  assert.ok(has("512x512", "any"));
  assert.ok(has("512x512", "maskable"));
  for (const i of m.icons)
    assert.ok(fs.existsSync(path.join(root, i.src)), i.src + " exists");
});

test("every script in index.html and every icon is in the service worker cache list", () => {
  const root = path.join(__dirname, "..");
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const sw = fs.readFileSync(path.join(root, "service-worker.js"), "utf8");
  const scripts = [...html.matchAll(/<script src="(\.\/js\/[^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.ok(scripts.length > 20);
  for (const s of scripts)
    assert.ok(sw.includes('"' + s + '"'), s + " is cached for offline use");
  for (const f of [
    "./css/app.css",
    "./manifest.webmanifest",
    "./assets/icon.svg",
  ])
    assert.ok(sw.includes('"' + f + '"'), f + " is cached");
});

test("install pop-up: shown only when installing is possible and not done yet", () => {
  const iph = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)";
  const and = "Mozilla/5.0 (Linux; Android 13)";
  // already installed (either way): never
  assert.equal(P.installPopup({ standalone: true, canPrompt: true }), null);
  assert.equal(P.installPopup({ navStandalone: true, ua: iph }), null);
  // browser offers one-tap install: Install + Not now
  const p = P.installPopup({ canPrompt: true });
  assert.equal(p.state, "prompt");
  assert.equal(p.goLabel, "Install");
  assert.equal(p.laterLabel, "Not now");
  // iPhone / Android without a prompt: steps only, no Install button
  const i = P.installPopup({ ua: iph });
  assert.equal(i.state, "ios");
  assert.equal(i.goLabel, null);
  assert.match(i.text, /Share/);
  assert.equal(P.installPopup({ ua: and }).state, "android");
  // desktop browsers that cannot install: nothing to show
  assert.equal(P.installPopup({ ua: "Mozilla/5.0 (X11; Linux)" }), null);
  assert.equal(P.installPopup({}), null);
});

test("Business setup: a button until it is installed, and steps per browser", () => {
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
  const first = (ua, touchPoints) => P.installSteps({ ua, touchPoints })[0];
  assert.equal(P.installPanel({ ua: chrome }).button, true);
  assert.equal(P.installPanel({ canPrompt: true }, true).button, true, "removed since: the browser offers it again");
  for (const [env, before] of [[{ standalone: true }, false], [{ ua: chrome }, true]]) {
    const p = P.installPanel(env, before);
    assert.equal(p.button, false);
    assert.match(p.text, /is installed/);
  }
  assert.match(first(chrome), /In Chrome/);
  assert.match(first(chrome + " Edg/143.0.0.0"), /In Edge/);
  assert.match(first(mac), /In Safari/);
  assert.match(first("Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0"), /Firefox cannot/);
  assert.match(first(mac, 5), /Share/, "an iPad");
  assert.match(first(""), /Copy install link/);
});

test("App Install tab: one tap, steps, or nothing", () => {
  const and = "Mozilla/5.0 (Linux; Android 14)";
  const ipad = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
  assert.deepEqual(P.installTab({ canPrompt: true, ua: and }), { hint: "" });
  assert.match(P.installTab({ ua: and }).hint, /browser menu/);
  assert.match(P.installTab({ ua: ipad, touchPoints: 5 }).hint, /Share/);
  assert.equal(P.installTab({ ua: ipad, touchPoints: 0 }), null, "a Mac");
  assert.equal(P.installTab({ standalone: true, canPrompt: true }), null);
  assert.equal(P.installTab({ ua: and }, true), null, "installed before");
  assert.deepEqual(
    P.installTab({ canPrompt: true, ua: and }, true),
    { hint: "" },
    "removed since: the browser offers it again",
  );
});
