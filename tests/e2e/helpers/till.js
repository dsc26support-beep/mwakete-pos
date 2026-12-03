/* Shared helpers for the browser tests of the compact till.
 *  - Screens open from the ☰ menu (drawer): openView() opens it when needed, then picks the screen.
 *  - navVisible() answers "is this screen offered in the menu?" without leaving the menu open.
 *  - The cart's PAY button opens a payment sheet: openPay() opens it, completeSale() opens it if needed and completes.
 * Every function takes the Playwright page first, so tests with several pages (owner, cashier) use the same helpers. */

const MENU = "#menuButton";
const DRAWER = "#drawer";

async function menuIsOpen(page) {
  return page
    .locator(DRAWER + ":not(.hidden)")
    .count()
    .then((n) => n > 0);
}

async function openMenu(page) {
  if (await menuIsOpen(page)) return;
  // A refused sale leaves the payment sheet open so it can be fixed; a person would press Cancel before going elsewhere.
  await closePay(page);
  // On a phone the cart is a bottom sheet that covers the top bar; close it first, as a person would.
  if ((await page.locator("#cartPanel.open").count()) > 0) {
    await page.click("#cartClose");
    await page.waitForSelector("#cartBackdrop.hidden", { state: "attached" });
  }
  await page.click(MENU);
  await page.waitForSelector(DRAWER + ":not(.hidden)");
}

async function closeMenu(page) {
  if (!(await menuIsOpen(page))) return;
  await page.keyboard.press("Escape");
  await page.waitForSelector(DRAWER + ".hidden", { state: "attached" });
}

// Go to a screen by its data-view name ("setup", "products", "sale", ...). The menu closes by itself afterwards.
async function openView(page, view) {
  const button = page.locator('[data-view="' + view + '"]').first();
  if (!(await button.isVisible())) await openMenu(page);
  await button.click();
  await page.waitForSelector(DRAWER + ".hidden", { state: "attached" });
}

// True when the menu offers that screen (it is not hidden by the edition, a role or a missing feature).
async function navVisible(page, view) {
  const wasOpen = await menuIsOpen(page);
  await openMenu(page);
  const shown = await page
    .locator('[data-view="' + view + '"]')
    .first()
    .isVisible();
  if (!wasOpen) await closeMenu(page);
  return shown;
}

const SHEET = "#paySheet";
async function payIsOpen(page) {
  return page
    .locator(SHEET + ":not(.hidden)")
    .count()
    .then((n) => n > 0);
}
// Opens the payment sheet (PAY button). The controls inside (method, cash received, split, reference) are usable afterwards.
async function openPay(page) {
  if (await payIsOpen(page)) return;
  await page.click("#payOpen");
  await page.waitForSelector(SHEET + ":not(.hidden)");
}
// Cancel in the sheet (does nothing when it is not open).
async function closePay(page) {
  if (!(await payIsOpen(page))) return;
  await page.click("#payClose");
  await page.waitForSelector(SHEET + ".hidden", { state: "attached" });
}
// Presses "Complete sale" inside the sheet, opening it first when needed.
async function completeSale(page) {
  await openPay(page);
  await page.click("#checkout");
}

module.exports = {
  openMenu,
  closeMenu,
  openView,
  navVisible,
  openPay,
  closePay,
  completeSale,
};
