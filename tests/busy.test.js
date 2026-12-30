// The loading dots: js/busy.js marks a button while its handler is still working.
const test = require("node:test");
const assert = require("node:assert/strict");
const Busy = require("../js/busy.js");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const button = () => ({
  attrs: {},
  setAttribute(k, v) {
    this.attrs[k] = v;
  },
  removeAttribute(k) {
    delete this.attrs[k];
  },
  matches: () => false,
});

test("dots only for a real wait, and gone when it is done", async () => {
  const b = button();
  await Busy.track(b, wait(20));
  await wait(Busy.WAIT_MS + 50);
  assert.deepEqual(b.attrs, {}, "a quick answer never shows them");
  const job = Busy.track(b, wait(Busy.WAIT_MS + 150));
  await wait(Busy.WAIT_MS + 50);
  assert.equal(b.attrs["aria-busy"], "true");
  await job;
  assert.deepEqual(b.attrs, {});
});
test("two jobs on one button: until the last is done; a failure is still a failure", async () => {
  const b = button();
  const a = Busy.track(b, wait(Busy.WAIT_MS + 50));
  const c = Busy.track(
    b,
    wait(Busy.WAIT_MS + 200).then(() => {
      throw new Error("no connection");
    }),
  );
  c.catch(() => {});
  await a;
  assert.equal(b.attrs["aria-busy"], "true", "the second still works");
  await assert.rejects(c, /no connection/);
  assert.deepEqual(b.attrs, {});
});
test("handlers are timed without changing them, and can be taken off again", async () => {
  const seen = [];
  const proto = {
    addEventListener(type, fn) {
      this.fns = { ...this.fns, [type]: fn };
    },
    removeEventListener(type, fn) {
      if (this.fns[type] === fn) delete this.fns[type];
    },
  };
  Busy.install(proto);
  const b = button();
  const e = { type: "click", target: { closest: () => b } };
  const el = Object.create(proto);
  const h = function (ev) {
    seen.push([this === el, ev === e]);
    return wait(Busy.WAIT_MS + 100);
  };
  el.addEventListener("click", h);
  el.fns.click.call(el, e);
  assert.deepEqual(seen, [[true, true]]);
  await wait(Busy.WAIT_MS + 30);
  assert.equal(b.attrs["aria-busy"], "true");
  el.removeEventListener("click", h);
  assert.equal(el.fns.click, undefined);
  el.addEventListener("input", h);
  assert.equal(el.fns.input, h, "other events are left alone");
});
