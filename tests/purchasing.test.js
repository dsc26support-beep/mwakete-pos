const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../js/purchasing.js");

function fakeStore(names = ["settings", "suppliers"]) {
  const s = Object.fromEntries(names.map((n) => [n, new Map()]));
  return {
    s,
    async get(n, k) {
      return s[n].get(k);
    },
    async put(n, v) {
      s[n].set(v.key ?? v.id, structuredClone(v));
      return v;
    },
    async all(n) {
      return [...s[n].values()];
    },
    async remove(n, k) {
      s[n].delete(k);
    },
  };
}
const products = [
  {
    id: "rice",
    name: "Rice 1kg",
    sku: "RICE",
    price: 10,
    stock: 5,
    packs: [{ id: "ctn", name: "Carton", units: 24 }],
  },
  { id: "oil", name: "Oil 5L", price: 40, stock: 2 },
];
const line = (productId, qty, unitCost, extra = {}) => {
  const r = P.validateLine({ productId, qty, unitCost, ...extra }, products);
  assert.equal(r.ok, true, r.error);
  return r.line;
};
function orderedPo(over = {}) {
  const lines = [
    { ...line("rice", 100, 6.5), lineId: "L1" },
    { ...line("oil", 10, 30), lineId: "L2" },
  ];
  const d = P.buildDraft({
    id: "po1",
    supplier: { id: "s1", name: "Pacific Foods" },
    lines,
    notes: "",
    currency: "AUD",
    now: 1000,
  });
  return { ...P.markOrdered(d.po, "PO-ABCD-0001", 2000).po, ...over };
}
const rcpt = (poId, lines, createdAt = 3000, id = "r" + Math.random()) => ({
  id,
  poId,
  createdAt,
  lines,
});

/* ---- suppliers ---- */
test("suppliers: add, list sorted, remove; duplicates and bad input rejected", async () => {
  const s = fakeStore();
  assert.equal(
    (await P.addSupplier(s, { name: " Zed Foods " }, "a", 1)).ok,
    true,
  );
  assert.equal(
    (
      await P.addSupplier(
        s,
        { name: "Alpha", phone: "+686 73052765", notes: "weekly" },
        "b",
        2,
      )
    ).ok,
    true,
  );
  assert.deepEqual(
    (await P.listSuppliers(s)).map((x) => x.name),
    ["Alpha", "Zed Foods"],
  );
  for (const bad of [
    { name: "" },
    { name: "x".repeat(81) },
    { name: "zed foods" },
    { name: "N", phone: "abc" },
    { name: "N", notes: "n".repeat(201) },
    undefined,
  ])
    assert.equal(
      (await P.addSupplier(s, bad, "z")).ok,
      false,
      JSON.stringify(bad),
    );
  await P.removeSupplier(s, "a");
  assert.deepEqual(
    (await P.listSuppliers(s)).map((x) => x.id),
    ["b"],
  );
});

/* ---- lines and totals ---- */
test("a line takes the product name/sku, quantity in units and cost per unit", () => {
  const l = line("rice", 100, "6.50");
  assert.deepEqual(
    [l.productId, l.name, l.sku, l.qty, l.unitCost],
    ["rice", "Rice 1kg", "RICE", 100, 6.5],
  );
});
test("a pack multiplies the quantity into base units; the cost stays per unit", () => {
  const l = line("rice", 3, 6.5, { packId: "ctn" });
  assert.deepEqual([l.qty, l.unitCost], [72, 6.5]);
  assert.match(l.name, /3 x Carton of 24/);
  assert.equal(
    P.validateLine(
      { productId: "rice", qty: 3, unitCost: 1, packId: "nope" },
      products,
    ).ok,
    false,
  );
  assert.equal(
    P.validateLine(
      { productId: "rice", qty: 50000, unitCost: 1, packId: "ctn" },
      products,
    ).ok,
    false,
    "1.2m units is over the limit",
  );
});
test("invalid lines are rejected", () => {
  for (const bad of [
    {},
    { productId: "nope", qty: 1, unitCost: 1 },
    { productId: "rice", qty: 0, unitCost: 1 },
    { productId: "rice", qty: 1.5, unitCost: 1 },
    { productId: "rice", qty: 1e7, unitCost: 1 },
    { productId: "rice", qty: "x", unitCost: 1 },
    { productId: "rice", qty: 1, unitCost: "" },
    { productId: "rice", qty: 1, unitCost: -1 },
    { productId: "rice", qty: 1, unitCost: 1.005 },
    { productId: "rice", qty: 1, unitCost: 2e9 },
  ])
    assert.equal(P.validateLine(bad, products).ok, false, JSON.stringify(bad));
  assert.equal(
    P.validateLine({ productId: "rice", qty: 1, unitCost: 0 }, products).ok,
    true,
    "a free line (cost 0) is allowed",
  );
});
test("PO total is exact in cents (no float drift)", () => {
  assert.equal(P.poTotal([{ qty: 3, unitCost: 0.1 }]), 0.3);
  assert.equal(
    P.poTotal([
      { qty: 100, unitCost: 6.5 },
      { qty: 10, unitCost: 30 },
    ]),
    950,
  );
  assert.equal(P.poTotal([]), 0);
  assert.equal(
    P.poTotal([{ qty: 999999, unitCost: 999999.99 }]),
    999998990000.01,
  );
});

/* ---- drafts, ordering, numbering ---- */
test("buildDraft needs a supplier and lines, and computes the total", () => {
  assert.equal(
    P.buildDraft({ id: "p", supplier: null, lines: [line("oil", 1, 1)] }).ok,
    false,
  );
  assert.equal(
    P.buildDraft({ id: "p", supplier: { id: "s", name: "S" }, lines: [] }).ok,
    false,
  );
  assert.equal(
    P.buildDraft({
      id: "p",
      supplier: { id: "s", name: "S" },
      lines: [line("oil", 1, 1)],
      notes: "x".repeat(201),
    }).ok,
    false,
  );
  const l = line("oil", 2, 1);
  assert.equal(
    P.buildDraft({ id: "p", supplier: { id: "s", name: "S" }, lines: [l, l] })
      .ok,
    false,
    "duplicate line ids",
  );
  const ok = P.buildDraft({
    id: "p",
    supplier: { id: "s", name: "S" },
    lines: [line("oil", 2, 1.5)],
    notes: " hi ",
    currency: "AUD",
    now: 5,
  });
  assert.deepEqual(
    [ok.po.status, ok.po.total, ok.po.notes, ok.po.number, ok.po.createdAt],
    ["draft", 3, "hi", undefined, 5],
  );
});
test("an order total too large to be exact is rejected", () => {
  const big = {
    lineId: "a",
    productId: "rice",
    name: "R",
    qty: 1e6,
    unitCost: 1e9,
  };
  const r = P.buildDraft({
    id: "p",
    supplier: { id: "s", name: "S" },
    lines: [big, { ...big, lineId: "b" }],
  });
  assert.deepEqual([r.ok, r.error], [false, "The order total is too large."]);
  assert.equal(
    P.buildDraft({
      id: "p",
      supplier: { id: "s", name: "S" },
      lines: [{ ...big, qty: 1e5, unitCost: 1e5 }],
    }).ok,
    true,
  );
});
test("editing a draft keeps its original created date", () => {
  const d1 = P.buildDraft({
    id: "p",
    supplier: { id: "s", name: "S" },
    lines: [line("oil", 1, 1)],
    now: 5,
  });
  const d2 = P.buildDraft({
    id: "p",
    supplier: { id: "s", name: "S" },
    lines: [line("oil", 2, 1)],
    now: 99,
    existing: d1.po,
  });
  assert.equal(d2.po.createdAt, 5);
});
test("markOrdered freezes a draft with a number, and only a draft can be ordered", () => {
  const d = P.buildDraft({
    id: "p",
    supplier: { id: "s", name: "S" },
    lines: [line("oil", 1, 1)],
  }).po;
  const o = P.markOrdered(d, "PO-ABCD-0007", 50);
  assert.deepEqual(
    [o.po.status, o.po.number, o.po.orderedAt, o.po.syncStatus],
    ["ordered", "PO-ABCD-0007", 50, "pending"],
  );
  assert.equal(P.markOrdered(o.po, "PO-ABCD-0008").ok, false);
  assert.equal(P.markOrdered(d, "INV-ABCD-0001").ok, false);
});
test("PO numbers: PO-<code>-<seq>, shared device code, no reuse under concurrency", async () => {
  const s = fakeStore();
  s.s.settings.set("deviceCode", { key: "deviceCode", value: "WXYZ" });
  const nums = await Promise.all(
    Array.from({ length: 20 }, () => P.nextNumber(s)),
  );
  assert.equal(new Set(nums).size, 20);
  assert.ok(nums.every((n) => P.isValidNumber(n) && n.startsWith("PO-WXYZ-")));
  assert.equal(nums[0], "PO-WXYZ-0001");
  const fresh = fakeStore();
  assert.ok(P.isValidNumber(await P.nextNumber(fresh, () => 0.5)));
  assert.ok((await fresh.get("settings", "deviceCode")).value.length === 4);
});
test("isValidNumber rejects junk", () => {
  for (const bad of [
    "",
    "PO-",
    "po-ABCD-1",
    "PO-AB-1",
    "PO-ABCD-x",
    "INV-ABCD-1",
    "PO-ABCD-1; DROP",
    7,
  ])
    assert.equal(P.isValidNumber(bad), false, String(bad));
});

/* ---- derived status ---- */
test("status is derived: draft, ordered, partial, received", () => {
  const po = orderedPo();
  assert.equal(P.poState({ ...po, status: "draft" }, [], []).status, "draft");
  assert.equal(P.poState(po, [], []).status, "ordered");
  const part = P.poState(po, [rcpt("po1", [{ lineId: "L1", qty: 40 }])], []);
  assert.deepEqual(
    [part.status, part.outstanding, part.receivedUnits, part.orderedUnits],
    ["partial", { L1: 60, L2: 10 }, 40, 110],
  );
  const all = P.poState(
    po,
    [
      rcpt("po1", [
        { lineId: "L1", qty: 100 },
        { lineId: "L2", qty: 10 },
      ]),
    ],
    [],
  );
  assert.equal(all.status, "received");
});
test("receipts of other purchase orders are ignored", () => {
  assert.equal(
    P.poState(orderedPo(), [rcpt("other", [{ lineId: "L1", qty: 100 }])], [])
      .receivedUnits,
    0,
  );
});
test("two deliveries add up", () => {
  const st = P.poState(
    orderedPo(),
    [
      rcpt("po1", [{ lineId: "L1", qty: 30 }]),
      rcpt("po1", [
        { lineId: "L1", qty: 70 },
        { lineId: "L2", qty: 10 },
      ]),
    ],
    [],
  );
  assert.deepEqual([st.status, st.outstanding], ["received", { L1: 0, L2: 0 }]);
});
test("closed and cancelled come from events (latest wins) and stop receiving", () => {
  const po = orderedPo();
  const closed = P.poState(
    po,
    [rcpt("po1", [{ lineId: "L1", qty: 10 }])],
    [{ poId: "po1", type: "closed", createdAt: 5 }],
  );
  assert.deepEqual([closed.status, closed.open], ["closed", false]);
  const cancelled = P.poState(
    po,
    [],
    [{ poId: "po1", type: "cancelled", createdAt: 5 }],
  );
  assert.equal(cancelled.status, "cancelled");
  assert.equal(
    P.poState(
      po,
      [],
      [
        { poId: "po1", type: "closed", createdAt: 1 },
        { poId: "po1", type: "cancelled", createdAt: 9 },
      ],
    ).status,
    "cancelled",
  );
  assert.equal(
    P.poState(po, [], [{ poId: "OTHER", type: "closed", createdAt: 1 }]).status,
    "ordered",
  );
});
test("over-received lines are reported as over, with nothing negative outstanding", () => {
  const st = P.poState(
    orderedPo(),
    [rcpt("po1", [{ lineId: "L1", qty: 130 }])],
    [],
  );
  assert.deepEqual([st.over, st.outstanding.L1], [true, 0]);
});
test("what you can do in each state", () => {
  const po = orderedPo();
  const fresh = P.poState(po, [], []);
  assert.deepEqual(
    [P.canReceive(po, fresh), P.canClose(po, fresh), P.canCancel(po, fresh)],
    [true, true, true],
  );
  const part = P.poState(po, [rcpt("po1", [{ lineId: "L1", qty: 1 }])], []);
  assert.deepEqual(
    [P.canReceive(po, part), P.canClose(po, part), P.canCancel(po, part)],
    [true, true, false],
  );
  const done = P.poState(
    po,
    [
      rcpt("po1", [
        { lineId: "L1", qty: 100 },
        { lineId: "L2", qty: 10 },
      ]),
    ],
    [],
  );
  assert.deepEqual(
    [P.canReceive(po, done), P.canClose(po, done), P.canCancel(po, done)],
    [true, false, false],
    "a fully received order can still take an over-receipt, but not be closed or cancelled",
  );
  const draft = { ...po, status: "draft" };
  assert.deepEqual(
    [
      P.canReceive(draft, P.poState(draft, [], [])),
      P.canClose(draft, P.poState(draft, [], [])),
    ],
    [false, false],
  );
});

/* ---- receiving ---- */
test("a valid partial receipt", () => {
  const v = P.validateReceipt(orderedPo(), [], [], {
    lines: [
      { lineId: "L1", qty: "40" },
      { lineId: "L2", qty: "" },
    ],
    note: " first lorry ",
  });
  assert.equal(v.ok, true);
  assert.deepEqual(
    [v.value.lines, v.value.overReceipt, v.value.note],
    [[{ lineId: "L1", productId: "rice", qty: 40 }], false, "first lorry"],
  );
});
test("receiving more than outstanding is allowed but flagged and listed", () => {
  const po = orderedPo();
  const v = P.validateReceipt(
    po,
    [rcpt("po1", [{ lineId: "L1", qty: 90 }])],
    [],
    { lines: [{ lineId: "L1", qty: 25 }] },
  );
  assert.equal(v.ok, true);
  assert.deepEqual(
    [v.value.overReceipt, v.value.over.map((o) => [o.lineId, o.by])],
    [true, [["L1", 15]]],
  );
  assert.equal(
    P.validateReceipt(po, [], [], { lines: [{ lineId: "L1", qty: 100 }] }).value
      .overReceipt,
    false,
    "exactly the outstanding amount is not over",
  );
});
test("receipt validation rejects bad input and impossible states", () => {
  const po = orderedPo();
  for (const lines of [
    [],
    [{ lineId: "L1", qty: "0" }],
    [{ lineId: "NOPE", qty: 1 }],
    [{ lineId: "L1", qty: 1.5 }],
    [{ lineId: "L1", qty: -3 }],
    [{ lineId: "L1", qty: "x" }],
    [{ lineId: "L1", qty: 1e7 }],
  ])
    assert.equal(
      P.validateReceipt(po, [], [], { lines }).ok,
      false,
      JSON.stringify(lines),
    );
  assert.equal(
    P.validateReceipt(po, [], [], {
      lines: [{ lineId: "L1", qty: 1 }],
      note: "x".repeat(201),
    }).ok,
    false,
  );
  assert.match(
    P.validateReceipt({ ...po, status: "draft" }, [], [], {
      lines: [{ lineId: "L1", qty: 1 }],
    }).error,
    /Mark the order as ordered/,
  );
  assert.match(
    P.validateReceipt(po, [], [{ poId: "po1", type: "closed", createdAt: 1 }], {
      lines: [{ lineId: "L1", qty: 1 }],
    }).error,
    /closed/,
  );
  assert.match(
    P.validateReceipt(
      po,
      [],
      [{ poId: "po1", type: "cancelled", createdAt: 1 }],
      { lines: [{ lineId: "L1", qty: 1 }] },
    ).error,
    /cancelled/,
  );
  assert.equal(P.validateReceipt(po, [], [], undefined).ok, false);
});
test("buildReceipt carries the po id and number and starts pending", () => {
  const po = orderedPo();
  const r = P.buildReceipt(
    po,
    {
      lines: [{ lineId: "L1", productId: "rice", qty: 5 }],
      overReceipt: false,
      note: "n",
    },
    "r1",
    77,
  );
  assert.deepEqual(
    [r.id, r.poId, r.poNumber, r.createdAt, r.syncStatus, r.overReceipt],
    ["r1", "po1", "PO-ABCD-0001", 77, "pending", false],
  );
});
test("applyReceiptToProducts adds stock, remembers the last cost, and reports vanished products", () => {
  const po = orderedPo();
  const r = P.buildReceipt(
    po,
    {
      lines: [
        { lineId: "L1", productId: "rice", qty: 40 },
        { lineId: "L2", productId: "gone", qty: 3 },
      ],
      overReceipt: false,
      note: "",
    },
    "r1",
    99,
  );
  // Product L2 now points at a product that is not in the catalogue.
  const out = P.applyReceiptToProducts(products, po, r);
  assert.deepEqual(
    out.updates.map((p) => [p.id, p.stock, p.lastCost, p.updatedAt]),
    [["rice", 45, 6.5, 99]],
  );
  assert.deepEqual(out.missing, [po.lines[1].name]);
  assert.equal(products[0].stock, 5, "input products are not mutated");
});
test("two receipt lines for the same product add up in one update", () => {
  const po = orderedPo();
  const po2 = {
    ...po,
    lines: [
      ...po.lines,
      {
        lineId: "L3",
        productId: "rice",
        name: "Rice again",
        qty: 10,
        unitCost: 7,
      },
    ],
  };
  const r = P.buildReceipt(
    po2,
    {
      lines: [
        { lineId: "L1", productId: "rice", qty: 5 },
        { lineId: "L3", productId: "rice", qty: 2 },
      ],
      overReceipt: false,
      note: "",
    },
    "r1",
    1,
  );
  const out = P.applyReceiptToProducts(products, po2, r);
  assert.deepEqual(
    [out.updates.length, out.updates[0].stock, out.updates[0].lastCost],
    [1, 12, 7],
  );
});

/* ---- applying the server's answer ---- */
test("applyPurchasingResult: synced only when accepted; rejected flagged; unmentioned stay pending", () => {
  const rec = {
    orders: [{ id: "o1" }, { id: "o2" }, { id: "o3", syncError: "old" }],
    receipts: [{ id: "r1" }, { id: "r2" }],
    events: [{ id: "e1" }],
  };
  const out = P.applyPurchasingResult(rec, {
    acceptedPurchaseOrderIds: ["o1", "o3"],
    acceptedReceiptIds: ["r1"],
    acceptedEventIds: [],
    rejected: [
      {
        id: "o2",
        kind: "purchase_order",
        reason: "Invoice number already used",
      },
      { id: "r2", kind: "receipt", reason: "Unknown purchase order" },
    ],
  });
  assert.deepEqual(
    out.orders.map((o) => [o.id, o.syncStatus, o.syncError]),
    [
      ["o1", "synced", undefined],
      ["o2", "rejected", "Invoice number already used"],
      ["o3", "synced", undefined],
    ],
  );
  assert.deepEqual(
    out.receipts.map((r) => [r.id, r.syncStatus]),
    [
      ["r1", "synced"],
      ["r2", "rejected"],
    ],
  );
  assert.deepEqual(out.events, [], "e1 was not mentioned: stays pending");
});
test("applyPurchasingResult: kinds are not confused, empty/odd results change nothing, reasons capped", () => {
  const out = P.applyPurchasingResult(
    { orders: [{ id: "same" }], receipts: [{ id: "same" }], events: [] },
    { rejected: [{ id: "same", kind: "receipt", reason: "x".repeat(500) }] },
  );
  assert.deepEqual(
    [
      out.orders.length,
      out.receipts[0].syncStatus,
      out.receipts[0].syncError.length,
    ],
    [0, "rejected", 200],
  );
  assert.deepEqual(P.applyPurchasingResult(undefined, undefined), {
    orders: [],
    receipts: [],
    events: [],
  });
  assert.deepEqual(P.applyPurchasingResult({ orders: [{ id: "a" }] }, {}), {
    orders: [],
    receipts: [],
    events: [],
  });
});

/* ---- text and HTML ---- */
test("PO text shows lines, totals, progress and the unconfirmed status", () => {
  const po = { ...orderedPo(), syncStatus: "pending" };
  const st = P.poState(po, [rcpt("po1", [{ lineId: "L1", qty: 40 }])], []);
  const t = P.buildPoText(po, st, { name: "Trade Shop" });
  assert.match(t, /Trade Shop/);
  assert.match(t, /PURCHASE ORDER PO-ABCD-0001/);
  assert.match(t, /Supplier: Pacific Foods/);
  assert.match(t, /100 x Rice 1kg\s+650\.00/);
  assert.match(t, /received 40 of 100/);
  assert.match(t, /TOTAL AUD\s+950\.00/);
  assert.match(t, /Status: Part received/);
  assert.match(t, /Pending: not yet confirmed/);
});
test("draft and rejected PO text", () => {
  const d = { ...orderedPo(), status: "draft", number: undefined };
  const t = P.buildPoText(d, P.poState(d, [], []), {});
  assert.match(t, /PURCHASE ORDER \(DRAFT\)/);
  assert.ok(!/Sync:/.test(t));
  const r = P.buildPoText(
    { ...orderedPo(), syncStatus: "rejected", syncError: "Ledger not enabled" },
    P.poState(orderedPo(), [], []),
    {},
  );
  assert.match(r, /REJECTED/);
  assert.match(r, /Reason: Ledger not enabled/);
});
test("HTML builders escape all text", () => {
  const evil = "<img src=x onerror=alert(1)>";
  const po = {
    ...orderedPo(),
    id: '"><b>',
    supplierName: evil,
    number: "PO-ABCD-0001",
    syncStatus: "rejected",
    syncError: evil,
  };
  const st = P.poState(po, [], []);
  for (const html of [
    P.poRow(po, st),
    P.supplierRow({ id: '"><b>', name: evil, phone: evil, notes: evil }),
    P.draftLineRow({ qty: 1, name: evil, unitCost: 1 }, 0),
    P.receiveRows(
      { ...po, lines: [{ lineId: '"><b>', name: evil, qty: 1, unitCost: 1 }] },
      { received: {}, outstanding: { '"><b>': 1 } },
    ),
  ])
    assert.ok(
      !html.includes("<img") && !html.includes("<b>"),
      html.slice(0, 80),
    );
});
test("receive rows prefill the outstanding amount", () => {
  const po = orderedPo();
  const html = P.receiveRows(
    po,
    P.poState(po, [rcpt("po1", [{ lineId: "L1", qty: 40 }])], []),
  );
  assert.match(html, /data-recv-line="L1" value="60"/);
  assert.match(html, /40 of 100 received/);
});
