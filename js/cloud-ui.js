/* Cloud account panel (Settings): Email/Password sign-in, email verification, owner staff management
 * and the cashier "join a business" flow, for the optional Firebase backend. */
const CloudUI = (() => {
  const $ = (id) => document.getElementById(id);
  const show = (id, on) => $(id).classList.toggle("hidden", !on);
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const FB = () => FirebaseBackend;
  let bound = false;
  let account = "wait"; // "known" once Firebase said who is signed in, "failed" when it could not be asked
  /* Does this device keep the shop's products itself? Not a staff till, and not before we know who is signed in. */
  async function ownsProducts() {
    if (account === "wait") return false;
    if (account === "known")
      return !FB().isSignedIn() || FB().role() === "owner";
    return (
      !(await POSDB.get("settings", "cloudBusiness"))?.value &&
      !(await POSDB.all("products")).some((p) => p.cloudSyncedAt)
    );
  }

  // Which business this device works for is remembered per account, so signing in as someone else never inherits it.
  async function restoreBusiness() {
    const s = (await POSDB.get("settings", "cloudBusiness"))?.value;
    const mine = !!s && s.uid === FB().uid();
    FB().setBusiness(mine ? s.businessId : null, mine ? s.role : undefined);
    // Re-check with the cloud (when online) that this person is still active staff, and pick up a changed role.
    const v = await FB().verifyStaff();
    if (v.removed) {
      await POSDB.remove("settings", "cloudBusiness");
      if (typeof toast === "function")
        toast("The business owner has removed your access to that business.");
    } else if (v.checked && mine && s.role !== v.role)
      await rememberBusiness(s.businessId);
  }
  async function rememberBusiness(id) {
    if (id)
      await POSDB.put("settings", {
        key: "cloudBusiness",
        value: { uid: FB().uid(), businessId: id, role: FB().staffRole() },
      });
    else await POSDB.remove("settings", "cloudBusiness");
    FB().setBusiness(id);
    lastRole = id ? FB().staffRole() : "";
  }
  /* Who works here. Until Firebase has said so (it needs the internet), a staff till keeps the role it had last time:
   * starting it without internet must not open everything. */
  let lastRole = "";
  const workingAs = () =>
    FB().isSignedIn()
      ? FB().staffRole()
      : account === "known"
        ? "owner"
        : lastRole || "owner";

  const ROLE_LABEL = {
    cashier: "Cashier",
    manager: "Manager",
    inventory: "Inventory staff",
    auditor: "Auditor (read only)",
  };
  // Can this signed-in person make sales? (The cloud rules enforce it too; this stops a pointless attempt.)
  function canSell() {
    return StaffRights.may(workingAs(), "sell");
  }
  async function renderStaff() {
    const box = $("staffList");
    if (!FB().isSignedIn() || !FB().isVerified() || FB().role() !== "owner")
      return (box.innerHTML = "");
    try {
      const staff = await FB().listStaff();
      box.innerHTML = staff.length
        ? staff
            .map(
              (s) =>
                `<div class="sale-row"><div><strong>${esc(s.name)}</strong><small>${s.active ? "Active" : "Removed"} · ${esc(ROLE_LABEL[s.role] || "Cashier")} · <code>${esc(s.uid)}</code></small></div><div class="row-actions"><select data-staff-role="${esc(s.uid)}" data-name="${esc(s.name)}" data-active="${s.active ? "1" : "0"}" aria-label="Role for ${esc(s.name)}">${FB()
                  .ROLES.map(
                    (r) =>
                      `<option value="${r}"${r === (s.role || "cashier") ? " selected" : ""}>${ROLE_LABEL[r]}</option>`,
                  )
                  .join(
                    "",
                  )}</select><button class="text-button" type="button" data-staff="${esc(s.uid)}" data-name="${esc(s.name)}" data-active="${s.active ? "1" : "0"}" data-role="${esc(s.role || "cashier")}">${s.active ? "Remove access" : "Restore access"}</button></div></div>`,
            )
            .join("")
        : '<p class="empty">No staff yet.</p>';
    } catch (e) {
      box.innerHTML = '<p class="muted">Could not load staff right now.</p>';
    }
  }

  /* The sync card: nothing can sync before the email is verified, so its button sends that email instead. */
  const needsVerify = () =>
    typeof FirebaseBackend !== "undefined" &&
    navigator.onLine &&
    FB().isSignedIn() &&
    !FB().isVerified();
  function renderSyncButton() {
    $("syncNow").textContent = needsVerify() ? "Send Email" : "Sync now";
  }
  let lastSent = 0;
  const sendVerify = () =>
    run($("syncNow"), async () => {
      // Verified on another device in the meantime? Then sync, and send nothing.
      if (await FB().refresh()) {
        toast("Email verified. Your sales can sync now.");
        renderSyncButton();
        return POSSynchroniser.run().catch(() => {});
      }
      if (Date.now() - lastSent < 60000)
        throw new Error(
          "We sent the email a moment ago. Look in spam or junk, or try again in a minute.",
        );
      await FB().sendVerification();
      lastSent = Date.now();
      setSyncUI(
        "Verify your email",
        "We sent a link to " +
          FB().email() +
          ". Open it, then come back here. Not there? Look in spam or junk.",
      );
      toast("Verification email sent.");
    });

  function render() {
    renderSyncButton();
    if (window.InvoiceUI) InvoiceUI.renderWay(); // signing in or out changes where accounts are saved
    const f = FB(),
      signedIn = f.isSignedIn(),
      verified = f.isVerified(),
      cashier = signedIn && f.role() === "cashier";
    $("cloudStatus").textContent = !signedIn
      ? "Not signed in. Sales are saved on this device only."
      : !verified
        ? "Signed in as " +
          f.email() +
          ". Email not verified yet, so nothing syncs."
        : cashier
          ? "Signed in as " +
            f.email() +
            " (" +
            (ROLE_LABEL[f.staffRole()] || "cashier").toLowerCase() +
            ")."
          : "Signed in as " +
            f.email() +
            ". Sales and products sync to your cloud account.";
    show("cloudForm", !signedIn);
    show("cloudSignOut", signedIn);
    show("cloudVerify", signedIn && !verified);
    show("cloudOwner", signedIn && verified && !cashier);
    show("cloudStaffJoin", signedIn && verified && !cashier);
    show("cloudCashier", cashier);
    $("cloudVerifyEmail").textContent = (signedIn && f.email()) || "your email";
    if (signedIn) {
      $("cloudBizCode").textContent = f.uid();
      $("cloudMyCode").textContent = f.uid();
    }
    // Cashiers cannot edit the catalogue (the cloud rules enforce it; this just hides the form).
    // Managers and inventory staff may manage products; cashiers and auditors may not.
    const sr = workingAs();
    const limited = !StaffRights.may(sr, "catalogue");
    StaffRights.use(sr);
    const about = StaffRights.ABOUT[sr];
    if (about) {
      $("cloudRoleTitle").textContent = about.title;
      $("cloudRoleText").textContent = about.text;
    }
    const pf = $("productForm");
    if (pf) pf.classList.toggle("hidden", limited);
    // Screens that are the owner's business (purchasing) are hidden from limited roles; the rules refuse them anyway.
    document
      .querySelectorAll("[data-owner-only]")
      .forEach((el) => el.classList.toggle("role-hidden", limited));
    // Lets dynamically drawn owner-only buttons (product edit / archive / remove) hide too.
    for (const c of [...document.body.classList])
      if (c.startsWith("role-") && c !== "role-hidden")
        document.body.classList.remove(c);
    document.body.classList.toggle("role-cashier", limited);
    document.body.classList.add("role-" + sr);
    document.body.classList.toggle("cannot-sell", !canSell());
    renderStaff();
    renderHeld().catch(() => {});
  }

  /* Products of another cloud account (ProductAccount in sync.js): shown until a person has chosen. */
  async function renderHeld() {
    const f = FB();
    const held = (await POSDB.get("settings", "productsHeld"))?.value;
    const on = !!(held && f.isSignedIn() && ProductAccount.id(f) === held.id);
    show("cloudHeld", on);
    if (!on) return;
    const owner = f.role() === "owner";
    $("cloudHeldText").textContent =
      held.count +
      " product(s) on this till are from another cloud account. Nothing was removed, and no product changes are sent until you choose. To go back to the other account, sign out and sign in there.";
    $("cloudHeldKeep").textContent = owner
      ? "Add them to this account"
      : "Keep them on this till";
  }
  async function chooseHeld(keep) {
    if (
      !confirm(
        keep
          ? FB().role() === "owner"
            ? "Add these products to the account " + FB().email() + "?"
            : "Keep these products on this till, next to the products of this business?"
          : "Remove these products from this till and use only the products of this account? Cost prices and pictures are only on this till. Download a backup file first if you may need them.",
      )
    )
      return;
    if (POSSynchroniser.running)
      throw new Error("Syncing now. Try again in a moment.");
    // A sale that mwakete.com has not heard of yet would go with its product.
    if (!keep) await StockLink.round();
    const n = await ProductAccount.choose(FB(), keep);
    if (window.Audit)
      Audit.log(
        "product-bulk",
        n +
          " product(s) of another cloud account " +
          (keep ? "kept" : "removed from this till"),
      );
    await renderHeld();
    if (typeof refreshProducts === "function") await refreshProducts();
    if (window.CatalogueUI && CatalogueUI.render) await CatalogueUI.render();
    toast(n + " product(s) " + (keep ? "kept." : "removed from this till."));
    POSSynchroniser.run().catch(() => {});
  }

  async function run(btn, fn) {
    btn.disabled = true;
    try {
      await fn();
    } catch (e) {
      toast(e.message);
    } finally {
      btn.disabled = false;
    }
  }
  const creds = () => {
    const f = $("cloudForm").elements;
    return [f.email.value, f.password.value];
  };
  const copy = (text) =>
    navigator.clipboard
      ? navigator.clipboard.writeText(text).then(
          () => toast("Copied."),
          () => toast("Select and copy the code."),
        )
      : toast("Select and copy the code.");

  async function init() {
    if (!$("cloudPanel") || typeof FirebaseBackend === "undefined") return;
    $("cloudForm").addEventListener("submit", (e) => {
      e.preventDefault();
      return run($("cloudSignIn"), async () => {
        await FB().signIn(...creds());
        if (window.Audit) Audit.log("sign-in", FB().email() || "");
      });
    });
    $("cloudSignUp").addEventListener("click", () =>
      run($("cloudSignUp"), async () => {
        const r = await FB().signUp(...creds());
        toast(
          r && r.emailSent === false
            ? "Account created, but the email could not be sent. Tap Send the email again."
            : "Account created. Check your email to verify it.",
        );
      }),
    );
    $("cloudReset").addEventListener("click", () =>
      run($("cloudReset"), async () => {
        const email = $("cloudForm").elements.email.value;
        if (!email) throw new Error("Enter your email first.");
        await FB().resetPassword(email);
        toast("If that email has an account, a reset link was sent.");
      }),
    );
    $("cloudSignOut").addEventListener("click", () =>
      run($("cloudSignOut"), async () => {
        if (window.Audit) await Audit.log("sign-out", FB().email() || "");
        await FB().signOut();
        toast("Signed out. Unsent sales stay on this device.");
      }),
    );
    for (const [id, keep] of [
      ["cloudHeldKeep", true],
      ["cloudHeldDrop", false],
    ])
      $(id).addEventListener("click", () => run($(id), () => chooseHeld(keep)));
    $("cloudResend").addEventListener("click", () =>
      run($("cloudResend"), async () => {
        await FB().sendVerification();
        lastSent = Date.now();
        toast("Verification email sent.");
      }),
    );
    $("cloudRefresh").addEventListener("click", () =>
      run($("cloudRefresh"), async () => {
        const ok = await FB().refresh();
        toast(
          ok
            ? "Email verified."
            : "Not verified yet. Open the link in the email first.",
        );
        if (ok) POSSynchroniser.run().catch(() => {});
      }),
    );
    // Back from the email: notice by itself that the link worked.
    let lastLook = 0;
    const look = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (!FB().isSignedIn() || FB().isVerified()) return;
      if (Date.now() - lastLook < 5000) return;
      lastLook = Date.now();
      try {
        if (!(await FB().refresh())) return;
      } catch {
        return; // no connection: the button is still there
      }
      toast("Email verified. Your sales can sync now.");
      POSSynchroniser.run().catch(() => {});
    };
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    $("cloudCopyBiz").addEventListener("click", () => copy(FB().uid()));
    $("cloudCopyMine").addEventListener("click", () => copy(FB().uid()));
    $("staffForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const form = e.currentTarget; // currentTarget is null after an await, so keep a reference
      const f = form.elements;
      const say = (m) => ($("staffError").textContent = m);
      say("");
      return run(form.querySelector("button"), async () => {
        await FB()
          .saveStaff(
            f.staffCode.value,
            f.staffName.value,
            true,
            f.staffRole ? f.staffRole.value : "cashier",
          )
          .catch((err) => {
            say(err.message); // stays on the screen; the pop-up message does not
            throw err;
          });
        if (window.Audit)
          Audit.log(
            "staff-change",
            "Added " + f.staffName.value + " as " + f.staffRole.value,
          );
        form.reset();
        toast("Staff member added.");
        await renderStaff();
      });
    });
    $("staffList").addEventListener("click", (e) => {
      const b = e.target.closest("[data-staff]");
      if (!b) return;
      return run(b, async () => {
        await FB().saveStaff(
          b.dataset.staff,
          b.dataset.name,
          b.dataset.active !== "1",
          b.dataset.role,
        );
        await renderStaff();
      });
    });
    $("staffList").addEventListener("change", (e) => {
      const s = e.target.closest("[data-staff-role]");
      if (!s) return;
      run(s, async () => {
        await FB().saveStaff(
          s.dataset.staffRole,
          s.dataset.name,
          s.dataset.active === "1",
          s.value,
        );
        toast("Role changed.");
        await renderStaff();
      });
    });
    $("joinForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const say = (m) => ($("joinError").textContent = m);
      say("");
      return run(form.querySelector("button"), async () => {
        const id = await FB()
          .joinBusiness(form.elements.bizCode.value)
          .catch((err) => {
            say(err.message);
            throw err;
          });
        await rememberBusiness(id);
        form.reset();
        toast("Joined. Syncing the product list…");
        render();
        POSSynchroniser.run().catch(() => {});
      });
    });
    $("cloudLeave").addEventListener("click", () =>
      run($("cloudLeave"), async () => {
        await rememberBusiness(null);
        render();
        toast("You left that business.");
      }),
    );
    const start = () =>
      FB()
        .init()
        .then(() => {
          if (bound) return;
          bound = true;
          FB().onChange(async () => {
            $("cloudForm").elements.password.value = "";
            if (FB().isSignedIn()) await restoreBusiness();
            account = "known";
            render();
            if (FB().isSignedIn() && FB().isVerified())
              POSSynchroniser.run().catch(() => {});
          });
        })
        .then(() =>
          setTimeout(() => {
            if (account !== "known" && !FB().isSignedIn()) account = "known"; // nobody is signed in
          }, 4000),
        )
        .catch(() => {
          if (account === "wait") account = "failed";
          $("cloudStatus").textContent =
            "Cloud sign-in needs an internet connection. The app works offline without it.";
        });
    const last = (await POSDB.get("settings", "cloudBusiness"))?.value;
    // A staff till from before v74 has no role noted yet: the least of the selling roles until the cloud has answered.
    lastRole = last ? last.role || "cashier" : "";
    render();
    start();
    window.addEventListener("online", () => start());
    for (const e of ["online", "offline"])
      window.addEventListener(e, renderSyncButton);
  }
  return {
    init,
    canSell,
    role: workingAs,
    ROLE_LABEL,
    needsVerify,
    sendVerify,
    ownsProducts,
    renderHeld,
  };
})();
