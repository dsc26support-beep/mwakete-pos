/* "3 categories to check": what is asked, when, and in which words. */
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../js/category-ask.js");
const M = require("../js/marketplace-categories.js");
const label = (id) => M.labelOf(id);
const same = (a, b) => a === b;
const item = (ask, id = "L1", name = "Fishing line") => ({ productId: id, name, categoryAsk: ask });
const ask = (no, moved = true, nextAt = 0) => ({ from: "home", to: "fishing", moved, no, nextAt });
const mine = [{ id: "p1", mwaketeProductId: "L1", category: "home" }];

test("asked only when due, once per listing, and not after the last no", () => {
  const open = (a, said = {}, products = mine) => C.open([item(a), item(a)], products, said, 1000, same).length;
  assert.equal(open(ask(0)), 1);
  assert.equal(open(ask(1, true, 2000)), 0, "the day is not over");
  assert.equal(open(ask(1, true, 999)), 1);
  assert.equal(open(ask(4)), 0, "never again");
  assert.equal(open(ask(0), { L1: "keep" }), 0, "answered, not sent yet");
  assert.equal(open(ask(0), {}, [{ ...mine[0], category: "fishing" }]), 0, "already changed here");
  assert.equal(open(ask(0), {}, [{ ...mine[0], archived: true }]), 0);
  assert.equal(open(undefined), 0);
});

test("four times, one more reason each time, and the last one says so", () => {
  const say = (no, moved) => C.words({ name: "Fishing line", ask: ask(no, moved) }, label);
  assert.deepEqual(say(0), { title: "Fishing line: better under Fishing & Marine?", text: "" });
  assert.match(say(1).text, /Shoppers who want this open Fishing & Marine first\. Home & Living is where they look for pots and beds\./);
  assert.match(say(2).text, /already under Fishing & Marine, beside hooks and nets/);
  assert.match(say(3).text, /reports count this product under Home & Living while shoppers see it under Fishing & Marine.*We won't ask again\.$/);
  assert.doesNotMatch(say(2, false).text + say(3, false).text, /already|With two categories/, "only what is true: it was not moved online");
  assert.match(say(3, false).text, /We won't ask again\.$/);
});

test("every category a product can stand in has its neighbours", () => {
  for (const c of M.pickable()) if (!["property", "services", "education", "events", "hire", "rental", "other"].includes(c.id)) assert.ok(C.BESIDE[c.id], c.id);
});

test("the shop's category stays on the till until the shop says yes", () => {
  const l = { category: "fishing", categoryAsk: ask(1) };
  assert.equal(C.forTill(l, { category: "home" }, undefined, same).category, "home");
  assert.equal(C.forTill({ ...l, categoryAsk: ask(4) }, { category: "home" }, undefined, same).category, "home", "also after the last no");
  assert.equal(C.forTill(l, { category: "home" }, "change", same).category, "fishing");
  assert.equal(C.forTill(l, null, undefined, same).category, "fishing", "new on this till");
  assert.equal(C.forTill({ category: "home", categoryAsk: ask(0, false) }, { category: "fishing" }, "change", same).category, "fishing", "said yes, not sent yet");
  const plain = { category: "food" };
  assert.equal(C.forTill(plain, { category: "home" }, undefined, same), plain);
});
