/* Customer box at the till: type part of a name or phone number, pick a match, or add a new customer without leaving
 * the sale. The hidden <select id="saleCustomer"> stays the one record of who is chosen; the other screens read and
 * set it, and this box shows it. Customers are saved on this device only. */
const CustomerPickerUI = (() => {
  const R = RetailCore,
    $ = (id) => document.getElementById(id);
  const MAX_SHOWN = 8;
  let customers = [];
  let options = []; // what the open list shows: {kind: "walkin" | "customer" | "new", c}
  let active = -1;

  const chosen = () =>
    customers.find((c) => c.id === $("saleCustomer").value) || null;
  const isOpen = () => !$("customerOptions").classList.contains("hidden");

  /* Show the chosen customer in the box. Left alone while someone is typing in it. */
  function show() {
    if (isOpen()) return;
    const c = chosen();
    $("customerSearch").value = c ? c.name : "";
  }
  function setCustomers(list) {
    customers = list || [];
    show();
  }
  function choose(id) {
    close();
    $("saleCustomer").value = id;
    // The till reacts to this (a trade customer switches the price list).
    $("saleCustomer").dispatchEvent(new Event("change", { bubbles: true }));
    show();
  }

  /* ---------- list ---------- */
  function mark(i) {
    active = i;
    [...$("customerOptions").children].forEach((el, n) => {
      el.setAttribute("aria-selected", String(n === i));
      if (n === i) el.scrollIntoView({ block: "nearest" });
    });
    if (i >= 0)
      $("customerSearch").setAttribute("aria-activedescendant", "custOpt" + i);
    else $("customerSearch").removeAttribute("aria-activedescendant");
  }
  function open(query) {
    const found = R.findCustomers(customers, query);
    options = [
      ...(query.trim() ? [] : [{ kind: "walkin" }]),
      ...found.slice(0, MAX_SHOWN).map((c) => ({ kind: "customer", c })),
      { kind: "new" },
    ];
    $("customerOptions").innerHTML = options
      .map((o, i) => {
        const text =
          o.kind === "walkin"
            ? "Walk-in (no name)"
            : o.kind === "new"
              ? "+ New customer" +
                (query.trim() ? ": " + R.esc(query.trim()) : "…")
              : R.esc(o.c.name) +
                (o.c.phone ? ` <small>${R.esc(o.c.phone)}</small>` : "");
        return `<div id="custOpt${i}" class="picker-option${o.kind === "new" ? " picker-add" : ""}" role="option" aria-selected="false" data-option="${i}">${text}</div>`;
      })
      .join("");
    $("customerOptions").classList.remove("hidden");
    $("customerSearch").setAttribute("aria-expanded", "true");
    const more = found.length - MAX_SHOWN;
    $("customerMore").textContent =
      more > 0
        ? more + " more. Keep typing to find them."
        : query.trim() && !found.length
          ? "No saved customer matches."
          : "";
    // Enter picks the first match, but never adds a customer or drops the name by surprise.
    mark(query.trim() && found.length ? 0 : -1);
  }
  function close() {
    $("customerOptions").classList.add("hidden");
    $("customerSearch").setAttribute("aria-expanded", "false");
    $("customerSearch").removeAttribute("aria-activedescendant");
    $("customerMore").textContent = "";
    active = -1;
  }
  function pick(i) {
    const o = options[i];
    if (!o) return;
    if (o.kind === "new") {
      const typed = $("customerSearch").value.trim();
      const c = chosen();
      close();
      show();
      openNew(c && c.name === typed ? "" : typed);
    } else choose(o.kind === "customer" ? o.c.id : "");
  }
  function onKey(e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen()) return open("");
      const step = e.key === "ArrowDown" ? 1 : -1;
      const n = options.length;
      mark(active < 0 ? (step > 0 ? 0 : n - 1) : (active + step + n) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (isOpen() && active >= 0) pick(active);
    } else if (e.key === "Escape" && isOpen()) {
      close();
      show();
    }
  }
  // Leaving the box: an emptied box means Walk-in; text that was never picked is not a customer, so it goes away.
  function onBlur() {
    if (!isOpen()) return;
    const emptied = !$("customerSearch").value.trim() && chosen();
    close();
    if (emptied) choose("");
    else show();
  }

  /* ---------- new customer ---------- */
  function openNew(typed) {
    const isPhone = /^\+?[0-9 ()-]{5,20}$/.test(typed);
    $("newCustomerName").value = isPhone ? "" : typed;
    $("newCustomerPhone").value = isPhone ? typed : "";
    $("customerNew").classList.remove("hidden");
    $(isPhone || !typed ? "newCustomerName" : "newCustomerPhone").focus();
  }
  function closeNew() {
    $("customerNew").classList.add("hidden");
    $("customerSearch").focus();
    close();
  }
  let saving = false; // a second tap must not save the customer twice
  async function saveNew() {
    if (saving) return;
    saving = true;
    try {
      const input = {
        name: $("newCustomerName").value,
        phone: $("newCustomerPhone").value,
      };
      const same = R.sameCustomer(customers, input);
      const r = same
        ? { ok: true, item: same }
        : await R.addCustomer(
            POSDB,
            input,
            crypto.randomUUID
              ? crypto.randomUUID()
              : "c-" + Date.now() + "-" + Math.random().toString(16).slice(2),
          );
      if (!r.ok) return toast(r.error);
      await RetailUI.render(); // refreshes the list here and on the Customers page
      closeNew();
      choose(r.item.id);
      toast(
        same
          ? r.item.name + " was already saved, and is now chosen."
          : r.item.name + " saved on this device and chosen for this sale.",
      );
    } finally {
      saving = false;
    }
  }

  function init() {
    const box = $("customerSearch");
    box.addEventListener("focus", () => {
      box.select();
    });
    box.addEventListener("click", () => {
      if (!isOpen()) open("");
    });
    box.addEventListener("input", () => open(box.value));
    box.addEventListener("keydown", onKey);
    box.addEventListener("blur", onBlur);
    // Keeps the focus in the box, so "blur" does not close the list before the tap counts.
    $("customerOptions").addEventListener("mousedown", (e) =>
      e.preventDefault(),
    );
    $("customerOptions").addEventListener("click", (e) => {
      const o = e.target.closest("[data-option]");
      if (o) pick(Number(o.dataset.option));
    });
    $("newCustomerSave").addEventListener("click", saveNew);
    $("newCustomerCancel").addEventListener("click", closeNew);
    $("customerNew").addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeNew();
      if (e.key === "Enter" && e.target.matches("input")) {
        e.preventDefault();
        saveNew();
      }
    });
  }
  return { init, setCustomers, show, choose };
})();
window.CustomerPickerUI = CustomerPickerUI;
