// The rights of each staff role on the till must be the same as in the cloud rules.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../js/staff-rights.js");

const rules = fs.readFileSync(
  path.join(__dirname, "../firestore.rules"),
  "utf8",
);
const allowed = (fn) =>
  rules
    .match(
      new RegExp(
        "function " + fn + "\\(businessId\\) \\{[^}]*?\\[([^\\]]*)\\]",
      ),
    )[1]
    .match(/\w+/g)
    .sort();

test("the till gives each role the rights that the cloud rules give it", () => {
  for (const [right, fn] of [
    ["sell", "canSell"],
    ["stock", "canWriteStock"],
    ["catalogue", "canManageCatalogue"],
  ]) {
    const here = Object.keys(S.RIGHTS)
      .filter((r) => r !== "owner" && S.may(r, right))
      .sort();
    assert.deepEqual(here, allowed(fn), right);
  }
});

test("an auditor changes nothing; shop settings are for the owner and managers", () => {
  assert.deepEqual(S.RIGHTS.auditor, []);
  assert.deepEqual(
    Object.keys(S.RIGHTS).filter((r) => S.may(r, "settings")),
    ["owner", "manager"],
  );
  for (const list of Object.values(S.NEEDS))
    for (const sel of list) assert.ok(S.refused("auditor").includes(sel), sel);
  assert.deepEqual(S.refused("owner"), []);
});

test("a role this version does not know gets no more than a cashier", () => {
  assert.equal(S.may("director", "settings"), false);
  assert.equal(S.may("director", "catalogue"), false);
  assert.equal(S.may("director", "sell"), true);
});
