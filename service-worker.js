const CACHE = "mwakete-pos-shell-v51";
const FILES = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/app.css",
  "./css/till.css",
  "./js/till.js",
  "./js/till-ui.js",
  "./js/phone-home-ui.js",
  "./js/db.js",
  "./js/app.js",
  "./js/sync.js",
  "./js/wholesale.js",
  "./js/wholesale-ui.js",
  "./js/checkout.js",
  "./js/catalogue.js",
  "./js/txn.js",
  "./js/txn-ui.js",
  "./js/delivery.js",
  "./js/receiptshare.js",
  "./js/analytics.js",
  "./js/analytics-ui.js",
  "./js/security.js",
  "./js/auditsync.js",
  "./js/scan.js",
  "./js/scan-ui.js",
  "./js/pwa.js",
  "./js/pwa-ui.js",
  "./js/onboarding.js",
  "./js/onboarding-ui.js",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/icon-maskable-512.png",
  "./js/security-ui.js",
  "./js/delivery-ui.js",
  "./js/catalogue-ui.js",
  "./js/categories.js",
  "./js/categories-ui.js",
  "./js/refunds.js",
  "./js/invoices.js",
  "./js/invoices-ui.js",
  "./js/checkout-ui.js",
  "./js/refunds-ui.js",
  "./js/register.js",
  "./js/register-ui.js",
  "./js/a11y.js",
  "./js/backup.js",
  "./js/diagnostics.js",
  "./js/backup-ui.js",
  "./js/csv.js",
  "./js/csv-ui.js",
  "./js/cloudreport.js",
  "./js/cloudreport-ui.js",
  "./js/stock.js",
  "./js/trade.js",
  "./js/stock-ui.js",
  "./js/quotes-ui.js",
  "./js/purchasing-ui.js",
  "./js/tiers.js",
  "./js/retail.js",
  "./js/tier-ui.js",
  "./js/retail-ui.js",
  "./js/guides.js",
  "./js/help.js",
  "./js/integrations/google.js",
  "./js/mwakete-core.js",
  "./js/mwakete-sync.js",
  "./js/integrations/mwakete-config.js",
  "./js/integrations/mwakete.js",
  "./js/integrations/mwakete-ui.js",
  "./js/integrations/firebase-config.js",
  "./js/integrations/firebase.js",
  "./js/cloud-ui.js",
  "./assets/icon.svg",
];
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    caches.match(e.request).then(
      (cached) =>
        cached ||
        fetch(e.request)
          .then((response) => {
            if (
              response.ok &&
              new URL(e.request.url).origin === location.origin
            ) {
              const copy = response.clone();
              caches.open(CACHE).then((c) => c.put(e.request, copy));
            }
            return response;
          })
          .catch(
            () =>
              cached ||
              (e.request.mode === "navigate"
                ? caches.match("./index.html")
                : Response.error()),
          ),
    ),
  );
});
