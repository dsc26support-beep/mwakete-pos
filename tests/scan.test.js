const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../js/scan.js");

const type = (buf, text, start, gap, enter = true) => {
  let t = start;
  for (const ch of text) {
    buf.feed(ch, t);
    t += gap;
  }
  return enter ? buf.feed("Enter", t) : null;
};

test("a fast burst ending in Enter is a scan", () => {
  const b = S.createBuffer();
  assert.equal(type(b, "4006381333931", 1000, 8), "4006381333931");
});

test("slow typing is not a scan", () => {
  const b = S.createBuffer();
  assert.equal(type(b, "4006381333931", 1000, 200), null);
});

test("short bursts and spaces are not scans", () => {
  const b = S.createBuffer();
  assert.equal(type(b, "123", 0, 5), null);
  assert.equal(type(b, "ab cd ef", 0, 5), null);
});

test("typing before a scan does not leak into it", () => {
  const b = S.createBuffer();
  type(b, "hello", 0, 300, false);
  assert.equal(type(b, "5449000000996", 5000, 6), "5449000000996");
});

test("two scans in a row are separate", () => {
  const b = S.createBuffer();
  assert.equal(type(b, "11112222", 0, 5), "11112222");
  assert.equal(type(b, "33334444", 100, 5), "33334444");
});

test("control keys are ignored and Enter alone gives nothing", () => {
  const b = S.createBuffer();
  assert.equal(b.feed("Shift", 1), null);
  assert.equal(b.feed("Enter", 2), null);
});

test("clean strips control characters and caps length", () => {
  assert.equal(S.clean(" 12\u0000 34\n"), "12 34");
  assert.equal(S.clean("x".repeat(200)).length, S.MAX_CODE);
  assert.equal(S.clean(null), "");
});

test("duplicate camera frames count once", () => {
  const last = { code: "123456", at: 1000 };
  assert.equal(S.isDuplicate(last, "123456", 1500), true);
  assert.equal(S.isDuplicate(last, "123456", 2600), false);
  assert.equal(S.isDuplicate(last, "999999", 1100), false);
  assert.equal(S.isDuplicate(null, "1", 1), false);
});

test("camera support needs a detector, a camera and a secure page", () => {
  const det = function () {};
  const md = { getUserMedia() {} };
  assert.equal(
    S.cameraSupport({ BarcodeDetector: det, mediaDevices: md, secure: true })
      .ok,
    true,
  );
  assert.equal(S.cameraSupport({ mediaDevices: md, secure: true }).ok, false);
  // No built-in reader but WebAssembly: the bundled reader is used (iPhone, Firefox...)
  const b = S.cameraSupport({ wasm: true, mediaDevices: md, secure: true });
  assert.equal(b.ok, true);
  assert.equal(b.engine, "bundled");
  assert.equal(
    S.cameraSupport({
      BarcodeDetector: det,
      wasm: true,
      mediaDevices: md,
      secure: true,
    }).engine,
    "native",
  );
  assert.equal(S.cameraSupport({ wasm: true, secure: true }).ok, false); // no camera
  assert.equal(
    S.cameraSupport({ wasm: true, mediaDevices: md, secure: false }).ok,
    false,
  );
  assert.equal(
    S.cameraSupport({ mediaDevices: md, secure: true }).engine,
    "none",
  );
  assert.match(S.VENDOR.script, /vendor\/barcode-detector\.iife\.js$/);
  assert.match(S.VENDOR.wasm, /vendor\/zxing_reader\.wasm$/);
  assert.equal(
    S.cameraSupport({ BarcodeDetector: det, secure: true }).ok,
    false,
  );
  assert.equal(
    S.cameraSupport({ BarcodeDetector: det, mediaDevices: md, secure: false })
      .ok,
    false,
  );
});

test("unknown code becomes a new-product starting point", () => {
  assert.deepEqual(S.newProductFromCode(" 9310000000012 "), {
    sku: "9310000000012",
  });
  assert.equal(S.newProductFromCode("a b"), null);
  assert.equal(S.newProductFromCode(""), null);
});

test("internal SKU: MW- and five clear characters, never one that is taken", () => {
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const sku = S.newSku([]);
    assert.match(sku, /^MW-[2-9B-DF-HJKMNP-TV-Z]{5}$/);
    assert.ok(S.isOwnSku(sku));
    seen.add(sku);
  }
  assert.ok(seen.size > 495);
  // The dice give 0,0,0,0,0 first: that one is taken.
  const rolls = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1];
  assert.equal(S.newSku([{ id: "a", sku: "mw-22222" }], () => rolls.shift()), "MW-33333");
  for (const no of ["", null, "MW-7K4P", "MW-7K4P0", "9310000000012"]) assert.equal(S.isOwnSku(no), false);
});

test("who has this barcode: barcode, second barcode, pack; a 0 in front is the same one", () => {
  const list = [
    { id: "a", name: "Tea", sku: "012345678905" },
    { id: "b", name: "Rice", sku: "R", barcode: "555", packs: [{ id: "p", name: "Carton", sku: "777" }] },
  ];
  assert.equal(S.findByCode(list, "0012345678905").product.id, "a");
  assert.equal(S.findByCode(list, " 555 ").product.id, "b");
  assert.equal(S.findByCode(list, "777").pack.name, "Carton");
  assert.equal(S.findByCode(list, "555", "b"), null);
  assert.equal(S.findByCode(list, ""), null);
  assert.equal(S.sameCode("", ""), false);
  assert.equal(S.sameCode("0123", "123"), false); // only the 13-digit form of a 12-digit barcode
});
