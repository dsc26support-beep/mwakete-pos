const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const dir = path.join(__dirname, "..", "vendor");
const notice = fs.readFileSync(path.join(dir, "LICENSES.txt"), "utf8");

test("every vendored file matches the SHA-256 written in vendor/LICENSES.txt", () => {
  for (const f of ["barcode-detector.iife.js", "zxing_reader.wasm"]) {
    const sum = crypto
      .createHash("sha256")
      .update(fs.readFileSync(path.join(dir, f)))
      .digest("hex");
    assert.ok(
      notice.includes(sum + "  " + f),
      f + " changed: update its hash and version in vendor/LICENSES.txt",
    );
  }
});

test("the licence notice is a served file type (so the copyright notice ships with the code)", () => {
  const fb = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "firebase.json"), "utf8"),
  );
  assert.ok(fb.hosting.ignore.includes("**/*.md"));
  assert.ok(fb.hosting.ignore.includes("**/*.log"));
  assert.ok(!fb.hosting.ignore.includes("**/*.txt"));
  assert.match(notice, /MIT License/);
});
