const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../js/support-mail.js");

test("the email app link and the Gmail link carry the same message", () => {
  const m = { to: "a@b.co", subject: "Help & more", body: "Line 1\nTe Tāi" };
  const l = M.links(m);
  assert.deepEqual(M.parse(l.app), m);
  const g = new URL(l.gmail);
  assert.equal(g.origin, "https://mail.google.com");
  assert.equal(g.searchParams.get("to"), m.to);
  assert.equal(g.searchParams.get("su"), m.subject);
  assert.equal(g.searchParams.get("body"), m.body);
});
test("an address alone, a long message and wrong input", () => {
  assert.equal(M.links({ to: "a@b.co" }).app, "mailto:a@b.co");
  assert.deepEqual(M.parse("mailto:a@b.co"), {
    to: "a@b.co",
    subject: "",
    body: "",
  });
  const long = M.links({ to: "a@b.co", body: "x".repeat(1499) + "😀tail" });
  assert.equal(M.parse(long.app).body, "x".repeat(1499) + "😀");
  assert.equal(M.parse("https://example.com"), null);
});
