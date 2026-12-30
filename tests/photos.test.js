const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../js/photos.js");
const W = require("../js/wholesale.js");

test("the letter of a product without a photo", () => {
  assert.equal(C.letter("rice"), "R");
  assert.equal(C.letter("  éclair"), "É");
  assert.equal(C.letter("(7up)"), "7");
  assert.equal(C.letter("🍎 apple"), "A");
  for (const none of ["", null, undefined, "🍎"])
    assert.equal(C.letter(none), "?");
});

test("the colour goes with the name", () => {
  assert.equal(C.colour("Rice"), C.colour(" rice "));
  for (const n of ["Rice", "", null, "🍎", "a".repeat(5000)])
    assert.ok(C.colour(n) >= 0 && C.colour(n) < C.COLOURS);
});

test("only a photo of this till or an https address is shown", () => {
  assert.equal(C.kind("data:image/jpeg;base64,AAAA"), "own");
  assert.equal(C.kind("https://res.cloudinary.com/x/r.jpg"), "online");
  for (const bad of [
    "",
    undefined,
    null,
    7,
    "http://a.b/c.jpg",
    "javascript:alert(1)",
    "data:text/html;base64,AAAA",
    "data:image/svg+xml;base64,AAAA",
  ])
    assert.equal(C.kind(bad), "none");
});

test("a small version is asked for first, then the photo itself", () => {
  const c = "https://res.cloudinary.com/shop/image/upload/v1/rice.jpg";
  assert.deepEqual(C.sources(c), [
    "https://res.cloudinary.com/shop/image/upload/c_fill,w_96,h_96,q_auto,f_jpg/v1/rice.jpg",
    c,
  ]);
  assert.deepEqual(C.sources("https://lh3.googleusercontent.com/d/ID=w1000"), [
    "https://lh3.googleusercontent.com/d/ID=s96",
    "https://lh3.googleusercontent.com/d/ID=w1000",
  ]);
  assert.deepEqual(
    C.sources("https://lh3.googleusercontent.com/d/ID")[0],
    "https://lh3.googleusercontent.com/d/ID=s96",
  );
  assert.deepEqual(C.sources("https://other.example/r.jpg"), [
    "https://other.example/r.jpg",
  ]);
});

test("the middle square of a picture", () => {
  assert.deepEqual(C.square(300, 100), { x: 100, y: 0, s: 100 });
  assert.deepEqual(C.square(100, 300), { x: 0, y: 100, s: 100 });
});

test("a pack button is unchanged without a photo", () => {
  const args = [
    { id: "a", name: "Rice" },
    { id: "k", name: "Carton", units: 12 },
    9,
  ];
  assert.match(
    W.packCard(...args),
    /^<button class="product-card pack" data-add-pack="a" data-pack="k"><strong>Rice/,
  );
  assert.match(
    W.packCard(...args, "<i></i>"),
    /class="product-card pack with-photo"[^>]*><i><\/i><strong>/,
  );
});
