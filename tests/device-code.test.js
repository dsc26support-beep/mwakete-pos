// Device code on invoice numbers: new codes are longer and use the secure random generator; existing codes are kept.
const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../js/invoices.js");

function fakeStore() {
  const rows = new Map();
  return {
    rows,
    async get(s, k) {
      assert.equal(s, "settings");
      return rows.get(k);
    },
    async put(s, v) {
      assert.equal(s, "settings");
      rows.set(v.key, structuredClone(v));
      return v;
    },
  };
}

test("a new device gets a 6-character code from the allowed letters and digits", async () => {
  const s = fakeStore();
  const n = await I.nextInvoiceNumber(s);
  const code = s.rows.get("deviceCode").value;
  assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  assert.equal(n, "INV-" + code + "-0001");
  assert.ok(I.isValidNumber(n));
});

test("new codes do not come from Math.random", () => {
  const real = Math.random;
  Math.random = () => {
    throw new Error("Math.random must not be used for device codes");
  };
  try {
    const code = I.randomCode();
    assert.equal(code.length, 6);
    assert.match(code, /^[A-Z2-9]+$/);
  } finally {
    Math.random = real;
  }
});

test("every character is reachable and the mapping is even", () => {
  const seen = new Set();
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let i = 0; i < chars.length; i++) {
    // A generator value in the middle of each 1/32 slice must give exactly that character.
    const code = I.randomCode(1, () => (i + 0.5) / chars.length);
    assert.equal(code, chars[i]);
    seen.add(code);
  }
  assert.equal(seen.size, 32);
  assert.equal(
    I.randomCode(1, () => 0.999999999),
    "9",
  );
  assert.equal(
    I.randomCode(1, () => 0),
    "A",
  );
});

test("codes drawn in quick succession are different", () => {
  const codes = new Set(Array.from({ length: 200 }, () => I.randomCode()));
  // 200 draws from about a billion possibilities: a repeat here would mean a broken generator.
  assert.equal(codes.size, 200);
});

test("an existing shorter code is kept, so old invoice numbers stay valid", async () => {
  for (const old of ["AB12", "XYZ", "ABCDEFGH"]) {
    const s = fakeStore();
    s.rows.set("deviceCode", { key: "deviceCode", value: old });
    s.rows.set("invoiceSeq", { key: "invoiceSeq", value: 9 });
    const n = await I.nextInvoiceNumber(s);
    assert.equal(n, "INV-" + old + "-0010");
    assert.equal(s.rows.get("deviceCode").value, old, "code not changed");
    assert.ok(I.isValidNumber(n));
  }
});

test("numbers from old and new devices never clash and the sequence continues", async () => {
  const oldDev = fakeStore();
  oldDev.rows.set("deviceCode", { key: "deviceCode", value: "AB12" });
  const newDev = fakeStore();
  const a = await I.nextInvoiceNumber(oldDev);
  const b = await I.nextInvoiceNumber(newDev);
  const c = await I.nextInvoiceNumber(newDev);
  assert.notEqual(a, b);
  assert.ok(c.endsWith("-0002"));
});

test("whichever numbering runs first, a new device gets one secure 6-character code shared by all", async () => {
  const R = require("../js/refunds.js");
  const S = require("../js/stock.js");
  const T = require("../js/txn.js");
  const starters = {
    invoice: (s) => I.nextInvoiceNumber(s),
    credit: (s) => R.nextCreditNumber(s),
    purchase: (s) => S.nextNumber(s, "PO", "poSeq"),
    receipt: (s) => T.nextReceiptNumber(s),
  };
  const real = Math.random;
  Math.random = () => {
    throw new Error("Math.random must not be used for device codes");
  };
  try {
    for (const [name, start] of Object.entries(starters)) {
      const s = fakeStore();
      const first = await start(s);
      const code = s.rows.get("deviceCode").value;
      assert.match(code, /^[A-Z2-9]{6}$/, name + " made a 6-character code");
      for (const [other, next] of Object.entries(starters)) {
        assert.ok(
          (await next(s)).includes("-" + code + "-"),
          other + " reuses the code made by " + name,
        );
      }
      assert.ok(first.includes("-" + code + "-"));
    }
  } finally {
    Math.random = real;
  }
});

test("an existing short code is kept by every numbering", async () => {
  const R = require("../js/refunds.js");
  const S = require("../js/stock.js");
  const T = require("../js/txn.js");
  const s = fakeStore();
  s.rows.set("deviceCode", { key: "deviceCode", value: "AB12" });
  assert.ok((await R.nextCreditNumber(s)).startsWith("CN-AB12-"));
  assert.ok((await S.nextNumber(s, "QT", "quoteSeq")).startsWith("QT-AB12-"));
  assert.ok((await T.nextReceiptNumber(s)).startsWith("R-AB12-"));
  assert.equal(s.rows.get("deviceCode").value, "AB12");
});

test("the server's number pattern accepts the new longer codes", async () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const gs = fs.readFileSync(
    path.join(__dirname, "../google-apps-script/Code.gs"),
    "utf8",
  );
  const m = gs.match(/\/\^INV-\[A-Z0-9\]\{(\d+),(\d+)\}-\\d\{1,9\}\$\//);
  assert.ok(m, "server pattern found");
  assert.ok(6 >= Number(m[1]) && 6 <= Number(m[2]));
});
