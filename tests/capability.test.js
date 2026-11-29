// Guards docs/CAPABILITY_REGISTER.md: no capability may be claimed as Verified without evidence that exists.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const REGISTER = fs.readFileSync(
  path.join(ROOT, "docs", "CAPABILITY_REGISTER.md"),
  "utf8",
);
const STATUSES = ["Verified", "Partial", "Missing", "N/A-ext"];

// Names of real test files: unit (x.test.js), browser (x.e2e.js), plus the rules and a11y folders.
function testNames() {
  const names = new Set(["rules", "a11y", "security", "lint"]);
  const add = (dir, suffix) => {
    const full = path.join(ROOT, dir);
    if (!fs.existsSync(full)) return;
    for (const f of fs.readdirSync(full)) {
      if (f.endsWith(suffix)) names.add(f.slice(0, -suffix.length));
    }
  };
  add("tests", ".test.js");
  add("tests/e2e", ".e2e.js");
  return names;
}

function rows() {
  return REGISTER.split("\n")
    .filter((l) => /^\| POS-\d{3} \|/.test(l))
    .map((l) => {
      const c = l.split("|").map((s) => s.trim());
      return { id: c[1], name: c[2], status: c[3], evidence: c[4] || "" };
    });
}

test("register lists POS-001..POS-172 exactly once each", () => {
  const ids = rows().map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, "duplicate ids");
  for (let i = 1; i <= 172; i++) {
    const id = "POS-" + String(i).padStart(3, "0");
    assert.ok(ids.includes(id), "missing " + id);
  }
  assert.equal(ids.length, 172);
});

test("every row has a valid status", () => {
  for (const r of rows()) {
    assert.ok(STATUSES.includes(r.status), r.id + " has status " + r.status);
  }
});

test("a Verified row cites at least one test file that exists", () => {
  const names = testNames();
  const bad = [];
  for (const r of rows().filter((x) => x.status === "Verified")) {
    const tokens = r.evidence.toLowerCase().match(/[a-z0-9][a-z0-9-]*/g) || [];
    if (!tokens.some((t) => names.has(t))) bad.push(r.id + ": " + r.evidence);
  }
  assert.deepEqual(bad, [], "Verified rows without existing test evidence");
});

test("a row that is not Verified says what is missing", () => {
  for (const r of rows().filter((x) => x.status !== "Verified")) {
    assert.ok(r.evidence.length > 10, r.id + " needs an explanation");
  }
});
