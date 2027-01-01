const CACHE = "mwakete-pos-shell-v92";
const FILES = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/app.css",
  "./js/busy.js",
  "./js/form-fill.js",
  "./js/staff-rights.js",
  "./js/db.js",
  "./js/marketplace-categories.js",
  "./js/category-suggest.js",
  "./js/photos.js",
  "./js/app.js",
  "./js/shell-ui.js",
  "./js/sync.js",
  "./js/wholesale.js",
  "./js/wholesale-ui.js",
  "./js/price-sheet-ui.js",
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
  "./js/product-code.js",
  "./js/labels.js",
  "./js/scan-ui.js",
  "./js/pwa.js",
  "./js/pwa-ui.js",
  "./js/brand.js",
  "./js/brand-sync.js",
  "./js/brand-ui.js",
  "./js/setup-ui.js",
  "./js/brand-sync-ui.js",
  "./js/stock-link.js",
  "./js/online-orders.js",
  "./js/printer.js",
  "./js/onboarding.js",
  "./js/onboarding-ui.js",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/icon-maskable-512.png",
  "./js/security-ui.js",
  "./js/delivery-ui.js",
  "./js/online-archive.js",
  "./js/category-ask.js",
  "./js/mwakete-actions.js",
  "./js/catalogue-ui.js",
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
  "./js/erase-ui.js",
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
  "./js/customer-picker-ui.js",
  "./js/retail-ui.js",
  "./js/guides.js",
  "./js/support-mail.js",
  "./js/page-links.js",
  "./js/help.js",
  "./js/integrations/google.js",
  "./js/integrations/mwakete.js",
  "./js/integrations/catalogue-import.js",
  "./js/integrations/mwakete-push.js",
  "./js/integrations/mwakete-ui.js",
  "./js/integrations/firebase-config.js",
  "./js/integrations/firebase.js",
  "./js/integrations/firestore.js",
  "./js/cloud-ui.js",
  "./assets/icon.svg",
];
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(CACHE)
      // "reload": from the site, never from what the browser kept. Files of the release before would be stored here
      // under the new version, and stay until the next one (tests/e2e/update.e2e.js).
      .then((c) =>
        c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))),
      )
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
  // Other sites (product photos, Google's scripts) are never kept here, so the browser loads
  // them itself. Fetched from here, a photo would be refused by the page's connect-src rule.
  if (new URL(e.request.url).origin !== location.origin) return;
  // Google's sign-in and email-link pages must always come fresh from the network.
  if (new URL(e.request.url).pathname.startsWith("/__/")) return;
  e.respondWith(
    caches.match(e.request).then(
      (cached) =>
        cached ||
        fetch(e.request)
          .then((response) => {
            if (response.ok) {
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
