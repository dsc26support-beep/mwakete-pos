/* What Publish may do, what an online listing changes on a POS product, and the hub push next to the account sync.
 * Shared stock itself: tests/stock-link.test.js. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const M = require("../js/integrations/mwakete.js");
const Push = require("../js/integrations/mwakete-push.js");

const listing = (stockQty, over) =>
  M.marketplaceToPosProduct({
    productId: "p1",
    name: "Soap",
    category: "home",
    variants: [{ variantId: "v1", price: 2, stockQty }],
    ...over,
  });

test("the shop's own category wording and photo are not rewritten every sync", () => {
  const pos = {
    ...M.posImportRecord(listing(10), null),
    category: "Household",
    image: "data:image/png;base64,A",
  };
  assert.equal(M.catalogueDiffers(pos, listing(10)), false);
});

test("publishStep: only creates or repairs, never touches a healthy listing", () => {
  const linked = { mwaketeProductId: "p1" };
  assert.equal(M.publishStep({}, undefined), "create");
  assert.equal(M.publishStep(linked, undefined), "gone");
  assert.equal(M.publishStep(linked, listing(1)), "online");
  assert.equal(M.publishStep(linked, listing(0, { variants: [] })), "repair");
});

test("a published product carries its price and stock as a variety, and a retry id", async () => {
  const sent = [];
  const fetchImpl = async (u, i) => {
    sent.push(JSON.parse(i.body));
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, productId: "np" }),
    };
  };
  await M.createProduct(
    "t",
    {
      id: "abc-123",
      name: "Tea",
      price: "2.5",
      stock: 9.7,
      sku: "T9",
      category: "Groceries",
    },
    { fetchImpl, baseUrl: "https://x.test" },
  );
  assert.equal(sent[0].category, "food");
  assert.equal(sent[0].productType, "single");
  assert.deepEqual(sent[0].variants, [
    { label: "Standard", price: 2.5, stockQty: 9, sku: "T9" },
  ]);
  assert.equal(sent[0].requestId, "pospub-abc-123");
});

test("marketplaceCategory: ids, names and common words; anything else is refused", () => {
  assert.equal(M.marketplaceCategory(" Food & Groceries "), "food");
  assert.equal(M.marketplaceCategory("solar"), "solar");
  assert.equal(M.marketplaceCategory("Clothing"), "fashion");
  assert.equal(M.marketplaceCategory("constructor"), "");
  assert.equal(M.marketplaceCategory(""), "");
});

test("listOwnerProducts reads every page", async () => {
  const all = Array.from({ length: 230 }, (_, i) => ({
    productId: "p" + i,
    name: "N" + i,
  }));
  const fetchImpl = async (u, i) => {
    const b = JSON.parse(i.body);
    const products = all.slice(b.offset, b.offset + b.limit);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        products,
        hasMore: b.offset + b.limit < all.length,
      }),
    };
  };
  assert.equal(
    (await M.listOwnerProducts("t", { fetchImpl, baseUrl: "https://x.test" }))
      .length,
    230,
  );
});

/* ---------- the hub push next to the account sync ---------- */
function hub(settings, accountSyncOn) {
  const db = {
    sales: [
      {
        id: "old",
        syncStatus: "synced",
        createdAt: 100,
        items: [{ productId: "mw_p1", quantity: 1 }],
      },
      {
        id: "new",
        syncStatus: "synced",
        createdAt: 900,
        items: [{ productId: "mw_p1", quantity: 1 }],
      },
    ],
    products: [{ id: "mw_p1", stock: 9, mwaketeStockBase: 10 }],
  };
  const posted = [];
  const all = {
    mwaketeHubPush: true,
    apiUrl: "https://script.google.com/x/exec",
    ...settings,
  };
  const run = () =>
    Push.pushSyncedSales({
      all: async (s) => db[s],
      put: async (s, r) => (db[s] = db[s].map((x) => (x.id === r.id ? r : x))),
      getSetting: async (k) => all[k],
      post: async (p) => (posted.push(p.event.id), { ok: true, pushed: true }),
      accountSyncOn: () => accountSyncOn,
    });
  return { db, posted, run };
}

test("hub push sends only sales made since it was switched on", async () => {
  const h = hub({ mwaketeHubPushSince: 500 }, false);
  await h.run();
  assert.deepEqual(h.posted, ["new"]);
  assert.equal(
    h.db.products[0].mwaketeStockBase,
    undefined,
    "agreed count forgotten",
  );
  assert.equal(h.db.products[0].stock, 9);
});

test("hub push is silent while the store account is connected", async () => {
  const h = hub({}, true);
  assert.equal((await h.run()).reason, "account-sync");
  assert.deepEqual(h.posted, []);
});

test("wiring: a sale lowers the saved stock, and a failed push is retried", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  assert.match(read("js/app.js"), /POSDB\.update\("products"/);
  assert.match(read("js/app.js"), /mwaketeHubPushSince/);
  const sync = read("js/sync.js");
  assert.equal(sync.split("MwaketePush.pushSyncedSales()").length - 1, 2);
});

test("a photo on the device is kept until the seller changes it online", () => {
  const own = "data:image/png;base64,A";
  const pic = (url) => listing(10, { imageUrl: url });
  let pos = { ...M.posImportRecord(listing(10), null), image: own };
  pos = M.posImportRecord(pic("https://res.cloudinary.com/a.jpg"), pos);
  assert.equal(pos.image, own);
  assert.equal(M.catalogueDiffers(pos, pic("https://res.cloudinary.com/a.jpg")), false);
  pos = M.posImportRecord(pic("https://res.cloudinary.com/b.jpg"), pos);
  assert.equal(pos.image, "https://res.cloudinary.com/b.jpg");
});

test("the live site lets the store's photos load, and only from its two photo hosts", () => {
  const csp = JSON.stringify(JSON.parse(fs.readFileSync(path.join(__dirname, "../firebase.json"), "utf8")));
  assert.match(csp, /img-src 'self' data: blob: https:\/\/res\.cloudinary\.com https:\/\/lh3\.googleusercontent\.com;/);
});
