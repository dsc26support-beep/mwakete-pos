/* Setup screen for the Mwakete Marketplace link (funnel Milestone C).
 *
 * Flow when the vendor taps "Connect to Mwakete":
 *   1. get this device's Firebase ID token (FirebaseBackend.getIdToken);
 *   2. MwaketeIntegration.signIn(idToken)        -> marketplace customer session;
 *   3. MwaketeIntegration.ownerFromCustomer(...)  -> owner session, OR a 2FA
 *      step-up (an emailed one-time code), OR noStore;
 *   4. on a step-up, the code box collects the code -> verifyLoginCode -> owner
 *      session.
 * Once connected, "Import my online catalogue" pulls the vendor's listings
 * (listOwnerProducts) into the POS products store (posImportRecord + POSDB).
 * The owner session is held in memory for this screen only - nothing secret is
 * stored on the device.
 */
const MwaketeUI = (() => {
  const $ = (id) => document.getElementById(id);

  // Held for this screen only (not persisted): the vendor's owner session once
  // connected, and the pending token while an emailed 2FA code is awaited.
  let ownerSession = null;
  let pendingToken = null;
  // {codeToken, linkToken} while the code that links an existing Mwakete account is awaited.
  let pendingLink = null;
  // The pending one-time catalogue-import plan (preview shown, not yet written).
  let seedPlan = null;

  // Milestone E-2 automatic sync (only while connected this session).
  let syncing = false; // in-flight guard, so triggers never overlap
  let autoStarted = false; // the cadence is registered once
  let autoDebounce = null;
  const AUTO_EVERY_MS = 300000; // 5 min: "periodic / eventual", gentler than brand-sync's 90s since a catalogue reconcile is heavier
  const AUTO_DEBOUNCE_MS = 2500; // coalesce bursts of online/visibility events

  // Milestone E-3 unattended auth: reconnect silently on app restart, using the
  // POS's own (persisted) Firebase sign-in, so sync resumes without the vendor
  // reconnecting. A 2FA store can't be reconnected silently (ownerFromCustomer
  // would email a fresh code every launch), so we remember that and ask the
  // vendor to reconnect by hand instead. Flags are device-local preferences.
  let silentConnecting = false;
  let lastConnectUsed2FA = false;
  const WANT_KEY = "mwaketeAutoConnect";
  const NEEDS_2FA_KEY = "mwaketeNeeds2FA";
  const lsGet = (k) => {
    try {
      return typeof localStorage !== "undefined"
        ? localStorage.getItem(k)
        : null;
    } catch (e) {
      return null;
    }
  };
  const lsSet = (k, v) => {
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(k, v);
    } catch (e) {
      /* private mode / blocked storage: silent re-connect just won't persist */
    }
  };
  const lsDel = (k) => {
    try {
      if (typeof localStorage !== "undefined") localStorage.removeItem(k);
    } catch (e) {
      /* ignore */
    }
  };
  const autoConnectWanted = () => lsGet(WANT_KEY) === "1";
  const needs2FAStored = () => lsGet(NEEDS_2FA_KEY) === "1";
  function persistConnected(used2FA) {
    lsSet(WANT_KEY, "1");
    if (used2FA) lsSet(NEEDS_2FA_KEY, "1");
    else lsDel(NEEDS_2FA_KEY);
  }
  function clearPersisted() {
    lsDel(WANT_KEY);
    lsDel(NEEDS_2FA_KEY);
  }

  // `const` in a classic script is not a window property, so window.FirebaseBackend is always undefined.
  const hasBackend = () => typeof FirebaseBackend !== "undefined";
  // What the last attempt said. It stays on the screen until the next one: render() must not replace the
  // reason for a failure with the standing text.
  let lastSaid = "";
  const say = (msg) => {
    lastSaid = msg;
    const el = $("mwReason");
    if (el) el.textContent = msg;
    if (el) el.classList.remove("mw-problem");
  };
  const sayProblem = (msg) => {
    say(msg);
    const el = $("mwReason");
    if (el) el.classList.add("mw-problem");
  };
  // A failure, with what the seller can do about it.
  function explain(e) {
    const why = (e && e.message) || "Could not connect to Mwakete.";
    const unverified =
      hasBackend() &&
      FirebaseBackend.isSignedIn() &&
      !FirebaseBackend.isVerified();
    // Mwakete's words when its own server could not check the sign-in: nothing the seller did.
    if (
      /^Sign-in failed - please try again/.test(why) ||
      /not configured on this site/.test(why)
    )
      return (
        why +
        " This is a setting on mwakete.com, not a mistake you made. Send this message to Mwakete support."
      );
    return (
      why +
      (unverified
        ? " Your cloud account's email is not verified yet. Verify it under Cloud account, then try again."
        : "")
    );
  }
  const show = (id, on) => {
    const el = $(id);
    if (el) el.classList.toggle("hidden", !on);
  };
  const storeNameOf = (owner) =>
    (owner && (owner.StoreName || owner.storeName)) || "your store";

  async function render() {
    const connected = !!ownerSession;
    $("mwStatus").textContent = connected ? "Connected" : "Not connected";
    if (!connected && !pendingToken && !pendingLink) {
      const s = await MwaketeIntegration.status();
      if (!lastSaid) $("mwReason").textContent = s.reason;
      $("mwConnect").disabled = !s.configured;
    } else {
      // While a code is awaited it stays on: a lost or expired code is replaced by starting again.
      $("mwConnect").disabled = connected;
    }
    $("mwDisconnect").disabled = !connected;
    show("mwTwoFA", !!(pendingToken || pendingLink));
    show("mwImportRow", connected);
    show("mwPublishRow", connected);
    show("mwSyncRow", connected);
    show("mwSeedRow", connected);
    if (!connected) {
      seedPlan = null;
      show("mwSeedConfirmRow", false);
    }
    show("mwLinkRow", connected && !(await BrandSyncUI.linked()));
    // The marketplace API is known now (funnel Milestones A/B), so there is no
    // "what the team must supply" list any more.
    if ($("mwNeeds")) $("mwNeeds").innerHTML = "";
  }

  // Step 3/4: turn a customer session into an owner session, handling the three
  // answers the marketplace can give.
  async function openStore(result) {
    if (result.noStore) {
      say(
        "This Mwakete account has no store yet. Create your store on mwakete.com, then connect again.",
      );
      return;
    }
    if (result.twoFactorRequired) {
      lastConnectUsed2FA = true; // this store uses 2FA -> no silent reconnect later
      pendingToken = result.pendingToken;
      say(
        "Your store asks for a one-time code. We emailed you one now: enter it below to finish connecting.",
      );
      await render();
      const box = $("mwCode");
      if (box) box.focus();
      return;
    }
    ownerSession = {
      ownerToken: result.ownerToken,
      owner: result.owner || null,
    };
    pendingToken = null;
    // Remember the connection so sync resumes on the next app launch (E-3);
    // record whether 2FA was used so a 2FA store is never silently re-attempted.
    persistConnected(lastConnectUsed2FA);
    say(
      "Connected as " +
        storeNameOf(ownerSession.owner) +
        ". Your catalogue and stock now sync automatically.",
    );
    toast("Connected to Mwakete.");
    await render();
    // First sync shortly after connecting, then automatically on the cadence.
    setTimeout(() => autoSync(), 1500);
  }

  async function onConnect() {
    $("mwConnect").disabled = true;
    lastConnectUsed2FA = false;
    pendingToken = null;
    pendingLink = null;
    if ($("mwCode")) $("mwCode").value = "";
    try {
      say("Signing in with your Mwakete account…");
      let idToken;
      try {
        idToken = await FirebaseBackend.getIdToken();
      } catch (e) {
        say(
          "Sign in to your cloud account first (Business setup, Cloud account), then connect to Mwakete.",
        );
        toast("Sign in to your cloud account first.");
        return;
      }
      const si = await MwaketeIntegration.signIn(idToken);
      if (si.linkRequired) {
        const sent = await MwaketeIntegration.requestLinkCode(
          si.email || FirebaseBackend.email(),
        );
        pendingLink = {
          codeToken: sent.codeToken,
          linkToken: si.providerLinkToken,
        };
        say(
          "You already have a Mwakete account. To link it to this POS, enter the code we emailed to " +
            sent.sentTo +
            ". Type the code here; do not use the link in that email. You do this only once.",
        );
        await render();
        if ($("mwCode")) $("mwCode").focus();
        return;
      }
      await openStore(
        await MwaketeIntegration.ownerFromCustomer(si.customerToken),
      );
    } catch (e) {
      const why = explain(e);
      sayProblem("Could not connect. Mwakete said: " + why);
      toast("Could not connect: " + why);
    } finally {
      await render();
    }
  }

  async function onVerify() {
    const box = $("mwCode");
    const code = ((box && box.value) || "").trim();
    if (!code) return;
    $("mwVerify").disabled = true;
    try {
      if (pendingLink) {
        const linked = await MwaketeIntegration.confirmLink(
          pendingLink.codeToken,
          code,
          pendingLink.linkToken,
        );
        pendingLink = null; // the code works once
        box.value = "";
        await openStore(
          await MwaketeIntegration.ownerFromCustomer(linked.customerToken),
        );
      } else
        await openStore(
          await MwaketeIntegration.verifyLoginCode(pendingToken, code),
        );
      if (ownerSession && box) box.value = "";
    } catch (e) {
      const why = (e && e.message) || "That code did not work.";
      sayProblem(why + " For a new code, tap Connect to Mwakete again.");
      toast(why);
    } finally {
      const v = $("mwVerify");
      if (v) v.disabled = false;
      await render();
    }
  }

  async function onImport() {
    if (!ownerSession) return;
    $("mwImport").disabled = true;
    const status = $("mwImportStatus");
    const note = (m) => {
      if (status) status.textContent = m;
    };
    note("Fetching your online catalogue…");
    try {
      try {
        const r = await StockLink.round({ all: true });
        if (r) {
          note(
            r.added +
              " added, " +
              r.changed +
              " updated. Open Products to see them.",
          );
          toast("Catalogue imported: " + r.added + " added.");
          return;
        }
      } catch (e) {
        if (!e.unsupported || StockLink.everSupported()) throw e;
      }
      const items = await MwaketeIntegration.listOwnerProducts(
        ownerSession.ownerToken,
      );
      const existing = await POSDB.all("products");
      const byMw = new Map();
      existing.forEach((p) => {
        if (p && p.mwaketeProductId) byMw.set(String(p.mwaketeProductId), p);
      });
      let added = 0;
      let updated = 0;
      for (const it of items) {
        if (!it.mwaketeProductId) continue; // every listing has one; skip anything odd
        const prev = byMw.get(String(it.mwaketeProductId)) || null;
        const rec = MwaketeIntegration.posImportRecord(it, prev);
        if (prev) await POSDB.saveProduct(prev, rec);
        else await POSDB.put("products", rec);
        prev ? updated++ : added++;
      }
      if (typeof refreshProducts === "function") await refreshProducts();
      const summary =
        items.length === 0
          ? "Your online store has no products to import yet."
          : added +
            " added, " +
            updated +
            " updated. Open Products to see them.";
      note(summary);
      toast(
        "Catalogue imported: " + added + " added, " + updated + " updated.",
      );
      if (window.CatalogueUI && typeof CatalogueUI.render === "function") {
        try {
          CatalogueUI.render();
        } catch (e) {
          /* the Products screen re-renders itself when next opened */
        }
      }
    } catch (e) {
      note(
        (e && e.message) ||
          "Could not import your catalogue. Please try again.",
      );
      toast("Could not import your catalogue.");
    } finally {
      $("mwImport").disabled = false;
    }
  }

  /* The count createProduct put online: both sides start from it, so a sale made while publishing still counts. */
  const publishedCount = (p) =>
    Number(
      MwaketeIntegration.posToMarketplaceProduct(p).variants[0].stockQty,
    ) || 0;

  // Milestone D: list the vendor's POS products on the marketplace. Only
  // products that are not online yet are created; one already online is managed
  // there and left alone (publishStep). A photo goes up only if the listing has
  // none, so publishing again never adds it twice.
  async function onPublish() {
    if (!ownerSession || syncing) return;
    syncing = true; // never while a sync is reading the same listings
    $("mwPublish").disabled = true;
    const status = $("mwPublishStatus");
    const note = (m) => {
      if (status) status.textContent = m;
    };
    note("Publishing your products to Mwakete\u2026");
    let published = 0;
    try {
      const listings = new Map(
        (
          await MwaketeIntegration.listOwnerProducts(ownerSession.ownerToken)
        ).map((m) => [String(m.mwaketeProductId), m]),
      );
      const toPublish = (await POSDB.all("products")).filter(
        (p) => p && !p.archived && p.name,
      );
      let photos = 0;
      let online = 0;
      let gone = 0;
      const failed = [];
      for (const p of toPublish) {
        const listing = listings.get(String(p.mwaketeProductId || ""));
        const step = MwaketeIntegration.publishStep(p, listing);
        if (step === "gone") {
          gone++;
          continue;
        }
        try {
          let id = String(p.mwaketeProductId || "");
          if (step === "online") online++;
          else {
            if (
              step === "create" &&
              !MwaketeIntegration.marketplaceCategory(p.category)
            )
              throw new Error(
                "set its category to one of: " +
                  Object.values(MwaketeIntegration.MWAKETE_CATEGORIES).join(
                    ", ",
                  ),
              );
            // A repair keeps what the seller wrote online.
            const from =
              step === "repair"
                ? {
                    ...p,
                    category: listing.category || p.category,
                    description: listing.description || p.description,
                  }
                : p;
            id = String(
              (await MwaketeIntegration.createProduct(
                ownerSession.ownerToken,
                from,
              )) || "",
            );
            if (!id) throw new Error("Mwakete did not confirm it.");
            // Link the saved record; the sync below sets the agreed stock count.
            await POSDB.update("products", p.id, (cur) => {
              const next = { ...cur, mwaketeProductId: id };
              delete next.mwaketeVariantId;
              delete next.mwaketeStockPending;
              next.mwaketeStockBase = publishedCount(from);
              return next;
            });
            published++;
          }
          if (
            !(listing && listing.image) &&
            MwaketeIntegration.isUploadablePhoto(p.image)
          ) {
            await MwaketeIntegration.uploadProductPhoto(
              ownerSession.ownerToken,
              id,
              p.image,
            );
            photos++;
          }
        } catch (e) {
          failed.push(
            p.name + ": " + ((e && e.message) || "could not be published"),
          );
        }
      }
      const parts = [published + " published"];
      if (photos) parts.push(photos + " photo(s) added");
      if (online) parts.push(online + " already online");
      if (gone) parts.push(gone + " removed online, not listed again");
      if (failed.length) parts.push(failed.length + " not published");
      note(
        toPublish.length === 0
          ? "You have no products to publish yet. Add some in Products first."
          : parts.join(", ") +
              "." +
              (failed.length
                ? " " +
                  failed.slice(0, 3).join(" | ") +
                  (failed.length > 3
                    ? " | and " + (failed.length - 3) + " more"
                    : "")
                : ""),
      );
      toast("Published " + published + " product(s) to Mwakete.");
    } catch (e) {
      note(
        (e && e.message) ||
          "Could not publish your products. Please try again.",
      );
      toast("Could not publish your products.");
    } finally {
      syncing = false;
      $("mwPublish").disabled = false;
    }
    if (published) await runSync({ silent: true });
  }

  /* A product added on this till while the store is connected goes online by itself. Only those: products that were
   * here before are put online with Publish, so nobody's whole catalogue becomes public unasked. */
  const wantsNew = async () =>
    autoConnectWanted() &&
    (await POSDB.get("settings", "mwaketeAutoPublish"))?.value !== false &&
    (await CloudUI.ownsProducts());
  const autoNote = (m) => {
    const el = $("mwAutoState");
    if (el) el.textContent = m;
  };
  async function publishNew() {
    if (!ownerSession || syncing || !(await wantsNew())) return;
    const waiting = (await POSDB.all("products")).filter(
      (p) => p && p.mwaketeNew && !p.archived && !p.mwaketeProductId,
    );
    if (!waiting.length) return autoNote("");
    // The shop's other tills must know the product before they see it online.
    if (!(await StockLink.cloudFirst())) return;
    if (!ownerSession || syncing) return;
    syncing = true;
    const done = [];
    const look = [];
    try {
      const same = StockLinkCore.plain;
      const online = await MwaketeIntegration.listOwnerProducts(
        ownerSession.ownerToken,
      );
      for (const { id } of waiting) {
        const p = await POSDB.get("products", id);
        if (!p || p.archived || p.mwaketeProductId || !p.mwaketeNew) continue;
        if (!(Number(p.price) > 0)) {
          look.push(p.name + " needs a price");
          continue;
        }
        if (!MwaketeIntegration.marketplaceCategory(p.category)) {
          look.push(p.name + " needs a category");
          continue;
        }
        if (online.some((m) => same(m.name) === same(p.name))) {
          look.push(p.name + " is already the name of a product online");
          continue;
        }
        // The request id is the product's own, so a lost answer never lists it twice.
        const mw = String(
          (await MwaketeIntegration.createProduct(
            ownerSession.ownerToken,
            p,
          )) || "",
        );
        if (!mw) throw new Error("Mwakete did not confirm " + p.name + ".");
        await POSDB.update("products", id, (cur) => {
          const next = { ...cur };
          delete next.mwaketeNew;
          if (cur.mwaketeProductId) return next; // the stock check found it online first
          return {
            ...next,
            mwaketeProductId: mw,
            mwaketeStockBase: publishedCount(p),
          };
        });
        done.push(p.name);
        if (MwaketeIntegration.isUploadablePhoto(p.image))
          await MwaketeIntegration.uploadProductPhoto(
            ownerSession.ownerToken,
            mw,
            p.image,
          ).catch(() => look.push(p.name + ": the photo was not added"));
      }
      autoNote(
        look.length ? "Not put online yet: " + look.join("; ") + "." : "",
      );
    } catch (e) {
      autoNote(
        "New products will be put online later: " +
          ((e && e.message) || "mwakete.com could not be reached."),
      );
    } finally {
      syncing = false;
    }
    if (done.length)
      toast(
        done.length === 1
          ? done[0] + " is now on your mwakete.com store."
          : done.length + " new products are now on your mwakete.com store.",
      );
  }

  // Milestone E-1: a manual reconcile. Pull marketplace catalogue changes DOWN
  // first (so POS name/price match online), then merge stock both ways: what
  // sold online comes off the POS count, what sold in the shop comes off the
  // online count (mergeStock). Multi-variant products are reported, not touched.
  // One reconcile pass. `silent` (automatic runs) updates only the status line;
  // a loud run (the button) also toasts and disables the button. The `syncing`
  // guard means overlapping triggers never double-run.
  async function runSync(options) {
    const silent = !!(options && options.silent);
    if (!ownerSession || syncing) return;
    syncing = true;
    const status = $("mwSyncStatus");
    const note = (m) => {
      if (status) status.textContent = m;
    };
    if (!silent) $("mwSync").disabled = true;
    note(silent ? "Checking Mwakete\u2026" : "Syncing with Mwakete\u2026");
    try {
      try {
        const r = await StockLink.round();
        if (r) {
          note(
            "In step with Mwakete. " +
              r.changed +
              " product(s) updated here." +
              (r.missing.length
                ? " " +
                  r.missing.length +
                  " not for sale online, or online without a price (press Publish to repair): " +
                  r.missing.slice(0, 3).join(", ") +
                  "."
                : "") +
              StockLink.clashText(),
          );
          if (!silent) toast("Synced with Mwakete.");
          return;
        }
      } catch (e) {
        // The older way below only until the store has been updated once.
        if (!e.unsupported || StockLink.everSupported()) throw e;
      }
      const marketplaceItems = await MwaketeIntegration.listOwnerProducts(
        ownerSession.ownerToken,
      );
      const posProducts = await POSDB.all("products");
      const plan = MwaketeIntegration.reconcileSync(
        posProducts,
        marketplaceItems,
      );

      // 1) Catalogue DOWN first.
      const listings = new Map(
        marketplaceItems.map((m) => [String(m.mwaketeProductId), m]),
      );
      for (const rec of plan.catalogueUpdates) {
        // Onto the record as saved now, so a sale made meanwhile keeps its stock change.
        await POSDB.update("products", rec.id, (cur) =>
          MwaketeIntegration.posImportRecord(
            listings.get(String(rec.mwaketeProductId)),
            cur,
          ),
        );
      }
      // 2) Stock, one product at a time: online sales onto the POS count, then
      // the shop's own change up. The count is saved as pending before it is
      // sent, so a lost answer is never applied twice (mergeStock).
      let pulled = 0;
      let pushed = 0;
      let failed = 0;
      for (const { id, listing } of plan.stockMerges) {
        if (!ownerSession) break; // disconnected meanwhile
        let merged = null;
        await POSDB.update("products", id, (cur) => {
          merged = MwaketeIntegration.mergeStock(cur, listing);
          return merged.record;
        });
        if (!merged) continue; // removed meanwhile
        if (merged.online) pulled++;
        if (merged.push === null) continue;
        try {
          await MwaketeIntegration.setVariantStock(
            ownerSession.ownerToken,
            listing.mwaketeVariantId,
            merged.push,
          );
          await POSDB.update("products", id, (cur) => {
            const next = { ...cur, mwaketeStockBase: merged.push };
            delete next.mwaketeStockPending;
            return next;
          });
          pushed++;
        } catch (e) {
          failed++; // stays pending; the next sync works out whether it arrived
        }
      }

      const parts = [
        plan.catalogueUpdates.length + " updated from online",
        pulled + " stock changed by online orders or edits",
        pushed + " stock pushed up",
      ];
      if (failed) parts.push(failed + " failed");
      if (plan.needsRepublish.length)
        parts.push(
          plan.needsRepublish.length +
            " online without a price (press Publish to repair): " +
            plan.needsRepublish.slice(0, 3).join(", "),
        );
      if (plan.multiVariantStockSkipped.length)
        parts.push(
          plan.multiVariantStockSkipped.length +
            " multi-variety (stock managed online)",
        );
      note(parts.join(", ") + ".");
      if (!silent) toast("Synced with Mwakete.");
      if (
        (plan.catalogueUpdates.length || pulled) &&
        typeof refreshProducts === "function"
      )
        await refreshProducts();
      if (
        (plan.catalogueUpdates.length || pulled) &&
        window.CatalogueUI &&
        typeof CatalogueUI.render === "function"
      ) {
        try {
          CatalogueUI.render();
        } catch (e) {
          /* the Products screen re-renders itself when next opened */
        }
      }
    } catch (e) {
      note(
        (e && e.message) || "Could not sync with Mwakete. Please try again.",
      );
      if (!silent) toast("Could not sync with Mwakete.");
    } finally {
      syncing = false;
      if (!silent) $("mwSync").disabled = false;
    }
  }

  async function onSync() {
    await runSync({ silent: false });
  }

  // Milestone E-2: a debounced, silent automatic sync. No-op unless connected,
  // online and idle. Disconnecting clears ownerSession, so this stops on its own.
  function autoSync() {
    if (!ownerSession || syncing) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    clearTimeout(autoDebounce);
    autoDebounce = setTimeout(async () => {
      await publishNew().catch(() => {});
      if (ownerSession && !syncing) runSync({ silent: true });
    }, AUTO_DEBOUNCE_MS);
  }

  // Registered once at app load. The same cadence brand-sync uses: a periodic
  // tick (only while the tab is visible), on regaining the network, and when
  // the app is brought back to the foreground. Each is a no-op until the vendor
  // connects this session; the initial post-connect sync is kicked in openStore.
  function startAuto() {
    if (autoStarted || typeof window === "undefined") return;
    autoStarted = true;
    setInterval(() => {
      if (document.visibilityState === "visible") tick();
    }, AUTO_EVERY_MS);
    window.addEventListener("online", tick);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") tick();
    });
    // Reconnect silently once the POS's Firebase sign-in is known on this load.
    if (hasBackend() && typeof FirebaseBackend.onChange === "function") {
      FirebaseBackend.onChange((user) => {
        if (user && !ownerSession && autoConnectWanted())
          attemptSilentConnect();
      });
    }
  }

  async function onDisconnect() {
    ownerSession = null;
    pendingToken = null;
    pendingLink = null;
    // Sales up to now were covered by the account sync: the hub push starts after them.
    await POSDB.put("settings", {
      key: "mwaketeHubPushSince",
      value: Date.now(),
    });
    clearPersisted(); // stop silent reconnect on the next launch too
    await MwaketeIntegration.disconnect();
    say("Disconnected. Your POS data is untouched.");
    toast("Disconnected from Mwakete.");
    await render();
  }

  // Milestone E-3: on app launch (or regaining the network), reconnect silently
  // using the POS's persisted Firebase sign-in, so sync resumes without the
  // vendor reconnecting. Skipped for a 2FA store (ownerFromCustomer would email
  // a code each launch) - we ask them to reconnect by hand instead.
  async function attemptSilentConnect() {
    if (ownerSession || silentConnecting || !autoConnectWanted()) return;
    if (needs2FAStored()) {
      say(
        "Reconnect to Mwakete to resume automatic sync (we'll email you a code).",
      );
      return;
    }
    if (!hasBackend() || typeof FirebaseBackend.getIdToken !== "function")
      return;
    silentConnecting = true;
    try {
      const idToken = await FirebaseBackend.getIdToken();
      const si = await MwaketeIntegration.signIn(idToken);
      if (si.linkRequired) return; // can't auto-link
      const r = await MwaketeIntegration.ownerFromCustomer(si.customerToken);
      if (r.twoFactorRequired) {
        // The store turned 2FA on since last time; remember it so we never email
        // again, and ask the vendor to reconnect by hand.
        persistConnected(true);
        say(
          "Reconnect to Mwakete to resume automatic sync (we'll email you a code).",
        );
        await render();
        return;
      }
      if (r.noStore) return;
      ownerSession = { ownerToken: r.ownerToken, owner: r.owner || null };
      say(
        "Connected as " +
          storeNameOf(ownerSession.owner) +
          " \u2014 syncing automatically.",
      );
      await render();
      setTimeout(() => autoSync(), 1500);
    } catch (e) {
      /* offline or transient - stay disconnected quietly; a later tick retries */
    } finally {
      silentConnecting = false;
    }
  }

  // One cadence tick: keep a live session synced, or try to re-establish one.
  function tick() {
    if (ownerSession) autoSync();
    else attemptSilentConnect();
  }

  /* One tap for a signed-in owner: makes the code and uses it here. The till then stays linked after the owner
   * signs out, with its own key and no access to the store account. */
  async function onLinkTill() {
    if (!ownerSession) return;
    const b = $("mwLinkTill");
    b.disabled = true;
    try {
      const r = await MwaketeIntegration.call("createPosTillCode", {
        token: ownerSession.ownerToken,
      });
      const store = await BrandSyncUI.pair(
        r.code,
        $("pairForm").elements.till.value,
        true,
      );
      say(
        "This till is linked to " +
          store +
          " and shares its stock. It stays linked when you sign out.",
      );
      toast("This till is linked.");
    } catch (e) {
      say(
        /^Unknown action/.test(e.message)
          ? "mwakete.com needs its update before tills can be linked this way."
          : e.message,
      );
    } finally {
      b.disabled = false;
      await render();
    }
  }

  // One-time "Import my Mwakete products" (catalogue sync-down). The REVERSE of
  // Publish: it seeds the POS from the vendor's existing marketplace listings,
  // matched by SKU -> barcode -> variant id, naming and leaving out one with the
  // name of a product that is here and not linked, skipping anything
  // already in the till. Owner-authorised (needs the connected owner session)
  // and explicit: it always shows a PREVIEW + COUNT before writing anything, and
  // never overwrites a local product. The catalogue then works offline.
  const seedNote = (m) => {
    const s = $("mwSeedStatus");
    if (s) s.textContent = m;
  };

  // The products left out because one here has the same name, and what to do.
  const sameNameText = (plan) => {
    const names = plan.sameName.map((t) => t.name);
    if (!names.length) return "";
    return (
      " Left out, because a product here has the same name: " +
      names.slice(0, 20).join(", ") +
      (names.length > 20 ? " and " + (names.length - 20) + " more" : "") +
      ". The same product? Give both the same barcode; this till then takes the online price and stock. A different one? Change one of the names, then import again."
    );
  };

  async function onSeedPreview() {
    if (!ownerSession) return;
    $("mwSeed").disabled = true;
    show("mwSeedConfirmRow", false);
    seedPlan = null;
    seedNote("Reading your Mwakete catalogue\u2026");
    try {
      const listings = await MwaketeIntegration.listOwnerProducts(
        ownerSession.ownerToken,
      );
      const local = await POSDB.all("products");
      const plan = CatalogueImport.buildPlan(listings, local);
      const c = plan.counts;
      if (c.total === 0) {
        seedNote("Your Mwakete store has no products to import yet.");
        return;
      }
      const needBit = c.needIdentifier
        ? ", " + c.needIdentifier + " need a code on mwakete.com"
        : "";
      if (c.toImport === 0) {
        seedNote(
          "Nothing new to import \u2014 " +
            c.skipped +
            " already in your till" +
            needBit +
            "." +
            sameNameText(plan),
        );
        return;
      }
      seedPlan = { ...plan, listings };
      const names = plan.toImport
        .slice(0, 5)
        .map((t) => t.name)
        .join(", ");
      seedNote(
        "Found " +
          c.total +
          " product(s) online: " +
          c.toImport +
          " new to import, " +
          c.skipped +
          " already in your till" +
          needBit +
          ". New: " +
          names +
          (c.toImport > 5 ? " and " + (c.toImport - 5) + " more" : "") +
          "." +
          sameNameText(plan) +
          " Nothing is saved until you confirm.",
      );
      show("mwSeedConfirmRow", true);
    } catch (e) {
      seedNote(
        (e && e.message) ||
          "Could not read your Mwakete catalogue. Please try again.",
      );
      toast("Could not read your Mwakete catalogue.");
    } finally {
      $("mwSeed").disabled = false;
    }
  }

  async function onSeedConfirm() {
    if (!ownerSession || !seedPlan) return;
    $("mwSeedConfirm").disabled = true;
    const { listings } = seedPlan;
    seedNote("Importing " + seedPlan.toImport.length + " product(s)\u2026");
    // Since the preview, products may have come by themselves, been sold or been
    // changed, here or on another till. So the cloud account is read and the plan
    // is made again: what is on the till now is never written over.
    const cloudRead = await StockLink.cloudFirst();
    if (!seedPlan) {
      // Cancelled or disconnected while waiting: the screen already says so.
      $("mwSeedConfirm").disabled = false;
      return;
    }
    if (!cloudRead) {
      seedNote(
        "Nothing was imported: your cloud account could not be read. Please try again.",
      );
      $("mwSeedConfirm").disabled = false;
      return;
    }
    const plan = CatalogueImport.buildPlan(
      listings,
      await POSDB.all("products"),
    );
    const toWrite = plan.toImport;
    let done = 0;
    let came = 0; // arrived by themselves while this was writing
    try {
      for (const t of toWrite) {
        // Only ever adds; the id derives from the marketplace id, so a repeat run
        // never duplicates.
        if (await POSDB.get("products", t.record.id)) {
          came++;
          continue;
        }
        await POSDB.put("products", t.record);
        done++;
      }
    } catch (e) {
      // Report what actually happened, not what was planned.
      seedNote(
        "Imported " +
          done +
          " of " +
          toWrite.length +
          " before a problem: " +
          ((e && e.message) || "please try again") +
          ".",
      );
      toast("Import stopped early. " + done + " imported.");
      $("mwSeedConfirm").disabled = false;
      return;
    }
    const summary = CatalogueImport.summarize({
      toImport: done,
      skipped: plan.counts.skipped + came,
      needIdentifier: plan.counts.needIdentifier,
      sameName: plan.counts.sameName,
    });
    seedPlan = null;
    show("mwSeedConfirmRow", false);
    $("mwSeedConfirm").disabled = false;
    seedNote(
      summary +
        (done ? " Open Products to see them." : "") +
        sameNameText(plan),
    );
    toast(summary);
    if (typeof refreshProducts === "function") await refreshProducts();
    if (window.CatalogueUI && typeof CatalogueUI.render === "function") {
      try {
        CatalogueUI.render();
      } catch (e) {
        /* the Products screen re-renders itself when next opened */
      }
    }
  }

  function onSeedCancel() {
    seedPlan = null;
    show("mwSeedConfirmRow", false);
    seedNote("Import cancelled. Nothing was changed.");
  }

  async function init() {
    await render();
    $("mwLinkTill").addEventListener("click", onLinkTill);
    $("mwConnect").addEventListener("click", onConnect);
    $("mwDisconnect").addEventListener("click", onDisconnect);
    const v = $("mwVerify");
    if (v) v.addEventListener("click", onVerify);
    const code = $("mwCode");
    if (code)
      code.addEventListener("keydown", (e) => {
        if (e.key === "Enter") onVerify();
      });
    const imp = $("mwImport");
    if (imp) imp.addEventListener("click", onImport);
    const pub = $("mwPublish");
    if (pub) pub.addEventListener("click", onPublish);
    const sync = $("mwSync");
    if (sync) sync.addEventListener("click", onSync);
    const seed = $("mwSeed");
    if (seed) seed.addEventListener("click", onSeedPreview);
    const seedC = $("mwSeedConfirm");
    if (seedC) seedC.addEventListener("click", onSeedConfirm);
    const seedX = $("mwSeedCancel");
    if (seedX) seedX.addEventListener("click", onSeedCancel);
    for (const [id, key] of [
      ["mwAutoAdd", "mwaketeAutoAdd"],
      ["mwAutoPublish", "mwaketeAutoPublish"],
    ]) {
      const box = $(id);
      box.checked = (await POSDB.get("settings", key))?.value !== false;
      box.addEventListener("change", async () => {
        await POSDB.put("settings", { key, value: box.checked });
        if (!box.checked) return;
        if (id === "mwAutoAdd") StockLink.lookAgain();
        tick();
      });
    }
    startAuto();
  }

  // The connected store session, for StockLink. Held in memory only.
  const ownerToken = () => (ownerSession && ownerSession.ownerToken) || "";
  return { init, render, ownerToken, wantsNew, publishNew, soon: autoSync };
})();
if (typeof window !== "undefined") window.MwaketeUI = MwaketeUI;
