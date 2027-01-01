const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../js/labels.js");

/* Reads a drawing back: the bars and spaces as widths. */
function widths(text) {
  const { path } = L.barcode(text);
  const bars = [...path.matchAll(/M(\d+) 0h(\d+)v1h-\d+z/g)].map((m) => [
    +m[1],
    +m[2],
  ]);
  const out = [];
  bars.forEach(([x, w], i) => {
    if (i) out.push(x - bars[i - 1][0] - bars[i - 1][1]);
    out.push(w);
  });
  return out;
}

test("Code 128: the symbols and the check number", () => {
  assert.deepEqual(L.symbols("PJJ123C").slice(0, 2), [104, 48]);
  assert.equal(L.symbols("PJJ123C").at(-2), 55); // the worked example of the standard, with start B
  assert.deepEqual(L.symbols("1234").slice(0, 3), [105, 12, 34]);
  assert.deepEqual(L.symbols("12345").slice(0, 5), [105, 12, 34, 100, 21]);
  assert.equal(L.symbols(""), null);
  assert.equal(L.symbols("café"), null);
});

test("every symbol is 11 wide, and the stop 13", () => {
  for (let i = 32; i < 127; i++) {
    const w = widths("A" + String.fromCharCode(i));
    assert.equal(
      w.reduce((a, b) => a + b, 0),
      4 * 11 + 13,
      String.fromCharCode(i),
    );
  }
  for (let i = 0; i < 100; i++) {
    const w = widths("00" + String(i).padStart(2, "0"));
    assert.equal(
      w.slice(12, 18).reduce((a, b) => a + b, 0),
      11,
      "pair " + i,
    );
  }
});

test("usual codes fit on every paper, a long one only on a larger one", () => {
  for (const p of Object.values(L.PAPER))
    for (const c of ["MW-7K4P2", "9300675024235", "12345670"])
      assert.ok(L.barcodeWidth(c, p) >= 20, c + " " + p.title);
  const long = "ABCDEFGHIJKL-123456";
  assert.equal(L.barcodeWidth(long, L.PAPER["40x30"]), 0);
  assert.ok(L.barcodeWidth(long, L.PAPER.a4) > 0);
});

const tea = {
  id: "p1",
  name: "Tea",
  sku: "93001",
  unit: "box",
  packs: [{ id: "pack1", name: "Carton", units: 24 }],
};
const price = (p, k) => (k ? 40 : 2);

test("a carton is a line of its own, with its own code and price", () => {
  const [one, carton] = L.lines([tea], { price });
  assert.deepEqual(
    [one.size, one.code, one.price, one.qty],
    ["per box", "93001", 2, 1],
  );
  assert.deepEqual(
    [carton.size, carton.code, carton.price, carton.qty],
    ["Carton × 24", "", 40, 0],
  );
});

test("what stops a print", () => {
  const list = L.lines([tea], { price });
  assert.equal(L.problem(list, L.PAPER.a4), "");
  list[1].qty = 1;
  assert.match(L.problem(list, L.PAPER.a4), /Tea Carton × 24" has no code yet/);
  list[0].qty = list[1].qty = 0;
  assert.match(L.problem(list, L.PAPER.a4), /how many/);
  list[0].qty = L.MAX + 1;
  assert.match(L.problem(list, L.PAPER.a4), /At most/);
});

test("pages: 24 on a sheet, used places stay empty, one on a small label", () => {
  const [l] = L.lines([tea], { price });
  l.qty = 25;
  assert.deepEqual(
    L.pages([l], L.PAPER.a4).map((p) => p.length),
    [24, 1],
  );
  const used = L.pages([l], L.PAPER.a4, 5);
  assert.deepEqual(
    [used[0].slice(0, 4), used[0].filter(Boolean).length, used[1].length],
    [[null, null, null, null], 20, 5],
  );
  assert.equal(L.pages([l], L.PAPER["40x30"], 5).length, 25);
  assert.match(L.print([l], "40x30", {}).page, /size:40mm 30mm/);
  assert.match(L.print([l], "a4", {}).page, /size:A4 portrait/);
});

test("a name cannot put code on the label, and numbers are whole", () => {
  const l = { name: "<img src=x>", code: "A1B2", price: 1, size: '"', qty: 1 };
  const out = L.html(l, L.PAPER.a4, "<b>Shop");
  assert.ok(!/<img|<b>Shop/.test(out));
  assert.deepEqual(
    ["", "-3", "2.9", "5000", "x"].map(L.count),
    [0, 0, 2, 999, 0],
  );
});
