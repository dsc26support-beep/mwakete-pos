/* Linking a till with a one-time code: the code as typed, and a key that signs but cannot be read back. */
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../js/brand-sync.js");
const subtle = globalThis.crypto.subtle;

test("a code is accepted however it is typed, and nothing else is", () => {
  for (const s of ["ABCD-2345", " abcd 2345 ", "abcd2345"]) assert.equal(C.cleanCode(s), "ABCD2345");
  for (const s of ["", null, "ABCD-234", "ABCD-23456"]) assert.equal(C.cleanCode(s), "");
});

test("the till's key signs the same as the secret, and cannot be exported", async () => {
  const secret = "a".repeat(64);
  const key = await C.lockKey(subtle, secret);
  assert.equal(await C.sign(subtle, key, "x.1.{}"), await C.sign(subtle, secret, "x.1.{}"));
  assert.equal(key.extractable, false);
  await assert.rejects(() => subtle.exportKey("raw", key));
});

test("a saved link is valid with a key or with a secret, never with neither", async () => {
  const key = await C.lockKey(subtle, "a".repeat(64));
  const v = C.validateLink({ connectionId: "till_123", key });
  assert.ok(v.ok);
  assert.equal(v.value.key, key);
  assert.equal("secret" in v.value, false);
  assert.ok(C.validateLink({ connectionId: "conn_123", secret: "s".repeat(32) }).ok);
  assert.equal(C.validateLink({ connectionId: "till_123" }).ok, false);
  assert.equal(C.validateLink({ connectionId: "till_123", key: "text" }).ok, false);
});

test("a removed till is told what to do", () => {
  assert.match(C.errorText({ code: "invalid_signature" }, true), /removed on mwakete\.com/);
  assert.match(C.errorText({ code: "invalid_signature" }), /Connection ID and Secret/);
});
