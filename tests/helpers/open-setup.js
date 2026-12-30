/* Business setup is a list of closed drop-downs. Suites that test what is inside them start with all of them open;
 * tests/e2e/setup.e2e.js tests the drop-downs themselves. Call before page.goto(). */
module.exports = (page) =>
  page.addInitScript(() =>
    document.addEventListener("DOMContentLoaded", () => {
      for (const d of document.querySelectorAll("details.setup-sec"))
        d.open = true;
    }),
  );
