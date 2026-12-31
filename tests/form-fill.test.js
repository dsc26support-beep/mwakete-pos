/* A box that somebody is typing in is not overwritten when a screen is drawn again (js/form-fill.js). */
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../js/form-fill.js");

const form = (els) => {
  const f = { elements: els };
  for (const e of els) e.form = f;
  return f;
};

test("an unsaved change stays; the others show what is saved", () => {
  const name = { value: "" },
    push = { type: "checkbox", checked: false };
  const f = form([name, push]);
  F.set(name, "Saved");
  name.value = "Typed";
  F.mark({ target: name });
  assert.equal(F.set(name, "Saved"), false);
  assert.equal(name.value, "Typed");
  assert.equal(F.set(push, 1), true);
  assert.equal(push.checked, true);
  F.saved(f);
  F.set(name, "Newer");
  assert.equal(name.value, "Newer");
});

test("a box that is not there, or outside a form, is no problem", () => {
  assert.equal(F.set(null, "x"), false);
  const loose = { value: "" };
  F.mark({ target: loose });
  F.set(loose, "x");
  assert.equal(loose.value, "x");
});
