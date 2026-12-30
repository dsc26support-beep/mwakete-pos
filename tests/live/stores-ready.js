/* Can the live mwakete.com stores take an order? READ-ONLY: the public requests any shopper's browser makes. It signs in
 * nowhere, orders nothing and writes nothing. How to run and what it means: docs/INTEGRATION_TEST.md
 *   node tests/live/stores-ready.js [store-slug ...]        (behind a proxy: NODE_USE_ENV_PROXY=1)
 * Exit code: 0 = every store looked at can take an order, 1 = one cannot, 2 = the backend could not be read. */
const API =
  "https://script.google.com/macros/s/AKfycby70Y4gCJtA5g2-4hKjdKoAxSJG22T0Tm_9bgup4fmPyid8YVdoYr23BbkB6Nh-kaSn/exec?";

async function get(params) {
  const r = await fetch(API + new URLSearchParams(params), {
    signal: AbortSignal.timeout(40000),
  });
  const res = await r.json();
  if (!res.ok) throw new Error(params.action + ": " + res.error);
  return res;
}

/* Where each delivery method reaches (marketplace apps-script/Orders.gs, computeEligibleDeliveryMethods). */
function reaches(s) {
  const out = [];
  if (s.deliveryPickPay) out.push("pick-up: customers on any island");
  if (s.deliveryTruck)
    out.push("truck: " + s.island + " (some villages may differ)");
  if (s.deliveryAirCargo && s.island !== "North Tarawa")
    out.push("air cargo: other islands with a route");
  if (s.deliveryShip)
    out.push("ship: other islands with a route, from AUD 500");
  return out;
}

(async () => {
  console.log(
    "Backend version: " + (await get({ action: "getVersion" })).version,
  );
  const wanted = process.argv.slice(2);
  const all = (await get({ action: "listStores" })).stores.map(
    (s) => s.storeSlug,
  );
  const slugs = wanted.length ? wanted : all;
  const looks = await Promise.all(
    slugs.map(async (storeSlug) => {
      const [info, list] = await Promise.all([
        get({ action: "getStorePublicInfo", storeSlug }),
        get({ action: "listProducts", storeSlug }),
      ]);
      return {
        slug: storeSlug,
        s: info.store || info,
        products: list.products,
      };
    }),
  );
  let bad = 0;
  for (const { slug, s, products } of looks) {
    const goods = products.filter((p) => p.listingType === "product");
    const inStock = goods.filter((p) =>
      p.variants.some((v) => v.stockQty == null || v.stockQty > 0),
    );
    const ways = reaches(s);
    const stop = [];
    if (!inStock.length) stop.push("no product in stock is showing");
    if (!ways.length) stop.push("no delivery method is on");
    if (stop.length) bad++;
    console.log(
      "\n" +
        (stop.length ? "NOT READY  " : "READY      ") +
        s.storeName +
        " (" +
        slug +
        "), " +
        s.island,
    );
    for (const x of stop) console.log("  stops every order: " + x);
    if (!s.deliveryPickPay && ways.length)
      console.log(
        "  careful: pick-up is off, so a customer on an island it does not reach cannot order",
      );
    for (const w of ways) console.log("  " + w);
    for (const p of goods)
      for (const v of p.variants)
        console.log(
          "  " +
            p.name +
            (v.label && v.label !== "Standard" ? " - " + v.label : "") +
            ": AUD " +
            Number(v.price).toFixed(2) +
            ", stock " +
            (v.stockQty == null ? "not counted" : v.stockQty),
        );
  }
  process.exitCode = bad ? 1 : 0;
})().catch((e) => {
  console.error(
    "Could not read the live backend: " + (e.cause?.code || e.message),
  );
  process.exitCode = 2;
});
