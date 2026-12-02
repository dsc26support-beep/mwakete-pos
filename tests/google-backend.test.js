// The Google Apps Script backend sends nothing until the owner has confirmed that exact address. [SECURITY: unauthenticated script]
const test = require("node:test");
const assert = require("node:assert/strict");

function setup() {
  const rows = new Map();
  global.POSDB = {
    async get(_s, k) {
      return rows.get(k);
    },
    async put(_s, v) {
      rows.set(v.key, structuredClone(v));
    },
  };
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, json: async () => ({ ok: true, acceptedIds: [] }) };
  };
  delete require.cache[require.resolve("../js/integrations/google.js")];
  return { G: require("../js/integrations/google.js"), rows, calls };
}
const URL1 = "https://script.google.com/macros/s/AAA/exec";

test("only an https script.google.com address is accepted", () => {
  const { G } = setup();
  assert.equal(G.normalise(URL1), URL1);
  for (const bad of [
    "",
    "not a url",
    "http://script.google.com/macros/s/A/exec",
    "https://evil.example/macros/s/A/exec",
    "https://script.google.com.evil.example/x",
  ])
    assert.throws(() => G.normalise(bad), /valid HTTPS Google Apps Script/);
});

test("nothing is configured, so nothing is sent", async () => {
  const { G, calls } = setup();
  assert.deepEqual(await G.sync({ x: 1 }), { configured: false });
  assert.equal(calls.length, 0);
});

test("an address that was saved but never confirmed sends nothing and says why", async () => {
  const { G, calls } = setup();
  await G.configure(URL1);
  assert.deepEqual(await G.sync({ x: 1 }), {
    configured: false,
    unconfirmed: true,
  });
  assert.equal(calls.length, 0, "no request was made");
});

test("a confirmed address is used", async () => {
  const { G, calls } = setup();
  await G.configure(URL1);
  await G.acknowledge(URL1);
  const r = await G.sync({ x: 1 });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, URL1);
});

test("confirming one address does not confirm another", async () => {
  const { G, calls } = setup();
  await G.configure(URL1);
  await G.acknowledge(URL1);
  const other = "https://script.google.com/macros/s/BBB/exec";
  await G.configure(other);
  assert.equal((await G.sync({})).unconfirmed, true);
  assert.equal(calls.length, 0);
  assert.equal(await G.isAcknowledged(other), false);
  assert.equal(await G.isAcknowledged(URL1), true);
});

test("the notice tells the owner the script cannot check who is calling", () => {
  const { G } = setup();
  assert.match(G.NOTICE, /cannot check who is calling/);
  assert.match(G.NOTICE, /real customer or payment data/);
});
