const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../js/page-links.js");
const G = require("../js/guides.js");

const links = (t, here) =>
  P.find(t, here).map((h) => [t.slice(h.start, h.end), h.to]);

test("the name of a page is linked, an ordinary word is not", () => {
  assert.deepEqual(links("In Products, tap Edit."), [
    ["Products", "view:products"],
  ]);
  assert.deepEqual(links("When a customer pays, open Accounts and tap Save."), [
    ["Accounts", "view:accounts"],
  ]);
  assert.deepEqual(links("Use Stock for everything else."), [
    ["Stock", "view:stock"],
  ]);
  for (const t of [
    "Stock is counted on this device.",
    "Products come from the owner.",
    "Customers and staff are never shared.",
    "Reports are saved on this device.",
    "Add products to the cart.",
    "Your Sheet gets Invoices, Payments and Customers tabs.",
    "The credit limit is copied into the Customers tab the first time.",
  ])
    assert.deepEqual(links(t), [], t);
});
test("a section is linked rather than Business setup; once per sentence", () => {
  assert.deepEqual(links("In Business setup, open Backup and tap Download."), [
    ["Backup", "setup:backupPanel"],
  ]);
  assert.deepEqual(links("To change things later, open Business setup."), [
    ["Business setup", "view:setup"],
  ]);
  assert.equal(links("Open Products. In Products, tap Edit.").length, 2);
  assert.equal(links("Open Products, then in Products tap Edit.").length, 1);
});
test("mwakete.com, but not an email address or a possessive", () => {
  assert.deepEqual(links("Remove it on mwakete.com."), [
    ["mwakete.com", "https://mwakete.com"],
  ]);
  assert.deepEqual(links("On mwakete.com, open POS & Integrations."), [
    ["POS & Integrations", "https://mwakete.com/owner/integrations.html"],
  ]);
  assert.deepEqual(links("Policy at mwakete.com/privacy.html, under POS."), [
    ["mwakete.com/privacy.html", "https://mwakete.com/privacy.html"],
  ]);
  for (const t of ["Write to admin@mwakete.com.", "It is mwakete.com's own."])
    assert.deepEqual(links(t), [], t);
});
test("no link to where the reader already is", () => {
  assert.deepEqual(links("Open Products.", ["view:products"]), []);
});
test("every link in the guides leads to a page that exists", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  let n = 0;
  for (const g of G.OFFICIAL_GUIDES)
    for (const s of [g.subtitle, ...g.steps])
      for (const { to } of P.find(s, ["view:help"])) {
        n++;
        const [kind, id] = to.split(":");
        if (kind === "view")
          assert.ok(
            html.includes(`class="tab`) && html.includes(`data-view="${id}"`),
            to,
          );
        else if (kind === "setup")
          assert.match(html, new RegExp(`setup-sec[^>]*id="${id}"`), to);
        else assert.match(to, /^https:\/\/mwakete\.com/);
      }
  assert.ok(n > 70, n + " links in the guides");
});
