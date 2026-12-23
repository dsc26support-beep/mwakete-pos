/* Backend Integration Hub push (type:"mwakete_push"): the POS backend signs a
 * sale/refund/stock/ping event with the per-business secret from Script
 * Properties and forwards it to the marketplace as action=posPush. The secret
 * never leaves the backend. See google-apps-script/Code.gs pushToMwakete_. */
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { load } = require("./helpers/gas.js");

const CFG = {
  MWAKETE_URL: "https://script.google.com/macros/s/EXEC/exec",
  MWAKETE_CONN_ID: "conn_abc",
  MWAKETE_SECRET: "s3cr3t",
};
const pushBody = (event) => ({ type: "mwakete_push", event });

test("signs the event and forwards it to the marketplace as posPush", () => {
  const sent = [];
  const { post } = load({ props: CFG, sent });
  const event = {
    type: "sale",
    id: "sale-1",
    occurredAt: 1000,
    total: 5,
    lines: [{ sku: "ABC", qty: 2, unitPrice: 2.5 }],
    payment: { method: "cash", status: "paid" },
  };
  const r = post(pushBody(event));

  assert.equal(r.ok, true);
  assert.equal(r.pushed, true);
  assert.equal(sent.length, 1);

  const outbound = JSON.parse(sent[0].params.payload);
  assert.equal(outbound.action, "posPush");
  assert.equal(outbound.connectionId, "conn_abc");
  assert.equal(
    outbound.payload,
    JSON.stringify(event),
    "exact payload string is signed and sent",
  );

  // Signature must match hex HMAC-SHA256 of connectionId.timestamp.payload.
  const expected = crypto
    .createHmac("sha256", CFG.MWAKETE_SECRET)
    .update(
      `${outbound.connectionId}.${outbound.timestamp}.${outbound.payload}`,
    )
    .digest("hex");
  assert.equal(outbound.signature, expected);
  assert.match(outbound.signature, /^[0-9a-f]{64}$/);
});

test("the secret is never part of the request sent to the marketplace", () => {
  const sent = [];
  const { post } = load({ props: CFG, sent });
  post(pushBody({ type: "ping" }));
  assert.ok(
    !JSON.stringify(sent[0]).includes("s3cr3t"),
    "secret must not appear in the outbound request",
  );
});

test("fails closed when not configured (no secret)", () => {
  const sent = [];
  const { post } = load({
    props: {
      MWAKETE_URL: CFG.MWAKETE_URL,
      MWAKETE_CONN_ID: CFG.MWAKETE_CONN_ID,
    },
    sent,
  });
  const r = post(pushBody({ type: "ping" }));
  assert.equal(r.ok, false);
  assert.match(r.error, /not configured/i);
  assert.equal(sent.length, 0, "nothing is sent when unconfigured");
});

test("surfaces a marketplace rejection ({ok:false})", () => {
  const { post } = load({
    props: CFG,
    fetch: () => ({ code: 200, body: '{"ok":false,"error":"bad signature"}' }),
  });
  const r = post(pushBody({ type: "sale", id: "x" }));
  assert.equal(r.ok, false);
  assert.match(r.error, /bad signature/);
});

test("surfaces a non-2xx HTTP response", () => {
  const { post } = load({
    props: CFG,
    fetch: () => ({ code: 429, body: "rate limited" }),
  });
  const r = post(pushBody({ type: "sale", id: "x" }));
  assert.equal(r.ok, false);
  assert.match(r.error, /HTTP 429/);
});

test("rejects an empty event", () => {
  const { post } = load({ props: CFG });
  const r = post({ type: "mwakete_push" });
  assert.equal(r.ok, false);
  assert.match(r.error, /No event/i);
});

test("pos_sync still works unchanged", () => {
  const { post, rows } = load();
  const r = post({
    type: "pos_sync",
    schemaVersion: 2,
    transactions: [
      {
        id: "s1",
        createdAt: 1000,
        currency: "AUD",
        paymentMethod: "cash",
        total: 5,
        items: [{ productId: "p", name: "Water", unitPrice: 2.5, quantity: 2 }],
      },
    ],
  });
  assert.deepEqual(r.acceptedIds, ["s1"]);
  assert.equal(rows("Sales").length, 2);
});
