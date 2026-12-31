const test = require("node:test");
const assert = require("node:assert/strict");
const { visible, LIST } = require("../js/mwakete-actions.js");

test("a button is there only while its work does not happen by itself", () => {
  const see = (add, publish, connected = true) => visible({ connected, add, publish }).join(" ");
  assert.equal(see(false, false), "seed import publish sync");
  assert.equal(see(true, false), "publish sync");
  assert.equal(see(false, true), "seed import sync");
  assert.equal(see(true, true), "");
});

test("not connected to the store account: none", () => {
  for (const add of [true, false]) for (const publish of [true, false]) assert.deepEqual(visible({ connected: false, add, publish }), []);
});

test("each has a title and says what it does", () => {
  assert.equal(new Set(LIST.map((a) => a.title)).size, 4);
  for (const a of LIST) assert.ok(a.text.length > 40 && a.button && a.said);
});
