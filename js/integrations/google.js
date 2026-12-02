/* Google backend adapter.
 * The business owner must explicitly authorise the Google OAuth flow.
 * Do not put client secrets or service-account keys in this browser application.
 * A production provisioning service must create/assign the business spreadsheet and
 * Apps Script deployment, then save only the resulting Web App URL here.
 *
 * The sample Apps Script cannot check who is calling it, so nothing is sent to an address until the owner has
 * confirmed that exact address once (apiUrlAck). An address that was never confirmed (for example one saved by an
 * older version of the app) pauses this sync; sales stay safe on the device and the cloud-account path is unaffected.
 */
const GoogleBackend = {
  NOTICE:
    "This Google Sheets backend cannot check who is calling it. Anyone who learns its web address could send it data. " +
    "Use it only with your own spreadsheet, and do not use real customer or payment data until sign-in is added " +
    "(see SECURITY.md). Save this address?",
  // Returns the cleaned address, or throws a message fit to show the user.
  normalise(webAppUrl) {
    let u;
    try {
      u = new URL(webAppUrl);
    } catch (e) {
      throw new Error("Enter a valid HTTPS Google Apps Script Web App URL.");
    }
    if (u.protocol !== "https:" || u.hostname !== "script.google.com")
      throw new Error("Enter a valid HTTPS Google Apps Script Web App URL.");
    return u.href;
  },
  async configure(webAppUrl) {
    await POSDB.put("settings", {
      key: "apiUrl",
      value: this.normalise(webAppUrl),
    });
  },
  async isAcknowledged(href) {
    const a = (await POSDB.get("settings", "apiUrlAck"))?.value;
    return !!a && typeof href === "string" && a.url === href;
  },
  async acknowledge(href) {
    await POSDB.put("settings", {
      key: "apiUrlAck",
      value: { url: href, at: Date.now() },
    });
  },
  async sync(payload) {
    const setting = await POSDB.get("settings", "apiUrl");
    if (!setting?.value) return { configured: false };
    if (!(await this.isAcknowledged(setting.value)))
      return { configured: false, unconfirmed: true };
    // Apps Script web apps commonly require no-cors for simple POST from browsers.
    // no-cors responses are opaque, so this adapter intentionally does not mark sales
    // synced on an opaque response. Use the documented authenticated relay/CORS endpoint.
    const response = await fetch(setting.value, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow",
    });
    if (!response.ok)
      throw new Error("Google backend returned HTTP " + response.status);
    return await response.json();
  },
};
if (typeof module !== "undefined" && module.exports)
  module.exports = GoogleBackend;
