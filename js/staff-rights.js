/* What each staff role may do on a till. One table, the same as in firestore.rules (canSell, canWriteStock,
 * canManageCatalogue). The rules are the real boundary for the cloud; this keeps the till in step with them, so that
 * nobody makes a change here that the cloud refuses, or that a linked till sends to mwakete.com all the same.
 *
 * settings: the shop's own settings (name, payments, VAT, approval limits, the link with mwakete.com). Owner and manager
 * only (owner's decision, 31 December 2026). Sections with data-settings in index.html are hidden from the others. */
const StaffRights = (() => {
  const RIGHTS = {
    owner: ["sell", "catalogue", "stock", "settings", "report"],
    manager: ["sell", "catalogue", "stock", "settings"],
    cashier: ["sell", "stock"],
    inventory: ["catalogue", "stock"],
    auditor: [],
  };
  const ABOUT = {
    cashier: {
      title: "You are working as a cashier",
      text: "You sell and refund, and you can record stock. Products come from the owner and cannot be edited here.",
    },
    manager: {
      title: "You are working as a manager",
      text: "You sell, and you manage products, stock, orders and shop settings. Your product changes go to the owner's cloud account and the other tills. Only the owner can remove a product for good: Remove archives it.",
    },
    inventory: {
      title: "You are working as inventory staff",
      text: "You manage products, stock and orders. You cannot sell. Your product changes go to the owner's cloud account and the other tills. Only the owner can remove a product for good: Remove archives it.",
    },
    auditor: {
      title: "You are working as an auditor",
      text: "You can read everything on this device and change nothing.",
    },
  };
  /* Everything that changes something, by the right it needs. A new form or button that writes belongs here. */
  const NEEDS = {
    sell: [
      "#registerOpenForm",
      "#registerCloseForm",
      "#quoteForm",
      "#customerForm",
      "#newCustomerSave",
      "#paymentForm",
      "#receiptRefund",
      "#refundForm",
      "#txnCancelSale",
      "#txnCorrect",
      "#deliveryForm",
      "#receiptSend",
      "#txnSend",
      "#sendLast",
      '[data-quote-act="invoice"]',
      '[data-quote-act="decline"]',
      "[data-remove-customer]",
      "[data-discard]",
      "[data-dq]",
    ],
    catalogue: [
      "#productForm",
      "#productEditForm",
      "[data-edit]",
      "[data-ask-remove]",
      "[data-delete]",
      "#bulkApply",
      "#csvImport",
      "#priceListForm",
      "#sheetSave",
      "[data-set-prices]",
      "[data-remove-pricelist]",
      "#poForm",
      "#supplierForm",
      '[data-po-act="order"]',
      '[data-po-act="receive"]',
      '[data-po-act="cancel"]',
    ],
    stock: ["#stockForm", "#takeApply"],
    // [data-settings]: whole sections of Business setup. A backup file holds the settings too.
    settings: ["[data-settings]", "#approvalForm", "#onboardForm", "#backupPanel"],
    report: ["#cloudReportPanel"], // the whole business: only the owner may ask the cloud for it
  };
  // Refused with a message, but still shown: they are part of the till itself.
  const SHOWN = { sell: ["#holdSale"] };

  const known = (role) => (RIGHTS[role] ? role : "cashier");
  const may = (role, right) => RIGHTS[known(role)].includes(right);
  /* The controls that this role lacks the right for. */
  const refused = (role, withShown) =>
    Object.keys(NEEDS)
      .filter((right) => !may(role, right))
      .flatMap((right) => [
        ...NEEDS[right],
        ...((withShown && SHOWN[right]) || []),
      ]);

  /* ---------- on the page ---------- */
  let now = "owner";
  function use(role) {
    now = known(role);
    if (typeof document === "undefined") return;
    let css = document.getElementById("staffRightsCss");
    if (!css) {
      css = document.createElement("style");
      css.id = "staffRightsCss";
      document.head.append(css);
    }
    const list = refused(now);
    css.textContent = list.length
      ? list.join(",") + "{display:none!important}"
      : "";
    for (const el of document.querySelectorAll("[data-settings]"))
      el.classList.toggle("role-hidden", !may(now, "settings"));
  }
  function guard(e) {
    if (!e.target.closest) return;
    const list = refused(now, true);
    if (!list.length || !e.target.closest(list.join(","))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === "submit" || e.target.closest("button"))
      toast("Your staff role cannot do that. Ask the owner or a manager.");
  }
  if (typeof document !== "undefined")
    for (const e of ["submit", "click"])
      document.addEventListener(e, guard, true);

  return {
    RIGHTS,
    NEEDS,
    ABOUT,
    may,
    refused,
    use,
    role: () => now,
    can: (right) => may(now, right),
  };
})();
if (typeof window !== "undefined") window.StaffRights = StaffRights;
if (typeof module !== "undefined") module.exports = StaffRights;
