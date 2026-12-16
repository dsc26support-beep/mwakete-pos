/* Setup screen for the optional Mwakete Marketplace link. It is honest about being not connected. */
const MwaketeUI = (() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s).replace(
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
  async function render() {
    const s = await MwaketeIntegration.status();
    $("mwStatus").textContent = s.connected ? "Connected" : "Not connected";
    $("mwReason").textContent = s.reason;
    // The marketplace API is known now (funnel Milestones A/B), so there is no
    // "what the team must supply" list any more.
    if ($("mwNeeds")) $("mwNeeds").innerHTML = "";
    $("mwConnect").disabled = !s.configured;
    $("mwDisconnect").disabled = !s.connected;
  }
  async function init() {
    await render();
    $("mwConnect").addEventListener("click", async () => {
      // The adapter is ready (Milestone B); the full "Sign in with your Mwakete
      // account" flow + catalogue copy lands in the next update (Milestone C).
      toast("Signing in with your Mwakete account is coming in the next update.");
    });
    $("mwDisconnect").addEventListener("click", async () => {
      await MwaketeIntegration.disconnect();
      await render();
      toast("Nothing was connected.");
    });
  }
  return { init, render };
})();
if (typeof window !== "undefined") window.MwaketeUI = MwaketeUI;
