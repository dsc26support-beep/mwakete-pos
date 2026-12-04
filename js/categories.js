/* CategoryCore — the product categories, matching Mwakete Marketplace's own seller categories.
 * Source: Mwakete's assets/js/helpers.js `CATEGORIES` and docs/categories.md (16 seller categories; "Featured" is a view and
 * "Other" is no longer offered to sellers, so neither is listed). The ids are Mwakete's ids, so a later link can match on them.
 * This is a fixed copy (no live call). Top-level categories only; Mwakete's subcategories are not copied.
 * A product keeps the category LABEL in `product.category`, as before; the id is found with idOf(label).
 * suggest() is plain keyword matching on the device: nothing is sent anywhere, and it never guesses (a tie or no hit = null). */
const CategoryCore = (() => {
  const LIST = [
    ["food", "Food & Groceries", 1],
    ["fashion", "Fashion & Beauty", 2],
    ["electronics", "Electronics & Phones", 3],
    ["home", "Home & Living", 4],
    ["building", "Building & Hardware", 5],
    ["vehicles", "Vehicles & Transport", 6],
    ["fishing", "Fishing & Marine", 7],
    ["agriculture", "Agriculture & Local Products", 8],
    ["handicrafts", "Handicrafts & Souvenirs", 9],
    ["property", "Property & Accommodation", 10],
    ["services", "Services", 11],
    ["education", "Education & Jobs", 12],
    ["events", "Events & Travel", 13],
    ["solar", "Everything Solar", 14],
    ["hire", "Hire", 15],
    ["rental", "Rental", 16],
  ].map(([id, label, order]) => ({ id, label, order }));

  const KEYWORDS = {
    food: "rice flour sugar salt oil tea coffee milk bread biscuit biscuits noodles noodle tin tinned corned beef fish tuna sardine mackerel chicken meat sausage egg eggs butter jam cereal oats pasta spaghetti soup sauce soy vinegar water juice drink drinks soda cola coke fanta sprite beer snack snacks chips lolly lollies candy chocolate sweets ice cream yoghurt cheese onion potato kumara taro breadfruit coconut banana apple orange fruit vegetable vegetables groceries grocery baby formula cooking",
    fashion:
      "shirt tshirt t-shirt dress skirt shorts trousers pants jeans jacket hat cap shoes shoe sandals sandal slippers jandals socks underwear bra swimwear lavalava sarong cloth fabric clothes clothing watch jewellery jewelry ring necklace earrings handbagperfume lotion cream soap shampoo conditioner makeup lipstick nail polish hair beauty deodorant",
    electronics:
      "phone mobile smartphone iphone android charger cable usb earphones headphones speaker radio tv television laptop computer tablet camera battery powerbank power bank adapter sim memory card sd flash drive printer router bluetooth torch flashlight",
    home: "pot pan plate cup mug spoon fork knife bowl bucket basin broom mop mat mattress pillow blanket sheet towel curtain chair table bed shelf fridge freezer fan iron kettle cooker stove gas lamp bulb candle detergent bleach cleaner laundry",
    building:
      "cement sand gravel timber wood plywood nail nails screw screws hammer saw drill paint brush roofing iron sheet corrugated tin sheet pipe tap toilet sink wire cable conduit padlock lock hinge bolt nut spanner wrench shovel spade axe tool tools ladder",
    vehicles:
      "car truck motorbike motorcycle scooter bicycle bike tyre tyres tire tires engine oil petrol diesel fuel spark plug brake outboard motor boat parts vehicle helmet",
    fishing:
      "fishing net nets hook hooks line rod reel lure sinker float lobster pot trap spear snorkel mask fins boat oar paddle canoe outboard marine rope anchor",
    agriculture:
      "copra seaweed pandanus breadfruit taro babai coconut toddy kamaimai fresh produce seedlings seeds seed fertiliser fertilizer garden pig chicken feed local honey",
    handicrafts:
      "handicraft handicrafts souvenir souvenirs carving carved woven weaving basket fan mat pandanus shell shells necklace wood carving model canoe craft crafts tapa",
    property:
      "house land room rooms accommodation guesthouse guest house lodge hotel motel apartment flat unit lease sale property",
    services:
      "repair repairs service services cleaning laundry haircut hairdresser barber tailor sewing printing photocopy photocopying photo delivery transport plumber electrician carpenter builder mechanic",
    education:
      "school tuition lesson lessons course training book books notebook pen pencil exercise stationery uniform job jobs vacancy work",
    events:
      "event events ticket tickets wedding party catering decoration travel tour flight ferry trip holiday booking",
    solar:
      "solar panel panels inverter charge controller lantern lamp light lights battery lithium kit pv",
    hire: "hire hiring for hire",
    rental: "rental rent rentals for rent",
  };

  const norm = (s) =>
    String(s == null ? "" : s)
      .toLowerCase()
      .replace(/[^a-z0-9&\- ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const padded = (s) =>
    " " + norm(s).replace(/[&-]/g, " ").replace(/\s+/g, " ") + " ";

  // Words and phrases per category, as padded strings so "rice" matches the word, not "price".
  const INDEX = LIST.map((c) => ({
    id: c.id,
    terms: [...new Set((KEYWORDS[c.id] || "").split(/\s+/).filter(Boolean))],
    phrases: [],
  }));
  // A few multi-word phrases score higher than single words.
  const PHRASES = {
    food: ["tin fish", "corned beef", "ice cream", "baby formula"],
    electronics: ["power bank", "flash drive", "memory card"],
    solar: ["solar panel", "charge controller"],
    building: ["roofing iron", "corrugated tin", "spark plug"],
    vehicles: ["spark plug"],
    fishing: ["fishing net", "fishing line", "fishing rod"],
    handicrafts: ["model canoe", "wood carving"],
    agriculture: ["fresh produce"],
    hire: ["for hire"],
    rental: ["for rent"],
    property: ["guest house"],
    fashion: ["nail polish"],
  };
  for (const c of INDEX) c.phrases = PHRASES[c.id] || [];

  const byId = new Map(LIST.map((c) => [c.id, c]));
  const byLabel = new Map(LIST.map((c) => [norm(c.label), c]));
  const ALIASES = new Map([
    ["food", "food"],
    ["groceries", "food"],
    ["grocery", "food"],
    ["food and groceries", "food"],
    ["fashion", "fashion"],
    ["beauty", "fashion"],
    ["clothing", "fashion"],
    ["clothes", "fashion"],
    ["electronics", "electronics"],
    ["phones", "electronics"],
    ["home", "home"],
    ["household", "home"],
    ["hardware", "building"],
    ["building", "building"],
    ["vehicles", "vehicles"],
    ["transport", "vehicles"],
    ["fishing", "fishing"],
    ["marine", "fishing"],
    ["agriculture", "agriculture"],
    ["local products", "agriculture"],
    ["handicrafts", "handicrafts"],
    ["handicraft", "handicrafts"],
    ["souvenirs", "handicrafts"],
    ["property", "property"],
    ["accommodation", "property"],
    ["services", "services"],
    ["service", "services"],
    ["education", "education"],
    ["jobs", "education"],
    ["events", "events"],
    ["travel", "events"],
    ["solar", "solar"],
    ["hire", "hire"],
    ["rental", "rental"],
    ["rentals", "rental"],
  ]);

  const labelOf = (id) => (byId.get(String(id)) || {}).label || "";
  // Exact label or id (any case) -> the Mwakete id, else "".
  function idOf(label) {
    const n = norm(label);
    if (!n) return "";
    const c = byLabel.get(n) || byId.get(n);
    return c ? c.id : "";
  }
  const isListed = (label) => !!idOf(label);
  // A typed category -> the matching Mwakete label (exact, id, or a well-known alias), else "".
  function match(text) {
    const id = idOf(text);
    if (id) return labelOf(id);
    const a = ALIASES.get(norm(text).replace(/ & /g, " and "));
    return a ? labelOf(a) : "";
  }
  // Free text (a product name, maybe plus its old category) -> {id,label} or null. Never guesses on a tie.
  function suggest(text) {
    const hay = padded(text);
    if (hay.trim() === "") return null;
    let best = null,
      bestScore = 0,
      tie = false;
    for (const c of INDEX) {
      let score = 0;
      for (const p of c.phrases) if (hay.includes(" " + p + " ")) score += 3;
      for (const t of c.terms) if (hay.includes(" " + t + " ")) score += 1;
      if (score > bestScore) {
        best = c.id;
        bestScore = score;
        tie = false;
      } else if (score && score === bestScore) tie = true;
    }
    if (!best || tie) return null;
    return { id: best, label: labelOf(best) };
  }
  /* The one-time move of existing free-text categories. products -> {changes:[{id, from, to}], kept} where `kept` is how many
   * typed categories were left as typed. Products with no category, or already on the list, are not touched. */
  function plan(products) {
    const changes = [];
    let kept = 0;
    for (const p of Array.isArray(products) ? products : []) {
      const from = String((p && p.category) || "").trim();
      if (!from || isListed(from)) continue;
      const to =
        match(from) || (suggest(from + " " + (p.name || "")) || {}).label || "";
      if (to) changes.push({ id: p.id, from: p.category, to });
      else kept++;
    }
    return { changes, kept };
  }
  // Order for the till rail: Mwakete order first, anything else (kept as typed) after, A to Z.
  function rank(label) {
    const c = byLabel.get(norm(label));
    return c ? c.order : 1000;
  }
  // <option> HTML for a category <select>. `legacy` = a product's own text that is not on the list (kept so editing
  // a product never silently changes it).
  function optionsHtml(esc, selected, legacy) {
    const sel = String(selected || "");
    const rows = ['<option value="">No category</option>'];
    for (const c of LIST)
      rows.push(
        `<option value="${esc(c.label)}"${c.label === sel ? " selected" : ""}>${esc(c.label)}</option>`,
      );
    if (legacy && !isListed(legacy))
      rows.push(
        `<option value="${esc(legacy)}"${legacy === sel ? " selected" : ""}>${esc(legacy)} (not on Mwakete list)</option>`,
      );
    return rows.join("");
  }

  const api = {
    LIST,
    labelOf,
    idOf,
    isListed,
    match,
    suggest,
    plan,
    rank,
    optionsHtml,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
/* Browser part: every <select data-category> offers the 16 categories; the add-product form suggests one from the name. */
if (typeof window !== "undefined") {
  window.CategoryCore = CategoryCore;
  const escHtml = (s) =>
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
  // Fills one select. `legacy` keeps a product's own text (not on the list) as an extra option.
  CategoryCore.fillSelect = (select, selected, legacy) => {
    if (!select) return;
    select.innerHTML = CategoryCore.optionsHtml(escHtml, selected, legacy);
    select.value =
      selected && [...select.options].some((o) => o.value === selected)
        ? selected
        : "";
  };
  const start = () => {
    document
      .querySelectorAll("select[data-category]")
      .forEach((s) => CategoryCore.fillSelect(s, ""));
    const form = document.getElementById("productForm");
    if (!form || !form.elements.category) return;
    const cat = form.elements.category;
    // Suggest only while the shop has not chosen a category itself.
    cat.addEventListener("change", () => (cat.dataset.auto = ""));
    form.elements.name.addEventListener("input", () => {
      if (cat.value && cat.dataset.auto !== "1") return;
      const s = CategoryCore.suggest(form.elements.name.value);
      cat.value = s ? s.label : "";
      cat.dataset.auto = s ? "1" : "";
    });
    form.addEventListener("reset", () => (cat.dataset.auto = ""));
  };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start);
  else start();
}
