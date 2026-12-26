/* AuditSync: which entries of the device's activity log still need a copy in the cloud.
 * The log is one list in settings ("auditLog", oldest first, capped, hash-chained). We remember the hash of the last
 * entry the cloud confirmed ("auditSynced", with the business it was for) and send what comes after it, a batch at a time.
 * A re-send of an identical entry is harmless (the rules accept it), so if the remembered entry has been trimmed off
 * the capped log we simply start again from the oldest entry we still have.
 * Pure module: no storage, no network. */
const AuditSync = (() => {
  const BATCH = 50;
  const HASH = /^[0-9a-f]{64}$/;
  const usable = (e) =>
    !!e &&
    typeof e.id === "string" &&
    e.id.length > 0 &&
    e.id.length <= 64 &&
    typeof e.at === "number" &&
    e.at > 0 &&
    typeof e.action === "string" &&
    e.action.length > 0 &&
    e.action.length <= 30 &&
    HASH.test(String(e.hash)) &&
    HASH.test(String(e.prev));

  // Entries still to send (oldest first, at most `max`). lastHash = hash of the last confirmed entry, or "".
  function pending(log, lastHash, max = BATCH) {
    const list = Array.isArray(log) ? log : [];
    const at = lastHash ? list.findIndex((e) => e && e.hash === lastHash) : -1;
    return list
      .slice(at + 1)
      .filter(usable)
      .slice(0, max);
  }
  /* Where to go on for this business. saved = {business, hash} from the last sync, or nothing.
   * Another business than last time: what happened on this device before belongs to the other one and is not sent.
   * It starts here, with the sign-in if that was just written down. */
  function start(log, saved, business) {
    if (!saved || typeof saved !== "object") return "";
    if (saved.business === business) return saved.hash || "";
    const last = Array.isArray(log) ? log[log.length - 1] : null;
    if (!last) return "";
    return last.action === "sign-in" ? last.prev : last.hash;
  }
  // How many are still unconfirmed in total (for the status line).
  function remaining(log, lastHash) {
    return pending(log, lastHash, Infinity).length;
  }
  // The new "last confirmed" hash: the last entry of the unbroken run of accepted ids at the start of `sent`.
  function advance(sent, acceptedIds, lastHash) {
    const ok = new Set(acceptedIds || []);
    let last = lastHash || "";
    for (const e of sent || []) {
      if (!ok.has(e.id)) break;
      last = e.hash;
    }
    return last;
  }
  // One line for Settings. state: "off" (not signed in), "ok", "waiting", "refused" (the cloud rules say no).
  function describe(state, count) {
    if (state === "refused")
      return "Cloud copy: not enabled yet. The cloud security rules need updating (see Troubleshooting). The log is kept on this device.";
    if (state === "off")
      return "Cloud copy: off. Sign in to a cloud account to keep a copy of this log.";
    return count > 0
      ? "Cloud copy: " +
          count +
          " entr" +
          (count === 1 ? "y" : "ies") +
          " waiting to be sent."
      : "Cloud copy: up to date.";
  }
  return { BATCH, start, pending, remaining, advance, describe, usable };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AuditSync;
