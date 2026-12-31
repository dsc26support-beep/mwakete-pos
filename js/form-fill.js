/* Filling a form that somebody may be typing in. The screens are drawn again when a sync ends, at any moment. A box that a
 * person has changed and not saved yet keeps what they typed; all others show what is saved. */
const FormFill = (() => {
  const typed = new WeakSet();
  const mark = (e) => {
    if (e.target && e.target.form) typed.add(e.target);
  };
  /* Puts a saved value in a box, unless it holds an unsaved change. */
  function set(el, value) {
    if (!el || typed.has(el)) return false;
    if (el.type === "checkbox") el.checked = !!value;
    else el.value = value;
    return true;
  }
  /* The form was saved: its boxes follow the saved values again. */
  function saved(form) {
    for (const el of form.elements) typed.delete(el);
  }
  if (typeof document !== "undefined")
    for (const e of ["input", "change"])
      document.addEventListener(e, mark, true);
  return { set, saved, mark };
})();
if (typeof window !== "undefined") window.FormFill = FormFill;
if (typeof module !== "undefined") module.exports = FormFill;
