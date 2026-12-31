/* A product put away on this till can still be for sale on mwakete.com: each side has its own Archive. After an
 * archive, a bulk archive or a removal the till asks whether to stop selling it online too. Never without the question,
 * and never for a listing of which another kind (size, colour) is still sold. Archiving online can be undone there. */
const OnlineArchive = (() => {
  const listingOf = (p) => String((p && p.mwaketeProductId) || "");
  const names = (list) =>
    list
      .slice(0, 10)
      .map((p) => p.name)
      .join(", ") +
    (list.length > 10 ? " and " + (list.length - 10) + " more" : "");

  /* Of the products put away: one per listing, and only where nothing else on this till still sells that listing.
   * kept: the listing stays, because another kind of it is still sold here. */
  function plan(away, all) {
    const sold = new Set(
      (all || [])
        .filter((p) => p && !p.archived && listingOf(p))
        .map(listingOf),
    );
    const out = { ask: [], kept: [] };
    const seen = new Set();
    for (const p of away || []) {
      const id = listingOf(p);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      (sold.has(id) ? out.kept : out.ask).push(p);
    }
    return out;
  }

  /* What to do with one listing. here = how many of its kinds this till has put away. */
  function verdict(p, listing, here) {
    if (!listing) return "missing";
    if (listing.unseen === "archived") return "already";
    // This till stands for some kinds only: the others may well be for sale.
    if (p.mwaketeVariantId && listing.variantCount > here) return "other kinds";
    return "archive";
  }

  async function putAway(away) {
    const all = await POSDB.all("products");
    const { ask } = plan(away, all);
    if (!ask.length) return;
    const one = ask.length === 1;
    if (!MwaketeUI.ownerToken())
      return alert(
        names(ask) +
          " may still be for sale on mwakete.com, and shoppers can order " +
          (one ? "it" : "them") +
          ". This till is not connected to your store account, so archive " +
          (one ? "it" : "them") +
          " there: sign in on mwakete.com, open Products and tap Archive.",
      );
    if (
      !confirm(
        "Stop selling " +
          (one ? names(ask) : "these " + ask.length + " products") +
          " on mwakete.com too?" +
          (one ? "" : "\n\n" + names(ask)) +
          "\n\nOK: shoppers no longer see " +
          (one ? "it" : "them") +
          ". You can bring " +
          (one ? "it" : "them") +
          " back there with Unarchive.\nCancel: shoppers can still order " +
          (one ? "it." : "them."),
      )
    )
      return;
    toast("Archiving on mwakete.com…");
    const done = [];
    const look = [];
    try {
      const listings = new Map(
        (
          await MwaketeIntegration.listOwnerProducts(MwaketeUI.ownerToken())
        ).map((m) => [m.mwaketeProductId, m]),
      );
      for (const p of ask) {
        const id = listingOf(p);
        // At least this one: a removed product is no longer in the list.
        const here = Math.max(
          1,
          all.filter((x) => x && listingOf(x) === id).length,
        );
        const v = verdict(p, listings.get(id), here);
        if (v === "missing")
          look.push(p.name + ": not found in the connected store");
        else if (v === "other kinds")
          look.push(
            p.name +
              ": this listing has other kinds too, change it on mwakete.com, Products",
          );
        else if (v === "already") done.push(p);
        else
          try {
            await MwaketeIntegration.archiveProduct(MwaketeUI.ownerToken(), id);
            done.push(p);
          } catch (e) {
            look.push(p.name + ": " + e.message);
          }
      }
    } catch (e) {
      look.push(e.message);
    }
    if (done.length) {
      if (window.Audit)
        Audit.log("product-edit", names(done) + " archived on mwakete.com");
      toast(
        names(done) +
          (done.length === 1 ? " is" : " are") +
          " archived on mwakete.com too.",
      );
    }
    if (look.length)
      alert(
        "Not archived on mwakete.com, so shoppers may still order:\n\n" +
          look.slice(0, 10).join("\n"),
      );
  }

  /* Back on the till. Online it needs the listing checks again, so that stays a tap on mwakete.com; here it is said. */
  async function broughtBack(back) {
    const mine = new Set((back || []).map(listingOf).filter(Boolean));
    if (!mine.size || !MwaketeUI.ownerToken()) return;
    try {
      const still = (
        await MwaketeIntegration.listOwnerProducts(MwaketeUI.ownerToken())
      ).filter((m) => m.unseen === "archived" && mine.has(m.mwaketeProductId));
      if (still.length)
        alert(
          names(still) +
            (still.length === 1 ? " is" : " are") +
            " still archived on mwakete.com. To sell there again: open Products on mwakete.com and tap Unarchive.",
        );
    } catch {
      /* only a reminder: Publish names it too */
    }
  }

  /* before, after: the same products as they were and as they were saved. */
  async function changed(before, after) {
    const was = new Map(before.map((p) => [p.id, !!p.archived]));
    await putAway(after.filter((p) => p.archived && was.get(p.id) === false));
    await broughtBack(
      after.filter((p) => !p.archived && was.get(p.id) === true),
    );
  }

  return { plan, verdict, putAway, changed };
})();
if (typeof window !== "undefined") window.OnlineArchive = OnlineArchive;
if (typeof module !== "undefined") module.exports = OnlineArchive;
