const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../js/brand-sync.js");
const Backup = require("../js/backup.js");

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const ID = "conn_abcd1234";
const SECRET = "0123456789abcdef0123456789abcdef";

test("validateLink accepts a good link and fills in the default address", () => {
  const r = S.validateLink({ connectionId: ID, secret: SECRET, url: "" });
  assert.equal(r.ok, true);
  assert.equal(r.value.url, S.DEFAULT_URL);
  assert.equal(r.value.connectionId, ID);
  assert.equal(
    S.validateLink({ connectionId: ` ${ID} `, secret: ` ${SECRET} ` }).ok,
    true,
  );
});

test("validateLink refuses bad ids, secrets and addresses", () => {
  const bad = (o) =>
    S.validateLink(Object.assign({ connectionId: ID, secret: SECRET }, o)).ok;
  assert.equal(bad({ connectionId: "" }), false);
  assert.equal(bad({ connectionId: "a b" }), false);
  assert.equal(bad({ connectionId: "x".repeat(61) }), false);
  assert.equal(bad({ secret: "short" }), false);
  assert.equal(bad({ secret: "has space in it 0123456789abc" }), false);
  assert.equal(
    bad({ url: "http://script.google.com/macros/s/AKfycbyABCDEFGHIJ/exec" }),
    false,
  );
  assert.equal(
    bad({ url: "https://evil.example/macros/s/AKfycbyABCDEFGHIJ/exec" }),
    false,
  );
  assert.equal(
    bad({
      url: "https://script.google.com.evil.example/macros/s/AKfycbyABCDEFGHIJ/exec",
    }),
    false,
  );
  assert.equal(
    bad({
      url: "https://user:pw@script.google.com/macros/s/AKfycbyABCDEFGHIJ/exec",
    }),
    false,
  );
  assert.equal(
    bad({
      url: "https://script.google.com/macros/s/AKfycbyABCDEFGHIJ/exec?x=1",
    }),
    false,
  );
  assert.equal(
    bad({ url: "https://script.google.com/macros/s/AKfycbyABCDEFGHIJ/dev" }),
    false,
  );
  assert.equal(
    bad({
      url: "https://script.google.com:8443/macros/s/AKfycbyABCDEFGHIJ/exec",
    }),
    false,
  );
  assert.equal(bad({ url: "javascript:alert(1)" }), false);
  assert.equal(
    bad({ url: "https://script.google.com/macros/s/AKfycbyABCDEFGHIJ/exec" }),
    true,
  );
  assert.equal(S.validUrl(S.DEFAULT_URL), true);
});

test("the signature is exactly what the mwakete.com backend checks", async () => {
  const ts = 1797337406269;
  const payload = JSON.stringify({ type: "brand", name: "Teuea Shop" });
  const text = S.signedText(ID, ts, payload);
  assert.equal(text, `${ID}.${ts}.${payload}`);
  const mine = await S.sign(globalThis.crypto.subtle, SECRET, text);
  const theirs = crypto.createHmac("sha256", SECRET).update(text).digest("hex");
  assert.equal(mine, theirs);
  assert.match(mine, /^[0-9a-f]{64}$/);
  // a different secret or payload gives a different signature
  assert.notEqual(
    await S.sign(globalThis.crypto.subtle, SECRET + "x", text),
    mine,
  );
  assert.notEqual(
    await S.sign(globalThis.crypto.subtle, SECRET, text + " "),
    mine,
  );
});

test("buildPayload: name, logo rules and the first-link flag", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  let b = S.buildPayload(
    { name: "Teuea Shop", nameAt: 5, logo: png, logoAt: 7 },
    { logoSentAt: 7 },
  );
  assert.equal(b.payload.type, "brand");
  assert.equal(b.payload.name, "Teuea Shop");
  assert.equal(b.payload.nameAt, 5);
  assert.equal(
    b.payload.logo,
    undefined,
    "an unchanged logo is not sent again",
  );
  assert.equal(b.payload.hasLogo, true);
  assert.equal(b.payload.wantLogo, true);
  b = S.buildPayload(
    { name: "T", nameAt: 5, logo: png, logoAt: 9 },
    { logoSentAt: 7 },
  );
  assert.equal(b.payload.logo, png, "a logo changed here is sent");
  b = S.buildPayload(
    { name: "T", nameAt: 5, logo: "", logoAt: 9 },
    { logoSentAt: 7 },
  );
  assert.equal(b.payload.logo, "", "a removal is sent as an empty logo");
  b = S.buildPayload(
    { name: "T", nameAt: 5, logo: png, logoAt: 0 },
    { fresh: true },
  );
  assert.equal(
    b.payload.hasLogo,
    false,
    "first link: tell the store we count as empty",
  );
  assert.equal(
    b.payload.logo,
    png,
    "first link: our logo is offered to fill an empty store",
  );
  b = S.buildPayload(
    {
      name: "T",
      nameAt: 5,
      logo: "data:image/png;base64," + "A".repeat(S.MAX_SYNC_LOGO),
      logoAt: 9,
    },
    {},
  );
  assert.equal(b.payload.logo, undefined);
  assert.ok(b.notes.some((n) => /too large/.test(n)));
  b = S.buildPayload(
    { name: "N".repeat(30), nameAt: 5, logo: "", logoAt: 0 },
    {},
  );
  assert.equal(b.nameOmitted, true);
  assert.equal(b.payload.name, undefined);
  assert.ok(b.notes.some((n) => /22/.test(n)));
  b = S.buildPayload({ name: "", nameAt: 0, logo: "", logoAt: 0 }, {});
  assert.equal(b.payload.name, undefined, "no name: nothing to send");
});

const sent = (o) =>
  Object.assign({ name: "Local", nameAt: 0, logoAt: 0, nameOmitted: false }, o);
const nowOf = (o) => Object.assign({ name: "Local", nameAt: 0, logoAt: 0 }, o);

test("plan: first link adopts the name from mwakete.com", () => {
  const p = S.plan(
    { ok: true, name: "Web Name", nameAt: 0, logoAt: 0, applied: {} },
    sent(),
    nowOf(),
  );
  assert.equal(p.setName, "Web Name");
  assert.equal(p.meta.fresh, false);
});

test("plan: a newer change here was applied, so nothing is adopted", () => {
  const p = S.plan(
    { ok: true, name: "Local", nameAt: 99, applied: { name: true } },
    sent({ nameAt: 50 }),
    nowOf({ nameAt: 50 }),
  );
  assert.equal(p.setName, null);
  assert.equal(
    p.meta.nameAt,
    99,
    "we take the store's stamp so we do not resend",
  );
});

test("plan: a newer change on mwakete.com is adopted", () => {
  const p = S.plan(
    { ok: true, name: "Web Name", nameAt: 200, applied: {} },
    sent({ nameAt: 50 }),
    nowOf({ nameAt: 50 }),
  );
  assert.equal(p.setName, "Web Name");
  assert.equal(p.meta.nameAt, 200);
});

test("plan: an older web name never replaces a newer one here", () => {
  const p = S.plan(
    { ok: true, name: "Web Name", nameAt: 10, applied: {} },
    sent({ nameAt: 50 }),
    nowOf({ nameAt: 50 }),
  );
  assert.equal(p.setName, null);
});

test("plan: a name mwakete.com could not use is explained and kept", () => {
  const p = S.plan(
    {
      ok: true,
      name: "Web Name",
      nameAt: 999,
      nameRejected: "too long",
      applied: {},
    },
    sent({ nameAt: 5 }),
    nowOf({ nameAt: 5 }),
  );
  assert.equal(p.setName, null);
  assert.ok(p.notes.some((n) => /too long/.test(n)));
});

test("plan: a too-long local name is not overwritten by a tie", () => {
  const p = S.plan(
    { ok: true, name: "Web", nameAt: 0, applied: {} },
    sent({ name: "N".repeat(30), nameOmitted: true }),
    nowOf({ name: "N".repeat(30) }),
  );
  assert.equal(p.setName, null);
});

test("plan: a change made while the request was out is left for the next round", () => {
  const p = S.plan(
    { ok: true, name: "Web Name", nameAt: 200, applied: {} },
    sent({ nameAt: 50 }),
    nowOf({ name: "Typed since", nameAt: 120 }),
  );
  assert.equal(p.setName, null);
  const q = S.plan(
    { ok: true, logo: "data:image/png;base64,AAAA", logoAt: 300, applied: {} },
    sent({ logoAt: 10 }),
    nowOf({ logoAt: 20 }),
  );
  assert.equal(q.setLogo, undefined);
});

test("plan: logo applied, logo handed over, logo removed, logo refused", () => {
  let p = S.plan(
    { ok: true, logoAt: 400, applied: { logo: true } },
    sent({ logoAt: 30 }),
    nowOf({ logoAt: 30 }),
  );
  assert.equal(p.meta.logoSentAt, 400);
  assert.equal(p.meta.logoAt, 400);
  p = S.plan(
    { ok: true, logo: "data:image/png;base64,AAAA", logoAt: 500, applied: {} },
    sent(),
    nowOf(),
  );
  assert.equal(p.setLogo, "data:image/png;base64,AAAA");
  assert.equal(p.meta.logoAt, 500);
  p = S.plan({ ok: true, logo: "", logoAt: 600, applied: {} }, sent(), nowOf());
  assert.equal(
    p.setLogo,
    "",
    "empty string means the store has none: remove ours",
  );
  p = S.plan(
    { ok: true, logoRejected: "bad picture", applied: {} },
    sent({ logoAt: 70 }),
    nowOf({ logoAt: 70 }),
  );
  assert.equal(
    p.meta.logoSentAt,
    70,
    "the same bad picture is not sent every minute",
  );
  assert.ok(p.notes.some((n) => /bad picture/.test(n)));
  p = S.plan(
    { ok: true, logoNote: "too large there", applied: {} },
    sent(),
    nowOf(),
  );
  assert.deepEqual(p.notes, ["too large there"]);
});

test("errorText: plain language for each refusal", () => {
  assert.match(
    S.errorText({ code: "invalid_signature" }),
    /Connection ID and Secret/,
  );
  assert.match(S.errorText({ code: "not_enabled" }), /not switched on/);
  assert.match(S.errorText({ code: "stale_timestamp" }), /date or time/);
  assert.match(S.errorText({ code: "paused" }), /paused/);
  assert.match(S.errorText({}), /could not do that/);
});

test("ago", () => {
  assert.equal(S.ago(0, 1000), "not yet");
  assert.equal(S.ago(1000, 20000), "just now");
  assert.equal(S.ago(1000, 1000 + 2 * 60000), "2 minutes ago");
  assert.equal(S.ago(1000, 1000 + 3 * 3600000), "3 hours ago");
});

test("the Connection ID and Secret never go into a backup, nor can a file plant them", () => {
  const doc = JSON.stringify({
    app: "mwakete-pos",
    format: 1,
    exportedAt: 1,
    stores: {
      settings: [
        {
          key: "brandLink",
          value: {
            connectionId: ID,
            secret: SECRET,
            url: "https://evil.example/",
          },
        },
        { key: "brandMeta", value: { nameAt: 1 } },
        { key: "businessName", value: "Teuea Shop" },
      ],
    },
  });
  const r = Backup.parse(doc);
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.stores.settings.map((s) => s.key),
    ["businessName"],
  );
  const built = Backup.build
    ? JSON.stringify(
        Backup.build({
          settings: [{ key: "brandLink", value: { secret: SECRET } }],
        }),
      )
    : "";
  assert.ok(!built.includes(SECRET));
});

test("source rules: no secrets in code, no markup injection, one signed request to the validated address", () => {
  const ui = read("js/brand-sync-ui.js");
  const core = read("js/brand-sync.js");
  assert.ok(!/innerHTML/.test(ui + core));
  assert.ok(!/console\./.test(ui + core), "nothing is logged");
  assert.deepEqual(
    ui.match(/fetch\([^,]+/g).sort(),
    ["fetch(C.DEFAULT_URL", "fetch(lk.url"],
    "only the validated link address, and the fixed one a till's code is swapped at",
  );
  assert.equal((ui.match(/credentials: "omit"/g) || []).length, 2);
  assert.ok(
    !/secret/.test(ui.slice(ui.indexOf("async function pair("), ui.indexOf("async function onPair(")).replace("C.lockKey(crypto.subtle, res.secret)", "")),
    "the key of a till linked with a code is locked at once and kept nowhere else",
  );
  assert.ok(
    !/localStorage/.test(ui + core),
    "the secret is never copied to localStorage",
  );
  assert.ok(
    !/[A-Za-z0-9_-]{32,}/.test(core.replace(S.DEFAULT_URL, "")),
    "no key-like string in the helper",
  );
});

test("wiring: scripts loaded in order, precached, hooks in place", () => {
  const html = read("index.html");
  const sw = read("service-worker.js");
  for (const f of ["brand-sync.js", "brand-sync-ui.js"]) {
    assert.ok(html.includes(`src="./js/${f}"`), f + " is loaded");
    assert.ok(sw.includes(`"./js/${f}"`), f + " is precached");
  }
  assert.ok(html.indexOf("brand-sync.js") < html.indexOf("brand-sync-ui.js"));
  assert.ok(html.indexOf("brand-ui.js") < html.indexOf("brand-sync-ui.js"));
  for (const id of [
    "brandLinkForm",
    "brandLinked",
    "brandSyncNow",
    "brandUnlink",
    "brandLinkState",
  ])
    assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(read("js/app.js").includes('BrandSyncUI.touch("name")'));
  assert.ok(/touch\("logo"\)/.test(read("js/brand-ui.js")));
});
