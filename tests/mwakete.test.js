const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const M = require("../js/integrations/mwakete.js");

/* A fake fetch that records requests and returns canned marketplace responses
 * keyed by action. The adapter accepts opts.fetchImpl + opts.baseUrl, so no
 * global mocking is needed. A response object is the parsed marketplace JSON;
 * the __http / __status / __throw / __badjson keys steer transport failures. */
function harness(byAction) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, init, body });
    const r = (byAction && byAction[body.action]) || { ok: true };
    if (r.__throw) throw new Error("network down");
    return {
      ok: r.__http !== undefined ? r.__http : true,
      status: r.__status || 200,
      json: async () => {
        if (r.__badjson) throw new Error("bad json");
        return r;
      },
    };
  };
  return { fetchImpl, calls };
}
const opts = (h) => ({ fetchImpl: h.fetchImpl, baseUrl: "https://example.test/exec" });

test("call: posts text/plain JSON with the action to the base url", async () => {
  const h = harness({ ping: { ok: true, pong: 1 } });
  const data = await M.call("ping", { a: 1 }, opts(h));
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].url, "https://example.test/exec");
  assert.equal(h.calls[0].init.method, "POST");
  assert.match(h.calls[0].init.headers["Content-Type"], /text\/plain/);
  assert.deepEqual(h.calls[0].body, { action: "ping", a: 1 });
  assert.equal(data.pong, 1);
});

test("call: an ok:false response throws the marketplace message", async () => {
  const h = harness({ x: { ok: false, error: "nope" } });
  await assert.rejects(() => M.call("x", {}, opts(h)), /nope/);
});

test("call: a non-200, a network failure and bad JSON all throw, not silently pass", async () => {
  await assert.rejects(() => M.call("x", {}, opts(harness({ x: { __http: false, __status: 500 } }))), /busy/i);
  await assert.rejects(() => M.call("x", {}, opts(harness({ x: { __throw: true } }))), /reach Mwakete/i);
  await assert.rejects(() => M.call("x", {}, opts(harness({ x: { __badjson: true } }))), /could not read/i);
});

test("signIn: posts firebaseSignIn with the id token, returns the customer token", async () => {
  const h = harness({ firebaseSignIn: { ok: true, token: "ct1", customer: { CustomerId: "c1" } } });
  const r = await M.signIn("idtok", opts(h));
  assert.equal(h.calls[0].body.action, "firebaseSignIn");
  assert.equal(h.calls[0].body.idToken, "idtok");
  assert.equal(r.customerToken, "ct1");
});

test("linking an existing account: the code goes back together with the link token", async () => {
  const h = harness({
    firebaseSignIn: { ok: true, linkRequired: true, provider: "firebase", providerLinkToken: "lt1", email: "a@b.co", sentTo: "a***@b.co" },
    loginCustomer: { ok: true, pendingToken: "code1", sentTo: "a***@b.co" },
    verifyCustomerLogin: { ok: true, token: "ct2", linked: "firebase" },
  });
  const si = await M.signIn("idtok", opts(h));
  assert.equal(si.email, "a@b.co");
  const sent = await M.requestLinkCode(si.email, opts(h));
  assert.deepEqual(sent, { codeToken: "code1", sentTo: "a***@b.co" });
  const r = await M.confirmLink(sent.codeToken, "123456", si.providerLinkToken, opts(h));
  assert.equal(r.customerToken, "ct2");
  assert.deepEqual(h.calls[2].body, {
    action: "verifyCustomerLogin",
    token: "code1",
    code: "123456",
    providerLinkToken: "lt1",
  });
});

test("signIn: an empty token refuses before any network call", async () => {
  const h = harness({});
  await assert.rejects(() => M.signIn("", opts(h)));
  assert.equal(h.calls.length, 0);
});

test("ownerFromCustomer: threads the customer token, returns the owner token", async () => {
  const h = harness({ ownerFromCustomer: { ok: true, token: "ot1", owner: { OwnerId: "o1" } } });
  const r = await M.ownerFromCustomer("ct1", opts(h));
  assert.equal(h.calls[0].body.customerToken, "ct1");
  assert.equal(r.ownerToken, "ot1");
});

test("ownerFromCustomer: a noStore answer is passed through (offer to create a store)", async () => {
  const h = harness({ ownerFromCustomer: { ok: true, noStore: true } });
  assert.deepEqual(await M.ownerFromCustomer("ct1", opts(h)), { noStore: true });
});

test("ownerFromCustomer: a 2FA step-up is surfaced with its pending token (not thrown)", async () => {
  const h = harness({ ownerFromCustomer: { ok: true, twoFactorRequired: true, pendingToken: "pend1" } });
  assert.deepEqual(await M.ownerFromCustomer("ct1", opts(h)), { twoFactorRequired: true, pendingToken: "pend1" });
});

test("verifyLoginCode: posts the pending token + code, returns the owner token", async () => {
  const h = harness({ verifyLoginCode: { ok: true, token: "ot2", owner: { OwnerId: "o2" } } });
  const r = await M.verifyLoginCode("pend1", "123456", opts(h));
  assert.equal(h.calls[0].body.action, "verifyLoginCode");
  assert.equal(h.calls[0].body.pendingToken, "pend1");
  assert.equal(h.calls[0].body.code, "123456");
  assert.equal(r.ownerToken, "ot2");
  assert.equal(r.owner.OwnerId, "o2");
});

test("verifyLoginCode: a wrong/expired code (rejected) throws, not silently passes", async () => {
  const h = harness({ verifyLoginCode: { ok: false, error: "That code is wrong or expired." } });
  await assert.rejects(() => M.verifyLoginCode("pend1", "000000", opts(h)), /wrong or expired/i);
});

test("listOwnerProducts: returns POS-shaped products with the cloud image URL", async () => {
  const h = harness({
    listOwnerProducts: { ok: true, products: [{ productId: "p1", name: "Rice", price: 5, stock: 3, imageUrl: "http://img/1.jpg", barcode: "123" }] },
  });
  const items = await M.listOwnerProducts("ot1", opts(h));
  assert.equal(h.calls[0].body.token, "ot1");
  assert.equal(items.length, 1);
  assert.equal(items[0].name, "Rice");
  assert.equal(items[0].image, "http://img/1.jpg");
  assert.equal(items[0].mwaketeProductId, "p1");
});

test("posImportRecord: first import seeds the record with an idempotent id", () => {
  const rec = M.posImportRecord(
    { mwaketeProductId: "p1", name: "Rice", price: 5, stock: 10, barcode: "R1", image: "https://img/r.jpg" },
    null,
  );
  assert.equal(rec.id, "mw_p1"); // derived from the marketplace id -> no duplicates on re-import
  assert.equal(rec.stock, 10); // seeded from the marketplace on first import
  assert.equal(rec.sku, "R1");
  assert.equal(rec.barcode, "R1");
  assert.equal(rec.image, "https://img/r.jpg");
  assert.equal(rec.unit, "each");
});

test("posImportRecord: re-import keeps device stock + local fields, refreshes catalogue fields", () => {
  const prev = { id: "mw_p1", mwaketeProductId: "p1", name: "Rice", price: 5, stock: 3, sku: "R1", costPrice: 2, reorderLevel: 4, unit: "kg" };
  const rec = M.posImportRecord(
    { mwaketeProductId: "p1", name: "Rice 2kg", price: 6, stock: 99, barcode: "R1", image: "https://img/r2.jpg" },
    prev,
  );
  assert.equal(rec.id, "mw_p1");
  assert.equal(rec.stock, 3); // POS is the stock authority: the device count is kept, not overwritten by 99
  assert.equal(rec.costPrice, 2); // local-only field preserved
  assert.equal(rec.reorderLevel, 4); // local-only field preserved
  assert.equal(rec.unit, "kg"); // local unit kept
  assert.equal(rec.name, "Rice 2kg"); // marketplace catalogue wins for name/price/image
  assert.equal(rec.price, 6);
  assert.equal(rec.image, "https://img/r2.jpg");
});

test("isUploadablePhoto: only on-device base64 photos upload, not cloud URLs", () => {
  assert.equal(M.isUploadablePhoto("data:image/jpeg;base64,AAAA"), true);
  assert.equal(M.isUploadablePhoto("https://res.cloudinary.com/x/r.jpg"), false); // imported: already on the marketplace
  assert.equal(M.isUploadablePhoto(""), false);
  assert.equal(M.isUploadablePhoto(undefined), false);
});

test("marketplaceToPosProduct: derives price/stock/variant id from the variant list", () => {
  const p = M.marketplaceToPosProduct({
    productId: "p1",
    name: "Rice",
    imageUrl: "https://img/r.jpg",
    variants: [{ variantId: "v1", price: 5, stockQty: 7, sku: "R1" }],
  });
  assert.equal(p.price, 5); // from the variant, not a (missing) top-level field
  assert.equal(p.stock, 7);
  assert.equal(p.barcode, "R1");
  assert.equal(p.mwaketeProductId, "p1");
  assert.equal(p.mwaketeVariantId, "v1");
  assert.equal(p.variantCount, 1);
});

test("marketplaceToPosProduct: multi-variant sums stock and carries no single variant id", () => {
  const p = M.marketplaceToPosProduct({
    productId: "p2",
    name: "Shirt",
    variants: [
      { variantId: "a", price: 20, stockQty: 3 },
      { variantId: "b", price: 22, stockQty: 4 },
    ],
  });
  assert.equal(p.stock, 7); // summed across variants
  assert.equal(p.price, 20); // first variant
  assert.equal(p.mwaketeVariantId, ""); // ambiguous -> none
  assert.equal(p.variantCount, 2);
});

test("reconcileSync: pushes POS stock up and pulls marketplace catalogue down (linked single-variant)", () => {
  const pos = [
    { id: "mw_p1", mwaketeProductId: "p1", mwaketeVariantId: "v1", mwaketeVariantCount: 1, name: "Rice", price: 5, stock: 2, category: "Food", image: "https://img/r.jpg" },
    { id: "local1", name: "Local only" }, // unlinked -> ignored
  ];
  const mp = [
    M.marketplaceToPosProduct({ productId: "p1", name: "Rice 2kg", category: "Food", imageUrl: "https://img/r.jpg", variants: [{ variantId: "v1", price: 6, stockQty: 9 }] }),
  ];
  const plan = M.reconcileSync(pos, mp);
  assert.equal(plan.stockPushes.length, 1); // POS stock 2 != marketplace 9 -> push up
  assert.equal(plan.stockPushes[0].variantId, "v1");
  assert.equal(plan.stockPushes[0].stock, 2);
  assert.equal(plan.catalogueUpdates.length, 1); // name/price changed online -> pull down
  assert.equal(plan.catalogueUpdates[0].name, "Rice 2kg");
  assert.equal(plan.catalogueUpdates[0].price, 6);
  assert.equal(plan.catalogueUpdates[0].stock, 2); // POS stock preserved on the pulled record
  assert.equal(plan.multiVariantStockSkipped.length, 0);
});

test("reconcileSync: nothing to do when both sides already match", () => {
  const mp = [M.marketplaceToPosProduct({ productId: "p1", name: "Rice", category: "Food", imageUrl: "https://img/r.jpg", variants: [{ variantId: "v1", price: 5, stockQty: 2 }] })];
  const pos = [{ id: "mw_p1", mwaketeProductId: "p1", mwaketeVariantId: "v1", mwaketeVariantCount: 1, name: "Rice", price: 5, stock: 2, category: "Food", image: "https://img/r.jpg" }];
  const plan = M.reconcileSync(pos, mp);
  assert.equal(plan.stockPushes.length, 0);
  assert.equal(plan.catalogueUpdates.length, 0);
});

test("reconcileSync: multi-variety products sync catalogue down but never push stock (E-3)", () => {
  const mp = [M.marketplaceToPosProduct({ productId: "p2", name: "Shirt (new)", variants: [{ variantId: "a", price: 20, stockQty: 3 }, { variantId: "b", price: 22, stockQty: 4 }] })];
  const pos = [{ id: "mw_p2", mwaketeProductId: "p2", mwaketeVariantCount: 2, name: "Shirt", price: 20, stock: 99 }];
  const plan = M.reconcileSync(pos, mp);
  assert.equal(plan.stockPushes.length, 0); // one POS count can't be split across varieties
  assert.equal(plan.multiVariantStockSkipped.length, 1);
  assert.equal(plan.catalogueUpdates.length, 1); // but the renamed listing IS pulled down
  assert.equal(plan.catalogueUpdates[0].name, "Shirt (new)");
});

test("setVariantStock: posts adjustStock with an absolute count under reason count", async () => {
  const h = harness({ adjustStock: { ok: true } });
  await M.setVariantStock("ot1", "v1", 5, opts(h));
  const b = h.calls[0].body;
  assert.equal(b.action, "adjustStock");
  assert.equal(b.token, "ot1");
  assert.equal(b.variantId, "v1");
  assert.equal(b.reason, "count");
  assert.equal(b.newCount, 5);
  assert.ok(b.requestId); // idempotency key present
});

test("createProduct: maps POS fields, threads the owner token, returns the new id", async () => {
  const h = harness({ createProduct: { ok: true, productId: "np1" } });
  const id = await M.createProduct("ot1", { name: "Tea", price: 2, stock: 9, sku: "T9", category: "Food", cost: 1, image: "data:image/jpeg;base64,x" }, opts(h));
  const b = h.calls[0].body;
  assert.equal(b.token, "ot1");
  assert.equal(b.name, "Tea");
  assert.equal(b.barcode, "T9"); // sku -> barcode
  assert.equal(b.cost, undefined); // cost price is never sent (vendor-internal)
  assert.equal(b.image, undefined); // the photo goes via uploadProductPhoto, not here
  assert.equal(id, "np1");
});

test("createProduct: an existing mwaketeProductId updates in place (idempotent re-run)", async () => {
  const h = harness({ createProduct: { ok: true, productId: "p1" } });
  await M.createProduct("ot1", { name: "Tea", price: 2, stock: 9, mwaketeProductId: "p1" }, opts(h));
  assert.equal(h.calls[0].body.productId, "p1");
});

test("uploadProductPhoto: sends the data-url image; skips (no call) when empty", async () => {
  const h = harness({ uploadProductPhoto: { ok: true } });
  await M.uploadProductPhoto("ot1", "np1", "data:image/jpeg;base64,xxx", opts(h));
  assert.equal(h.calls[0].body.productId, "np1");
  assert.match(h.calls[0].body.image, /^data:image/);
  assert.equal(await M.uploadProductPhoto("ot1", "np1", "", opts(h)), null);
  assert.equal(h.calls.length, 1); // no second call for an empty photo
});

test("mapping: cost and photo never reach the marketplace body", () => {
  const b = M.posToMarketplaceProduct({ name: "X", price: 1, stock: 2, sku: "S", cost: 9, image: "data:..." });
  assert.equal(b.cost, undefined);
  assert.equal(b.image, undefined);
  assert.equal(b.barcode, "S");
});

test("status: reports configured now that the API url is known", async () => {
  const s = await M.status();
  assert.equal(s.configured, true);
  assert.match(s.reason, /Sign in to your cloud account first/i);
});

test("the adapter holds no secret or key (the public /exec URL is allowed)", () => {
  const src = fs
    .readFileSync(path.join(__dirname, "../js/integrations/mwakete.js"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
  assert.ok(!/(api_?key|secret|password)\s*[:=]\s*["'`][^"'`]{6,}/i.test(src), "no hard-coded secret");
});

test("the Setup screen no longer references removed adapter methods", () => {
  const ui = fs.readFileSync(path.join(__dirname, "../js/integrations/mwakete-ui.js"), "utf8");
  for (const gone of ["authenticate", "requirements", ".create("]) assert.ok(!ui.includes(gone), gone);
});
