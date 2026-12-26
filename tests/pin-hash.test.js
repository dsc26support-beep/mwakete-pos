// PIN hashing: new PINs use PBKDF2; older records still work and are upgraded safely. [POS-157, POS-159]
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../js/security.js");

// The record format used before PBKDF2: salted SHA-256, chained for `rounds` rounds.
async function legacyRecord(pin, salt = "ab12cd34ef56ab12cd34ef56ab12cd34") {
  let h = await S.sha256(salt + ":" + pin);
  for (let i = 0; i < 10000; i++) h = await S.sha256(h + salt);
  return { salt, hash: h, rounds: 10000 };
}

test("a new PIN is stored as PBKDF2 with its own salt and iteration count", async () => {
  const a = await S.makePin("739204", undefined, 100000);
  const b = await S.makePin("739204", undefined, 100000);
  assert.equal(a.ok, true);
  assert.equal(a.record.algo, S.PIN_ALGO);
  assert.equal(a.record.iter, 100000);
  assert.notEqual(a.record.salt, b.record.salt, "each PIN gets its own salt");
  assert.notEqual(a.record.hash, b.record.hash);
  assert.equal(await S.checkPin(a.record, "739204"), true);
  assert.equal(await S.checkPin(a.record, "739205"), false);
  assert.equal(S.needsUpgrade(a.record), false);
});

test("weak PINs are still refused and a damaged record never verifies", async () => {
  assert.equal((await S.makePin("1111", undefined, 100000)).ok, false);
  assert.equal((await S.makePin("12", undefined, 100000)).ok, false);
  const { record } = await S.makePin("739204", undefined, 100000);
  assert.equal(await S.checkPin(null, "739204"), false);
  assert.equal(await S.checkPin({ ...record, iter: 1 }, "739204"), false);
  assert.equal(await S.checkPin({ ...record, iter: "x" }, "739204"), false);
  assert.equal(await S.checkPin({ ...record, salt: "" }, "739204"), false);
  assert.equal(await S.checkPin({ ...record, hash: "00" }, "739204"), false);
});

test("an older PIN record still unlocks", async () => {
  const old = await legacyRecord("739204");
  assert.equal(await S.checkPin(old, "739204"), true);
  assert.equal(await S.checkPin(old, "739205"), false);
  assert.equal(S.needsUpgrade(old), true);
});

test("upgrade: only after a correct entry, result verifies, old record untouched", async () => {
  const old = await legacyRecord("739204");
  const copy = structuredClone(old);
  assert.equal(await S.upgradePin(old, "000000", 100000), null, "wrong PIN");
  const fresh = await S.upgradePin(old, "739204", 100000);
  assert.equal(fresh.algo, S.PIN_ALGO);
  assert.equal(await S.checkPin(fresh, "739204"), true);
  assert.equal(await S.checkPin(fresh, "739205"), false);
  assert.notEqual(fresh.salt, old.salt, "a fresh salt is used");
  assert.deepEqual(old, copy, "the old record object is not modified");
  assert.equal(
    await S.upgradePin(fresh, "739204", 100000),
    null,
    "a new record is not upgraded again",
  );
  assert.equal(await S.upgradePin(null, "739204"), null);
});

test("iteration count follows the measured speed, within limits", async () => {
  let t = 0;
  const clock = (ms) => () => (t += ms);
  const slow = await S.calibrate(clock(400)); // a very slow phone
  const fast = await S.calibrate(clock(1)); // a very fast machine
  assert.equal(slow, S.ITER.min);
  assert.equal(fast, S.ITER.max);
  // 20,000 iterations took 100 ms -> 150 ms is 30,000 -> clamped up to the floor.
  const mid = await S.calibrate(clock(20));
  assert.ok(mid >= S.ITER.min && mid <= S.ITER.max);
});

test("a check at the calibrated setting stays quick", async () => {
  const { record } = await S.makePin("739204");
  assert.ok(record.iter >= S.ITER.min && record.iter <= S.ITER.max);
  const t0 = Date.now();
  assert.equal(await S.checkPin(record, "739204"), true);
  // Aimed at about 150 ms; allow generous slack so a busy machine does not fail the test.
  assert.ok(Date.now() - t0 < 1500, "unlock took " + (Date.now() - t0) + " ms");
});

test("wrong-attempt lock-out is unchanged", () => {
  let st = { fails: 0, lockedUntil: 0 };
  for (let i = 0; i < S.LOCK.attempts; i++)
    st = S.afterAttempt(st, false, 1000);
  assert.ok(st.lockedUntil > 1000);
  assert.deepEqual(S.afterAttempt(st, true, 2000), {
    fails: 0,
    lockedUntil: 0,
  });
});

test("a damaged record is refused quickly, not worked on", async () => {
  const { record } = await S.makePin("739204", undefined, 100000);
  for (const iter of [1e12, 0, -5, "100000", null]) {
    const t0 = Date.now();
    assert.equal(await S.checkPin({ ...record, iter }, "739204"), false);
    assert.ok(Date.now() - t0 < 500);
  }
});
