/* The official guides name buttons, boxes and screens. This fails when one of them is renamed or removed,
 * so the guide is updated together with the app. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const G = require("../js/guides.js");

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const app = [
  "index.html",
  ...fs
    .readdirSync(path.join(root, "js"))
    .filter((f) => f.endsWith(".js") && f !== "guides.js")
    .map((f) => "js/" + f),
]
  .map(read)
  .join("\n")
  .replace(/&amp;/g, "&");

// guide id -> words that the guide uses AND the app shows
const NAMES = {
  "g-setup": [
    "Your store",
    "Save settings",
    "Store logo",
    "Add your business name",
    "Choose a picture",
  ],
  "g-tiers": ["Counter", "Retail", "Wholesale"],
  "g-install": ["App Install", "Install Mwakete POS?", "Install the app"],
  "g-add-products": [
    "More details",
    "No barcode",
    "Scan",
    "Add product",
    "Category",
    "Picture",
  ],
  "g-edit-products": ["Edit", "Remove", "Archived", "Apply to selected"],
  "g-barcode": [
    "Scan with camera",
    "Reorder level",
    "Light",
    "Done",
    "Low stock",
  ],
  "g-stock": [
    "Save stock change",
    "Count the whole shop",
    "Check differences",
    "Apply counts",
    "Stock movements",
    "Share stock",
  ],
  "g-csv": [
    "Import or export products (CSV file)",
    "Export products",
    "Skip it",
    "Update its price and details",
    "Import",
  ],
  "g-pack-sizes": ["Pack sizes", "Add a pack size"],
  "g-purchasing": [
    "Purchasing",
    "Save as draft",
    "Mark ordered",
    "Receive stock",
  ],
  "g-first-sale": [
    "Quick sale",
    "Cash received",
    "Complete cash sale",
    "Sales history",
  ],
  "g-payments": [
    "Split payment (two methods)",
    "Left to pay",
    "Payment method",
  ],
  "g-hold": ["Hold sale", "Held sales", "Resume", "Discard", "Walk-in"],
  "g-discounts-receipts": [
    "Percent",
    "Fixed amount",
    "Receipt printer",
    "Send / share",
    "Print",
    "Copy",
  ],
  "g-send-receipt": [
    "Send the last receipt",
    "Details",
    "Send receipt",
    "Send now",
    "Add to queue",
    "Delivery queue",
  ],
  "g-refunds": [
    "Refund",
    "Record refund",
    "Cancel this sale",
    "Correct this sale",
    "Details",
  ],
  "g-register": ["Open Cash Box", "Close Cash Box", "Past shifts"],
  "g-customers-reports": [
    "Walk-in",
    "+ New customer",
    "Save and choose",
    "Purchases",
  ],
  "g-reports": ["Report by period", "Whole business", "Export CSV"],
  "g-price-lists": [
    "Price lists",
    "Add price list",
    "Set prices",
    "Fill all",
    "Save prices",
    "Base price",
    "Trade customer",
  ],
  "g-invoices": [
    "On account (invoice)",
    "VAT exempt",
    "Delivery note",
    "Accounts",
    "Save payment",
    "Statement",
  ],
  "g-quotes": ["Quotes", "Save quote", "Make invoice"],
  "g-digital-pay": ["EFTPOS", "M-PAiSA", "Teremo", "Not in the Cash Box"],
  "g-offline": ["Offline mode"],
  "g-sync": [
    "Your sales are saved on this device only",
    "Set Up Now",
    "Send Email",
    "Sync now",
    "Sync needs attention",
    "Sync history",
    "Diagnostics for support",
    "Email support",
    "Messenger",
  ],
  "g-cloud": [
    "Create account",
    "I have verified",
    "Forgot password",
    "Add them to this account",
    "Remove them from this till",
  ],
  "g-backup": ["Download a backup file", "Restore from a backup file"],
  "g-labels": [
    "Print labels",
    "Make internal codes for them",
    "Label paper",
    "First free label on the sheet",
  ],
  "g-erase": ["Erase this till", "Download a backup file", "Sync now"],
  "g-staff": [
    "Add staff member",
    "Join business",
    "Remove access",
    "Inventory staff",
    "Auditor",
  ],
  "g-marketplace": [
    "Keep in step with mwakete.com",
    "Link this till",
    "Share stock",
    "Connect to Mwakete",
    "Automatic syncing",
    "Unlink",
    "Add a till",
  ],
  "g-google": ["Web App URL"],
  "g-ledger": ["Retry rejected records"],
  "g-pin": [
    "This device and screen lock",
    "Save lock settings",
    "Lock now",
    "Forgot the PIN?",
    "Save approval settings",
    "Activity log",
  ],
};

test("every button and screen named in a guide still exists in the app", () => {
  for (const [id, names] of Object.entries(NAMES)) {
    const g = G.OFFICIAL_GUIDES.find((x) => x.id === id);
    assert.ok(g, id + " exists");
    const text = [g.subtitle, ...g.steps].join(" ");
    for (const n of names) {
      assert.ok(text.includes(n), `${id} mentions "${n}"`);
      assert.ok(app.includes(n), `the app still shows "${n}" (${id})`);
    }
  }
});

test("a new guide is added to the list above", () => {
  const free = ["g-security", "g-privacy", "g-terms"]; // advice and rules: they name no buttons
  for (const g of G.OFFICIAL_GUIDES)
    assert.ok(NAMES[g.id] || free.includes(g.id), g.id);
});

test("nothing that exists is called coming soon", () => {
  const text = JSON.stringify(G.OFFICIAL_GUIDES);
  assert.ok(!/coming soon|not active in this version/i.test(text));
});

test("everyday questions find the right guide", () => {
  const find = (q) => G.searchGuides(G.OFFICIAL_GUIDES, q).map((g) => g.id);
  const want = {
    "split payment": "g-payments",
    "delete product": "g-edit-products",
    photo: "g-add-products",
    "walk-in": "g-customers-reports",
    "price list": "g-price-lists",
    refund: "g-refunds",
    "wrong sale": "g-refunds",
    whatsapp: "g-send-receipt",
    "forgot pin": "g-pin",
    "forgot password": "g-cloud",
    "waiting to sync": "g-sync",
    "new phone": "g-backup",
    cashier: "g-staff",
    camera: "g-barcode",
    stocktake: "g-stock",
    excel: "g-csv",
    supplier: "g-purchasing",
    credit: "g-invoices",
  };
  for (const [q, id] of Object.entries(want))
    assert.ok(find(q).includes(id), `"${q}" finds ${id}`);
});
