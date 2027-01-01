/* Erase this till (owner request, 1 Jan 2027): everything on this device goes, and it starts as on the first day.
 *
 *  - Only the owner. A till that has been used with a cloud account: signed in as the owner of that account. Otherwise
 *    the approval PIN, when there is one.
 *  - First a backup file, made after the last sale; then the word ERASE.
 *  - The cloud account and mwakete.com keep what they have: a till cannot delete there. */
const EraseUI = (() => {
  const $ = (id) => document.getElementById(id);
  const WORD = "ERASE";
  // A new record in one of these after the backup file: the file is not complete any more.
  const RECORDS = [
    "products",
    "customers",
    "sales",
    "payments",
    "refunds",
    "registers",
    "suppliers",
    "purchaseOrders",
    "quotes",
  ];
  let saved = null; // what there was when the backup file was made
  let busy = false;
  // Another open window of this till still holds the old records: it starts again too.
  const windows =
    typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel("mwakete-pos-erase");
  if (windows) windows.onmessage = () => location.reload(); // from the first moment, also while the app still starts

  /* -> what is on this till: a print of the records, and a line for the person. */
  async function look() {
    const all = {};
    for (const s of RECORDS) all[s] = await POSDB.all(s);
    const n = (s, one, many) =>
      all[s].length + " " + (all[s].length === 1 ? one : many);
    return {
      print: RECORDS.map((s) =>
        all[s]
          .map((r) => r.id)
          .sort()
          .join(),
      ).join("|"),
      text: [
        n("products", "product", "products"),
        n("sales", "sale", "sales"),
        n("customers", "customer", "customers"),
        n("purchaseOrders", "purchase order", "purchase orders"),
      ].join(", "),
      backlog: PwaCore.backlog(all),
    };
  }

  /* The account whose products this till syncs, as sync.js writes it down. */
  async function account() {
    const pilot =
      typeof FirestoreBackend !== "undefined" &&
      (await FirestoreBackend.isActive());
    return ProductAccount.id(pilot ? FirestoreBackend : FirebaseBackend);
  }

  /* Why this person may not erase the till; "" when they may. */
  async function refusal() {
    const used = (await POSDB.get("settings", "productsAccount"))?.value;
    const on =
      typeof FirebaseBackend !== "undefined" && FirebaseBackend.isSignedIn();
    if (!on && !used && CloudUI.role() === "owner") return "";
    const owner =
      on &&
      FirebaseBackend.staffRole() === "owner" &&
      (!used || (await account()) === used);
    return owner
      ? ""
      : "Only the owner can erase this till. Sign in under Cloud account with the owner's email first.";
  }

  async function render() {
    const [no, now] = [await refusal(), await look()];
    $("eraseNo").textContent = no;
    $("eraseSteps").classList.toggle("hidden", !!no);
    $("eraseWhat").textContent = "On this till now: " + now.text + ".";
    const { waiting, refused } = now.backlog;
    const on =
      typeof FirebaseBackend !== "undefined" && FirebaseBackend.isSignedIn();
    $("eraseUnsent").textContent =
      on && waiting + refused
        ? waiting +
          refused +
          " of its records are not in your cloud account yet. Press Sync now first if you want them there."
        : "";
    const fresh = saved === now.print;
    $("eraseSaved").textContent = fresh
      ? "Downloaded. Check that you can find the file, and that it is not only on this device."
      : saved === null
        ? ""
        : "Something was added to this till since. Download a new backup file.";
    $("eraseGo").disabled =
      busy || !fresh || $("eraseWord").value.trim().toUpperCase() !== WORD;
    return { no, fresh };
  }

  async function backup() {
    const { print } = await look();
    await BackupUI.download();
    saved = print;
    await render();
  }

  async function erase() {
    const { no, fresh } = await render();
    if (no || !fresh || $("eraseGo").disabled || busy) return;
    if (!(await SecurityUI.approveSettingsChange("Erasing this till"))) return;
    busy = true;
    $("eraseGo").disabled = true;
    try {
      await Photos.erase();
      // Signed out first, or the records of the account come back at once. Without internet the sign-in is taken away here.
      await FirebaseBackend.signOut().catch(() => {});
      await POSDB.erase();
    } catch (e) {
      busy = false;
      await render().catch(() => {});
      return toast(
        "The till was not erased: " +
          e.message +
          ". Close the app and try again.",
      );
    }
    indexedDB.deleteDatabase("firebaseLocalStorageDb");
    sessionStorage.clear();
    sessionStorage.setItem("erased", "1");
    localStorage.clear();
    if (windows) windows.postMessage("erased");
    location.reload();
  }

  async function init() {
    if (!$("erasePanel")) return;
    if (sessionStorage.getItem("erased")) {
      sessionStorage.removeItem("erased");
      toast("This till is empty. You can set it up again.");
    }
    const show = () => render().catch((e) => toast(e.message));
    $("erasePanel").addEventListener("toggle", show);
    $("eraseWord").addEventListener("input", show);
    $("eraseBackup").addEventListener("click", () =>
      backup().catch((e) => toast("Could not make the backup: " + e.message)),
    );
    $("eraseForm").addEventListener("submit", (e) => {
      e.preventDefault();
      erase().catch((err) => toast(err.message));
    });
  }
  return { init, render };
})();
window.EraseUI = EraseUI;
