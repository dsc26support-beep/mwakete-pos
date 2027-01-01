/* The barcode of a product, on the Add and the Edit form.
 * A new product needs one: scanned, typed, or "No barcode", and then the till makes an internal SKU (owner, 1 January 2027).
 * Products from before keep what they have: Edit does not ask. Logic lives in scan.js (ScanCore). */
const ProductCode = (() => {
  const S = ScanCore;
  const $ = (id) => document.getElementById(id);
  const all = () => POSDB.all("products");
  const forms = () => [$("productForm"), $("productEditForm")];
  let editing = null; // the product in the Edit form, as it was opened

  const parts = (form) => ({
    input: form.elements.sku,
    none: form.elements.noBarcode,
    note: form.querySelector("[data-code-note]"),
  });

  function say(form, text, other) {
    const { note, input } = parts(form);
    note.textContent = text || "";
    note.classList.toggle("is-wrong", !!text);
    input.setAttribute("aria-invalid", String(!!text));
    if (!other) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "text-button";
    b.textContent = "Open " + other.name;
    b.addEventListener("click", () => {
      say(form, "");
      CatalogueUI.openEdit(other.id);
    });
    note.append(" ", b);
  }

  /* Puts a scanned or typed code in the form. */
  function set(form, code) {
    const { input, none } = parts(form);
    input.readOnly = false;
    input.value = code;
    none.checked = S.isOwnSku(code);
    say(form, "");
  }

  const taken = (holder, code) =>
    holder.pack
      ? "The " +
        holder.pack.name +
        " of " +
        holder.product.name +
        " already has the barcode " + code + "."
      : holder.product.name +
        (holder.product.archived ? " (archived)" : "") +
        " already has the barcode " + code + ".";

  /* Another product with this code: says so, with a way to it. Returns true when there is none. */
  async function free(form, code) {
    const mine = form === $("productEditForm") ? editing : null;
    if (
      !code ||
      (mine && [mine.sku, mine.barcode].some((c) => c && S.sameCode(c, code)))
    )
      return true;
    const holder = S.findByCode(await all(), code, mine && mine.id);
    if (!holder) return true;
    say(form, taken(holder, code), holder.product);
    return false;
  }

  /* Before a save. Returns false when it must not be saved; the form then says why. */
  async function check(form) {
    const { input, none } = parts(form);
    if (none.checked && !input.value) await onNoBarcode(form); // saved right after the tick
    const code = S.clean(input.value);
    if (form === $("productForm") && !code) {
      say(form, 'Scan or type the barcode. Nothing on it? Tick "No barcode".');
      input.focus();
      return false;
    }
    say(form, "");
    if (
      (await free(form, code)) &&
      (await free(form, S.clean(form.elements.barcode.value)))
    )
      return true;
    input.scrollIntoView({ block: "center" });
    return false;
  }

  async function onNoBarcode(form) {
    const { input, none } = parts(form);
    say(form, "");
    if (!none.checked) {
      input.readOnly = false;
      input.value = "";
      return input.focus();
    }
    const old = form === $("productEditForm") && editing && editing.sku;
    input.value = S.isOwnSku(old) ? old : S.newSku(await all());
    input.readOnly = true;
  }

  /* The Edit form was filled with this product. */
  function opened(product) {
    editing = product;
    const form = $("productEditForm");
    set(form, product.sku || "");
    parts(form).input.readOnly = S.isOwnSku(product.sku);
  }

  /* Internal SKUs for new products that come without a question, as from a file. Returns how many. */
  function fill(items, products) {
    const known = products.concat(items);
    let n = 0;
    for (const p of items)
      if (!p.sku && !p.barcode) {
        p.sku = S.newSku(known);
        n++;
      }
    return n;
  }

  function init() {
    for (const form of forms()) {
      const { input, none } = parts(form);
      none.addEventListener("change", () => onNoBarcode(form));
      input.addEventListener("input", () => say(form, ""));
      input.addEventListener("change", () => free(form, S.clean(input.value)));
      // A scanner ends with Enter: that goes to the next box, it does not save a half-filled form.
      for (const box of [input, form.elements.barcode])
        box.addEventListener("keydown", (e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const empty = ["name", "price"]
            .map((n) => form.elements[n])
            .find((x) => !x.value);
          if (empty) empty.focus();
          else box.blur();
        });
      form.addEventListener("reset", () => {
        input.readOnly = false;
        say(form, "");
      });
    }
  }
  return { init, set, check, opened, fill };
})();
if (typeof window !== "undefined") window.ProductCode = ProductCode;
