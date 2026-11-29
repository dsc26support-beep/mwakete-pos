const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./helpers/gas.js");

const ON = { LEDGER_ENABLED: "true" };
const lines = () => [
  {
    lineId: "L1",
    productId: "rice",
    name: "Rice 1kg",
    qty: 100,
    unitCost: 6.5,
  },
  { lineId: "L2", productId: "oil", name: "Oil 5L", qty: 10, unitCost: 30 },
];
const po = (o = {}) => ({
  id: "po1",
  number: "PO-ABCD-0001",
  supplierId: "s1",
  supplierName: "Pacific Foods",
  createdAt: 1000,
  orderedAt: 2000,
  currency: "AUD",
  total: 950,
  lines: lines(),
  notes: "",
  ...o,
});
const rc = (o = {}) => ({
  id: "r1",
  poId: "po1",
  poNumber: "PO-ABCD-0001",
  createdAt: 3000,
  lines: [{ lineId: "L1", productId: "rice", qty: 40 }],
  overReceipt: false,
  note: "",
  ...o,
});
const ev = (o = {}) => ({
  id: "e1",
  poId: "po1",
  type: "closed",
  createdAt: 5000,
  ...o,
});
const sync = (extra) => ({
  type: "pos_sync",
  schemaVersion: 2,
  transactions: [],
  payments: [],
  customers: [],
  ...extra,
});

/* ---- the owner's switch ---- */
test("with the ledger OFF, purchasing records are rejected and no purchasing sheet is created", () => {
  const { post, rows } = load();
  const r = post(
    sync({ purchaseOrders: [po()], receipts: [rc()], poEvents: [ev()] }),
  );
  assert.equal(r.ok, true);
  assert.deepEqual(
    [r.acceptedPurchaseOrderIds, r.acceptedReceiptIds, r.acceptedEventIds],
    [[], [], []],
  );
  assert.deepEqual(r.rejected.map((x) => x.kind).sort(), [
    "po_event",
    "purchase_order",
    "receipt",
  ]);
  for (const x of r.rejected) assert.match(x.reason, /Ledger not enabled/);
  for (const n of ["PurchaseOrders", "Receipts", "PoEvents", "StockMovements"])
    assert.equal(rows(n), null, n);
});
test("a request without purchasing records creates no purchasing sheets even when the ledger is on", () => {
  const { post, rows } = load({ props: ON });
  post(sync({}));
  for (const n of ["PurchaseOrders", "Receipts", "PoEvents", "StockMovements"])
    assert.equal(rows(n), null, n);
});

/* ---- purchase orders ---- */
test("an order is stored as an immutable snapshot", () => {
  const { post, rows } = load({ props: ON });
  const r = post(sync({ purchaseOrders: [po({ notes: "ring first" })] }));
  assert.deepEqual([r.acceptedPurchaseOrderIds, r.rejected], [["po1"], []]);
  const row = rows("PurchaseOrders")[1];
  assert.deepEqual(
    [row[0], row[1], row[2], row[3], row[6], row[7], row[9]],
    ["PO-ABCD-0001", "po1", "s1", "Pacific Foods", "AUD", 950, "ring first"],
  );
  assert.deepEqual(
    JSON.parse(row[8]).map((l) => [l.lineId, l.qty, l.unitCost]),
    [
      ["L1", 100, 6.5],
      ["L2", 10, 30],
    ],
  );
});
test("a tampered total, bad number, or invalid line is rejected and nothing is stored", () => {
  const cases = [
    po({ total: 949.99 }),
    po({ total: 1000 }),
    po({ number: "PO-1" }),
    po({ number: "INV-ABCD-0001" }),
    po({ id: "" }),
    po({ supplierName: "" }),
    po({ supplierName: "x".repeat(81) }),
    po({ lines: [] }),
    po({ lines: "x" }),
    po({ createdAt: "x" }),
    po({ notes: "x".repeat(201) }),
    po({ lines: [{ ...lines()[0], qty: 0 }] }),
    po({ lines: [{ ...lines()[0], qty: 1.5 }] }),
    po({ lines: [{ ...lines()[0], unitCost: -1 }] }),
    po({ lines: [{ ...lines()[0], unitCost: 1.005 }] }),
    po({ lines: [lines()[0], lines()[0]] }),
    po({ lines: [{ ...lines()[0], lineId: "" }] }),
    po({ lines: [{ ...lines()[0], productId: "" }] }),
    po({ lines: [{ ...lines()[0], name: "" }] }),
    null,
  ];
  for (const c of cases) {
    const { post, rows } = load({ props: ON });
    const r = post(sync({ purchaseOrders: [c] }));
    assert.deepEqual(
      r.acceptedPurchaseOrderIds,
      [],
      JSON.stringify(c)?.slice(0, 60),
    );
    assert.equal(r.rejected.length, 1);
    assert.equal(rows("PurchaseOrders").length, 1, "only the header");
  }
});
test("an order total too large to be exact is rejected", () => {
  const big = [
    {
      lineId: "A",
      productId: "p",
      name: "N",
      qty: 1000000,
      unitCost: 999999999,
    },
    {
      lineId: "B",
      productId: "p",
      name: "N",
      qty: 1000000,
      unitCost: 999999999,
    },
  ];
  const { post } = load({ props: ON });
  assert.match(
    post(sync({ purchaseOrders: [po({ lines: big, total: 2e15 })] }))
      .rejected[0].reason,
    /too large/,
  );
});
test("re-sending an order is idempotent; the same id with different content is rejected", () => {
  const { post, rows } = load({ props: ON });
  post(sync({ purchaseOrders: [po()] }));
  assert.deepEqual(
    post(sync({ purchaseOrders: [po()] })).acceptedPurchaseOrderIds,
    ["po1"],
  );
  assert.equal(rows("PurchaseOrders").length, 2);
  const changed = po({
    lines: [{ ...lines()[0], qty: 101 }, lines()[1]],
    total: 956.5,
  });
  assert.match(
    post(sync({ purchaseOrders: [changed] })).rejected[0].reason,
    /different content/,
  );
});
test("a reused PO number with a different id is rejected", () => {
  const { post, rows } = load({ props: ON });
  post(sync({ purchaseOrders: [po()] }));
  const r = post(sync({ purchaseOrders: [po({ id: "po2" })] }));
  assert.match(r.rejected[0].reason, /already used/);
  assert.equal(rows("PurchaseOrders").length, 2);
});

/* ---- deliveries ---- */
test("a partial delivery is stored and writes one stock movement per line", () => {
  const { post, rows } = load({ props: ON });
  post(sync({ purchaseOrders: [po()] }));
  const r = post(
    sync({
      receipts: [
        rc({
          lines: [
            { lineId: "L1", productId: "rice", qty: 40 },
            { lineId: "L2", productId: "oil", qty: 4 },
          ],
        }),
      ],
    }),
  );
  assert.deepEqual([r.acceptedReceiptIds, r.rejected], [["r1"], []]);
  assert.deepEqual(
    [
      rows("Receipts")[1][0],
      rows("Receipts")[1][1],
      rows("Receipts")[1][2],
      rows("Receipts")[1][5],
    ],
    ["r1", "po1", "PO-ABCD-0001", ""],
  );
  assert.deepEqual(
    rows("StockMovements")
      .slice(1)
      .map((m) => [m[0], m[1], m[2], m[3], m[4], m[5], m[6]]),
    [
      [
        "r1:L1",
        "rice",
        "Rice 1kg",
        40,
        "purchase_receipt",
        "r1",
        "PO-ABCD-0001",
      ],
      ["r1:L2", "oil", "Oil 5L", 4, "purchase_receipt", "r1", "PO-ABCD-0001"],
    ],
  );
});
test("an order and its deliveries and events can arrive in one request (orders first)", () => {
  const { post } = load({ props: ON });
  const r = post(
    sync({
      events: [],
      purchaseOrders: [po()],
      receipts: [rc()],
      poEvents: [ev()],
    }),
  );
  assert.deepEqual(
    [
      r.acceptedPurchaseOrderIds,
      r.acceptedReceiptIds,
      r.acceptedEventIds,
      r.rejected,
    ],
    [["po1"], ["r1"], ["e1"], []],
  );
});
test("two deliveries add up; a third that exceeds the order is rejected unless flagged as an over-receipt", () => {
  const { post, rows } = load({ props: ON });
  post(sync({ purchaseOrders: [po()] }));
  assert.deepEqual(
    post(
      sync({
        receipts: [
          rc({
            id: "r1",
            lines: [{ lineId: "L1", productId: "rice", qty: 60 }],
          }),
        ],
      }),
    ).acceptedReceiptIds,
    ["r1"],
  );
  assert.deepEqual(
    post(
      sync({
        receipts: [
          rc({
            id: "r2",
            lines: [{ lineId: "L1", productId: "rice", qty: 40 }],
          }),
        ],
      }),
    ).acceptedReceiptIds,
    ["r2"],
  );
  const over = post(
    sync({
      receipts: [
        rc({ id: "r3", lines: [{ lineId: "L1", productId: "rice", qty: 1 }] }),
      ],
    }),
  );
  assert.deepEqual(over.acceptedReceiptIds, []);
  assert.match(over.rejected[0].reason, /More received than ordered/);
  const flagged = post(
    sync({
      receipts: [
        rc({
          id: "r4",
          overReceipt: true,
          lines: [{ lineId: "L1", productId: "rice", qty: 3 }],
        }),
      ],
    }),
  );
  assert.deepEqual(flagged.acceptedReceiptIds, ["r4"]);
  assert.equal(
    rows("Receipts")[3][5],
    "YES",
    "the over-receipt is flagged in the Sheet",
  );
  assert.equal(rows("StockMovements").length, 4);
});
test("deliveries are judged oldest first, whatever order the browser lists them in (an over-receipt is flagged on the LATER one)", () => {
  const { post } = load({ props: ON });
  post(sync({ purchaseOrders: [po()] }));
  const first = rc({
    id: "r-first",
    createdAt: 3000,
    lines: [{ lineId: "L1", productId: "rice", qty: 20 }],
  });
  const second = rc({
    id: "r-second",
    createdAt: 4000,
    overReceipt: true,
    lines: [{ lineId: "L1", productId: "rice", qty: 85 }],
  }); // 20 + 85 = 105 > 100
  const r = post(sync({ receipts: [second, first] })); // listed newest first, as a random-key store might
  assert.deepEqual(
    [r.acceptedReceiptIds.slice().sort(), r.rejected],
    [["r-first", "r-second"], []],
  );
});
test("a later delivery that needs the over-receipt flag is rejected without it, even when listed first", () => {
  const { post } = load({ props: ON });
  post(sync({ purchaseOrders: [po()] }));
  const first = rc({
    id: "r-first",
    createdAt: 3000,
    lines: [{ lineId: "L1", productId: "rice", qty: 20 }],
  });
  const second = rc({
    id: "r-second",
    createdAt: 4000,
    overReceipt: false,
    lines: [{ lineId: "L1", productId: "rice", qty: 85 }],
  });
  const r = post(sync({ receipts: [second, first] }));
  assert.deepEqual(
    [r.acceptedReceiptIds, r.rejected.map((x) => x.id)],
    [["r-first"], ["r-second"]],
  );
  assert.match(r.rejected[0].reason, /More received than ordered/);
});
test("re-sending a delivery is idempotent: accepted again, stored once, movements once", () => {
  const { post, rows } = load({ props: ON });
  post(sync({ purchaseOrders: [po()] }));
  post(sync({ receipts: [rc()] }));
  assert.deepEqual(post(sync({ receipts: [rc()] })).acceptedReceiptIds, ["r1"]);
  assert.deepEqual(
    [rows("Receipts").length, rows("StockMovements").length],
    [2, 2],
  );
});
test("a retry completes partly written movements (receipt row present, a movement row missing)", () => {
  const first = load({ props: ON });
  first.post(sync({ purchaseOrders: [po()] }));
  const two = rc({
    lines: [
      { lineId: "L1", productId: "rice", qty: 40 },
      { lineId: "L2", productId: "oil", qty: 4 },
    ],
  });
  first.post(sync({ receipts: [two] }));
  const sheets = {
    PurchaseOrders: first.rows("PurchaseOrders"),
    Receipts: first.rows("Receipts"),
    PoEvents: [["Event ID", "PO ID", "Type", "Created At"]],
    StockMovements: first.rows("StockMovements").slice(0, 2),
  };
  const { post, rows } = load({ props: ON, sheets });
  const r = post(sync({ receipts: [two] }));
  assert.deepEqual(r.acceptedReceiptIds, ["r1"]);
  assert.equal(rows("Receipts").length, 2, "receipt not duplicated");
  assert.deepEqual(
    rows("StockMovements")
      .slice(1)
      .map((m) => m[0]),
    ["r1:L1", "r1:L2"],
  );
});
test("a delivery with ONE bad line writes nothing at all (all or nothing)", () => {
  const { post, rows } = load({ props: ON });
  post(sync({ purchaseOrders: [po()] }));
  const r = post(
    sync({
      receipts: [
        rc({
          lines: [
            { lineId: "L1", productId: "rice", qty: 40 },
            { lineId: "L2", productId: "oil", qty: 11 },
          ],
        }),
      ],
    }),
  );
  assert.deepEqual(r.acceptedReceiptIds, []);
  assert.equal(rows("Receipts").length, 1);
  assert.equal(rows("StockMovements").length, 1);
});
test("invalid deliveries are rejected: unknown order, unknown line, wrong product, duplicates, bad quantities", () => {
  const cases = [
    [rc({ poId: "nope" }), /Unknown purchase order/],
    [
      rc({ lines: [{ lineId: "L9", productId: "rice", qty: 1 }] }),
      /not on this purchase order/,
    ],
    [
      rc({ lines: [{ lineId: "L1", productId: "oil", qty: 1 }] }),
      /Product does not match/,
    ],
    [
      rc({
        lines: [
          { lineId: "L1", productId: "rice", qty: 1 },
          { lineId: "L1", productId: "rice", qty: 1 },
        ],
      }),
      /duplicate/,
    ],
    [
      rc({ lines: [{ lineId: "L1", productId: "rice", qty: 0 }] }),
      /Invalid quantity/,
    ],
    [
      rc({ lines: [{ lineId: "L1", productId: "rice", qty: 1.5 }] }),
      /Invalid quantity/,
    ],
    [rc({ lines: [] }), /Invalid delivery lines/],
    [rc({ id: "" }), /Invalid delivery/],
    [rc({ createdAt: "x" }), /Invalid date/],
    [rc({ note: "x".repeat(201) }), /Note is too long/],
    [rc({ overReceipt: "yes" }), /over-receipt flag/],
    [null, /Invalid delivery/],
  ];
  for (const [c, re] of cases) {
    const { post, rows } = load({ props: ON });
    post(sync({ purchaseOrders: [po()] }));
    const r = post(sync({ receipts: [c] }));
    assert.deepEqual(r.acceptedReceiptIds, [], JSON.stringify(c)?.slice(0, 60));
    assert.match(r.rejected[0].reason, re);
    assert.equal(rows("Receipts").length, 1);
  }
});

/* ---- close / cancel events ---- */
test("closing an order stops later deliveries but accepts deliveries made before it was closed", () => {
  const { post } = load({ props: ON });
  post(sync({ purchaseOrders: [po()] }));
  assert.deepEqual(
    post(sync({ poEvents: [ev({ createdAt: 5000 })] })).acceptedEventIds,
    ["e1"],
  );
  assert.match(
    post(sync({ receipts: [rc({ id: "late", createdAt: 6000 })] })).rejected[0]
      .reason,
    /closed before the delivery/,
  );
  assert.deepEqual(
    post(sync({ receipts: [rc({ id: "early", createdAt: 4000 })] }))
      .acceptedReceiptIds,
    ["early"],
  );
});
test("an order that has received goods cannot be cancelled; one that has not can be", () => {
  const a = load({ props: ON });
  a.post(sync({ purchaseOrders: [po()], receipts: [rc()] }));
  assert.match(
    a.post(sync({ poEvents: [ev({ type: "cancelled" })] })).rejected[0].reason,
    /cannot be cancelled/,
  );
  const b = load({ props: ON });
  b.post(sync({ purchaseOrders: [po()] }));
  assert.deepEqual(
    b.post(sync({ poEvents: [ev({ type: "cancelled" })] })).acceptedEventIds,
    ["e1"],
  );
});
test("events: idempotent by id, a second different event is rejected, unknown order and bad type rejected", () => {
  const { post, rows } = load({ props: ON });
  post(sync({ purchaseOrders: [po()] }));
  post(sync({ poEvents: [ev()] }));
  assert.deepEqual(post(sync({ poEvents: [ev()] })).acceptedEventIds, ["e1"]);
  assert.equal(rows("PoEvents").length, 2);
  assert.match(
    post(sync({ poEvents: [ev({ id: "e2", type: "cancelled" })] })).rejected[0]
      .reason,
    /already closed/,
  );
  for (const bad of [
    ev({ id: "e9", poId: "nope" }),
    ev({ id: "e9", type: "deleted" }),
    ev({ id: "" }),
    ev({ id: "e9", createdAt: "x" }),
    null,
  ])
    assert.equal(
      post(sync({ poEvents: [bad] })).acceptedEventIds.length,
      0,
      JSON.stringify(bad),
    );
});

/* ---- batches ---- */
test("purchasing records are accepted or rejected one by one", () => {
  const { post, rows } = load({ props: ON });
  const r = post(
    sync({
      purchaseOrders: [
        po(),
        po({ id: "bad", number: "PO-ABCD-0002", total: 1 }),
        po({ id: "po3", number: "PO-ABCD-0003" }),
      ],
      receipts: [rc(), rc({ id: "rbad", poId: "bad" })],
    }),
  );
  assert.deepEqual(r.acceptedPurchaseOrderIds, ["po1", "po3"]);
  assert.deepEqual(r.acceptedReceiptIds, ["r1"]);
  assert.deepEqual(r.rejected.map((x) => [x.id, x.kind]).sort(), [
    ["bad", "purchase_order"],
    ["rbad", "receipt"],
  ]);
  assert.equal(rows("PurchaseOrders").length, 3);
});
test("oversize purchasing batches fail the whole request; sales and invoices are unaffected by purchasing records", () => {
  const { post } = load({ props: ON });
  assert.equal(
    post(sync({ purchaseOrders: Array.from({ length: 101 }, () => ({})) })).ok,
    false,
  );
  const plain = {
    id: "k1",
    createdAt: 1,
    currency: "AUD",
    paymentMethod: "cash",
    total: 10,
    items: [{ unitPrice: 5, quantity: 2 }],
  };
  const r = post(
    sync({
      transactions: [plain],
      purchaseOrders: [po()],
      receipts: [rc({ poId: "nope" })],
    }),
  );
  assert.deepEqual(
    [r.acceptedIds, r.acceptedPurchaseOrderIds, r.rejected.length],
    [["k1"], ["po1"], 1],
  );
});
