// The shop's words: VAT, not tax. "Tax invoice" stays: it may be the legal name of the document (owner, 30 Dec 2026).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const G = require("../js/guides.js");

// Said on purpose: the document's name, "tax advice" in general, a search word, and the owner's own script setting.
const allowed = (t) =>
  t
    .replace(/tax invoices?/gi, "")
    .replace(/tax (or accounting )?advice/gi, "")
    .replace(/TAX_RATE/g, "")
    // The section in Business setup and its registration number (owner, 30 Dec 2026).
    .replace(/\bTAX\b/g, "")
    .replace(/Your Tax registration number/g, "");

test("screens say VAT", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const text = html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<[^>]+>/g, "\n");
  assert.doesNotMatch(allowed(text), /\btax/i);
});
test("guides say VAT", () => {
  for (const g of G.OFFICIAL_GUIDES)
    for (const s of [g.title, g.subtitle, ...g.steps])
      assert.doesNotMatch(allowed(s), /\btax/i, g.id);
});
