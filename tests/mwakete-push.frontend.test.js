/* Frontend half of the Integration Hub push (js/integrations/mwakete-push.js):
 * build the hub `sale` event from a POS sale, and push synced-but-not-pushed
 * sales through the POS backend. Pure/dependency-injected — no DB or network. */
const test = require("node:test");
const assert = require("node:assert/strict");
const MwaketePush = require("../js/integrations/mwakete-push.js");

const products = [
  {
    id: "p1",
    name: "Rice 1kg",
    sku: "RICE1",
    barcode: "999",
    mwaketeVariantId: "var_1",
  },
  { id: "p2", name: "Soap", sku: "", barcode: "888" },
];
const getProduct = (id) => products.find((p) => p.id === id) || null;

test("buildSaleEvent maps lines with identifiers, never name-only", () => {
  const sale = {
    id: "s1",
    createdAt: 1000,
    total: 7.5,
    paymentMethod: "cash",
    items: [
      { productId: "p1", name: "Rice 1kg", unitPrice: 2.5, quantity: 2 },
      { productId: "p2", name: "Soap", unitPrice: 2.5, quantity: 1 },
    ],
  };
  const ev = MwaketePush.buildSaleEvent(sale, getProduct);
  assert.equal(ev.type, "sale");
  assert.equal(ev.id, "s1");
  assert.equal(ev.occurredAt, 1000);
  assert.equal(ev.total, 7.5);
  assert.deepEqual(ev.payment, { method: "cash", status: "paid" });
  // p1: linked variant + sku + barcode all present
  assert.deepEqual(ev.lines[0], {
    lineId: "1",
    name: "Rice 1kg",
    qty: 2,
    unitPrice: 2.5,
    externalVariantId: "var_1",
    sku: "RICE1",
    barcode: "999",
  });
  // p2: no variant, no sku -> only barcode (never a name field for matching)
  assert.deepEqual(ev.lines[1], {
    lineId: "2",
    name: "Soap",
    qty: 1,
    unitPrice: 2.5,
    barcode: "888",
  });
});

test("card/mobile payments are 'recorded', not 'paid'", () => {
  assert.equal(MwaketePush.mwaketePaymentStatus("card"), "recorded");
  assert.equal(MwaketePush.mwaketePaymentStatus("mobile"), "recorded");
  assert.equal(MwaketePush.mwaketePaymentStatus("cash"), "paid");
});

test("a pack is sent as single units", () => {
  const ev = MwaketePush.buildSaleEvent(
    { id: "s", total: 24, items: [{ productId: "p1", unitPrice: 12, quantity: 2, packUnits: 24 }] },
    getProduct,
  );
  assert.equal(ev.lines[0].qty, 48);
  assert.equal(ev.lines[0].unitPrice, 0.5);
});

const refundOf = (over) => ({
  id: "r1",
  saleId: "s1",
  createdAt: 2000,
  total: 2.5,
  restock: true,
  syncStatus: "pending",
  items: [{ lineIndex: 0, productId: "p1", quantity: 1, packUnits: 24 }],
  ...over,
});
test("buildRefundEvent points at the sale line, in the units the sale was sent in", () => {
  const ev = MwaketePush.buildRefundEvent(refundOf(), { mwaketePushedUnits: true });
  assert.equal(ev.type, "refund");
  assert.equal(ev.saleId, "s1");
  assert.equal(ev.amount, 2.5);
  assert.deepEqual(ev.lines, [{ lineId: "1", qty: 24, restock: true }]);
  assert.equal(MwaketePush.buildRefundEvent(refundOf(), {}).lines[0].qty, 1);
});

test("refunds: sent once, only for sent sales, never a refused or older one", async () => {
  const db = {
    sales: [
      { id: "s1", syncStatus: "synced", createdAt: 1000, total: 5, items: [{ productId: "p1", quantity: 2, unitPrice: 2.5 }] },
      { id: "s2", syncStatus: "synced", createdAt: 10, items: [] },
    ],
    refunds: [
      refundOf(),
      refundOf({ id: "refused", syncStatus: "rejected" }),
      refundOf({ id: "older", createdAt: 100 }),
      refundOf({ id: "unsent-sale", saleId: "s2" }),
    ],
    products,
  };
  const posted = [];
  let up = false;
  const settings = { mwaketeHubPush: true, apiUrl: "https://script.google.com/x/exec", mwaketeHubPushSince: 500 };
  const deps = {
    all: async (s) => db[s],
    put: async (s, r) => (db[s] = db[s].map((x) => (x.id === r.id ? r : x))),
    getSetting: async (k) => settings[k],
    post: async ({ event }) => {
      if (event.type === "refund" && !up) throw new Error("offline");
      posted.push(event.type + ":" + event.id);
      return { ok: true, pushed: true };
    },
  };
  assert.deepEqual(await MwaketePush.pushSyncedSales(deps), { pushed: 1, failed: 1, skipped: 0 });
  up = true;
  await MwaketePush.pushSyncedSales(deps); // no new sale: the refund alone is retried
  await MwaketePush.pushSyncedSales(deps);
  assert.deepEqual(posted, ["sale:s1", "refund:r1"]);
});

// --- pushSyncedSales, dependency-injected ---------------------------------
function harness(over = {}) {
  const sales = over.sales || [
    {
      id: "s1",
      syncStatus: "synced",
      updatedAt: 1,
      createdAt: 1000,
      total: 5,
      paymentMethod: "cash",
      items: [
        { productId: "p1", name: "Rice 1kg", unitPrice: 2.5, quantity: 2 },
      ],
    },
  ];
  const settings = Object.assign(
    { mwaketeHubPush: true, apiUrl: "https://script.google.com/x/exec" },
    over.settings || {},
  );
  const posted = [];
  const put = (store, rec) => {
    const i = sales.findIndex((s) => s.id === rec.id);
    if (i >= 0) sales[i] = rec;
  };
  const deps = {
    all: async (store) =>
      store === "sales" ? sales : store === "products" ? products : [],
    put: async (store, rec) => put(store, rec),
    getSetting: async (k) => settings[k],
    post: async (payload) => {
      posted.push(payload);
      return over.resp ? over.resp(payload) : { ok: true, pushed: true };
    },
  };
  return { sales, posted, deps };
}

test("pushes a synced, un-pushed sale and marks it pushed", async () => {
  const { sales, posted, deps } = harness();
  const r = await MwaketePush.pushSyncedSales(deps);
  assert.deepEqual(r, { pushed: 1, failed: 0, skipped: 0 });
  assert.equal(posted.length, 1);
  assert.equal(posted[0].type, "mwakete_push");
  assert.equal(posted[0].event.id, "s1");
  assert.ok(sales[0].mwaketePushedAt, "sale is stamped mwaketePushedAt");
});

test("already-pushed sales are not sent again (idempotent)", async () => {
  const { posted, deps } = harness({
    sales: [
      { id: "s1", syncStatus: "synced", mwaketePushedAt: 123, items: [] },
    ],
  });
  const r = await MwaketePush.pushSyncedSales(deps);
  assert.deepEqual(r, { pushed: 0, failed: 0, skipped: 0 });
  assert.equal(posted.length, 0);
});

test("off by default (mwaketeHubPush unset) sends nothing", async () => {
  const { posted, deps } = harness({ settings: { mwaketeHubPush: false } });
  const r = await MwaketePush.pushSyncedSales(deps);
  assert.equal(r.reason, "off");
  assert.equal(posted.length, 0);
});

test("no Google backend configured sends nothing", async () => {
  const { posted, deps } = harness({ settings: { apiUrl: "" } });
  const r = await MwaketePush.pushSyncedSales(deps);
  assert.equal(r.reason, "no-backend");
  assert.equal(posted.length, 0);
});

test("a backend {ok:false} leaves the sale unpushed for retry", async () => {
  const { sales, deps } = harness({
    resp: () => ({ ok: false, error: "bad signature" }),
  });
  const r = await MwaketePush.pushSyncedSales(deps);
  assert.equal(r.failed, 1);
  assert.ok(!sales[0].mwaketePushedAt, "not marked pushed on failure");
});

test("only synced sales are pushed (pending/rejected skipped)", async () => {
  const { posted, deps } = harness({
    sales: [
      { id: "a", syncStatus: "pending", items: [] },
      { id: "b", syncStatus: "rejected", items: [] },
      { id: "c", syncStatus: "synced", updatedAt: 1, items: [] },
    ],
  });
  const r = await MwaketePush.pushSyncedSales(deps);
  assert.equal(r.pushed, 1);
  assert.deepEqual(
    posted.map((p) => p.event.id),
    ["c"],
  );
});

test("wiring: the Mwakete hub-push toggle is in Settings and saved/loaded", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const html = read("index.html");
  const app = read("js/app.js");
  const sw = read("service-worker.js");
  // The checkbox is in the settings form.
  assert.ok(html.includes('name="mwaketeHubPush"'), "checkbox present");
  assert.ok(
    html.indexOf('name="mwaketeHubPush"') > html.indexOf('id="settingsForm"'),
    "checkbox lives inside the settings form",
  );
  // app.js loads the saved state into the form and writes it back on save.
  assert.ok(
    app.includes("elements.mwaketeHubPush.checked = !!map.mwaketeHubPush"),
    "loads saved state",
  );
  assert.ok(app.includes('key: "mwaketeHubPush"'), "saves state");
  // The shell cache was bumped so clients fetch the new index.html + app.js.
  assert.ok(sw.includes("mwakete-pos-shell-v47"), "cache bumped");
});
