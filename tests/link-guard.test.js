"use strict";
/* Guards for links (plan: simple-kiri-shop, docs/FIREBASE-DYNAMIC-LINKS-MIGRATION-PLAN.md, D3):
 * - Firebase Dynamic Links stop on 11 January 2027 and Mwakete does not use them: none may enter the code;
 * - the Android proof file must come from this repository. Firebase Hosting otherwise answers with one it makes
 *   itself, which was empty, so Android could not connect the app to the POS address. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const TERMS =
  "dynamicLink|firebasedynamiclinks|firebase-dynamic-links|shortDynamicLink|buildShortLink|\\.page\\.link|app\\.goo\\.gl";
const SELF = "tests/link-guard.test.js";

test("no Firebase Dynamic Links in the code", () => {
  // .handoff holds working notes that may name them.
  const out = execFileSync(
    "git",
    ["grep", "--untracked", "-l", "-i", "-E", TERMS, "--", ".", ":!.handoff"],
    { cwd: root },
  );
  const files = out.toString().split("\n").filter(Boolean);
  assert.deepEqual(files, [SELF]); // this file names them, which also proves that the search works
});

test("the Android proof file is ours, not one made by Firebase Hosting", () => {
  const hosting = JSON.parse(read("firebase.json")).hosting;
  assert.equal(hosting.appAssociation, "NONE");
  const rule = hosting.rewrites.find(
    (r) => r.source === "/.well-known/assetlinks.json",
  );
  assert.equal(rule.destination, "/assetlinks.json");
  assert.ok(
    !hosting.ignore.some((i) => i.includes("assetlinks")),
    "the file is deployed",
  );
  const [entry] = JSON.parse(read("assetlinks.json"));
  assert.equal(entry.target.package_name, "com.mwakete.pos");
  assert.match(
    entry.target.sha256_cert_fingerprints[0],
    /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/,
  );
});

test("each live deploy checks the proof file on the live address", () => {
  const flow = read(".github/workflows/deploy-pos.yml");
  const live = flow.slice(flow.indexOf("name: Live deploy"));
  const deploy = live.indexOf("firebase deploy --only hosting");
  const check = live.indexOf(
    "https://mwakete-pos.web.app/.well-known/assetlinks.json",
  );
  assert.ok(deploy > 0 && check > deploy, "after the deploy");
  assert.match(live, /com\.mwakete\.pos/);
});
