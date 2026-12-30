/* Busy: three dots turn beside a button's words while its work is still going on.
 * Loaded before every other script. A click or submit handler that returns a promise is timed: when it is not done after
 * a moment, its button gets aria-busy="true", and css/app.css draws the dots. So every button has them, also ones added
 * later, and a button that answers at once never flickers. The words, the size and whether it can be pressed stay the same. */
const Busy = (() => {
  const WAIT_MS = 300;
  const open = new WeakMap(); // button -> how many jobs it waits for

  function track(button, job) {
    if (!button || !job || typeof job.finally !== "function") return job;
    open.set(button, (open.get(button) || 0) + 1);
    const timer = setTimeout(
      () => button.setAttribute("aria-busy", "true"),
      WAIT_MS,
    );
    // finally(), not then(): a failure still reaches the app's own error log.
    return job.finally(() => {
      clearTimeout(timer);
      const left = open.get(button) - 1;
      open.set(button, left);
      if (!left) button.removeAttribute("aria-busy");
    });
  }
  /* The button an event came from. Page tabs and product tiles are not buttons that load something. */
  function buttonOf(e) {
    const b =
      e.type === "submit"
        ? e.submitter ||
          (e.target.querySelector &&
            e.target.querySelector('button[type="submit"]'))
        : e.target.closest && e.target.closest("button,a.button");
    return b && !b.matches("[data-view],[data-nav],[data-add]") ? b : null;
  }

  function install(proto) {
    const add = proto.addEventListener;
    const remove = proto.removeEventListener;
    const timed = new WeakMap(); // handler -> the timed one, so it can be taken off again
    const wants = (type, fn) =>
      (type === "click" || type === "submit") && typeof fn === "function";
    proto.addEventListener = function (type, fn, opts) {
      if (!wants(type, fn)) return add.call(this, type, fn, opts);
      if (!timed.has(fn))
        timed.set(fn, function (e) {
          const button = buttonOf(e); // before the handler: it may redraw the list the button is in
          const r = fn.call(this, e);
          track(button, r);
          return r;
        });
      return add.call(this, type, timed.get(fn), opts);
    };
    proto.removeEventListener = function (type, fn, opts) {
      return remove.call(
        this,
        type,
        (wants(type, fn) && timed.get(fn)) || fn,
        opts,
      );
    };
  }

  return { WAIT_MS, track, buttonOf, install };
})();
if (typeof module !== "undefined") module.exports = Busy;
if (typeof window !== "undefined") Busy.install(EventTarget.prototype);
