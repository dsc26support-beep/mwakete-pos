# Integration Hub push — provisioning (one-time)

Turn on sending in-store POS sales to the **mwakete.com** marketplace Integration
Hub, so a counter sale adjusts the shared marketplace stock. The code (backend
signer + frontend push) ships in the app; this is the owner-only setup that
switches it on. It is **off until all of the steps below are done**.

How it works: the POS frontend never holds the signing secret. On each synced
sale it posts the raw event to the POS's own Google Apps Script backend, which
signs it (HMAC-SHA256) with the per-business secret in Script Properties and
forwards it to the marketplace as `action=posPush`. See
[`../google-apps-script/Code.gs`](../google-apps-script/Code.gs) `pushToMwakete_`
and [`../js/integrations/mwakete-push.js`](../js/integrations/mwakete-push.js).

Prerequisite: the POS is already using its Google Apps Script backend (Setup →
cloud/Google backend, the `apiUrl` is set). The push rides on that same backend.

## Step 1 — Marketplace: switch the hub on and make a connection

Do this as **admin@mwakete.com** (owns the marketplace Apps Script + Sheet).

1. In the marketplace Apps Script project → **Project Settings → Script
   Properties**, set `POS_HUB` = `on`. (Deploy a new version if the hub files
   were just added — see the marketplace `docs/pos-integration-setup.md`.)
2. In the seller dashboard → **POS & Integrations → Connect a system** → name it
   (e.g. "Mwakete POS") → copy the **Connection ID** (`conn_…`) and the
   **Secret**. The secret is shown **once** — keep it safe.

## Step 2 — POS backend: store the three properties

In the POS's **own** Apps Script project (the per-business backend, owned by the
business) → **Project Settings → Script Properties**, add all three:

| Property | Value |
|---|---|
| `MWAKETE_URL` | the marketplace web-app `/exec` URL |
| `MWAKETE_CONN_ID` | the Connection ID from Step 1 (`conn_…`) |
| `MWAKETE_SECRET` | that connection's Secret from Step 1 |

The secret lives only here, never in the browser or Git. If any one is missing,
the push **fails closed** (nothing is sent).

Re-deploy the POS backend to a new version if you just added the signer.

## Step 3 — POS app: turn the push on

Set the POS setting `mwaketeHubPush` to `true` (Setup/integration screen, or the
settings store). Until this is `true`, the POS sends nothing even when Step 2 is
complete.

## Step 4 — Verify

1. In the POS, make a small test sale and let it sync.
2. In the marketplace, open **POS & Integrations** → the connection should move
   from *Waiting for first signal* to *Connected*, and the test sale should show
   under the connection's activity, with the mapped item's stock reduced.
3. If it doesn't: check the POS Setup → sync history for a push error, confirm
   all three `MWAKETE_*` properties are set, and that the sale's items carry a
   SKU/barcode or a linked marketplace variant (the hub matches by identifier,
   never by name — an unmatched line holds the whole sale).

## Notes

- **Not together with "Connect to Mwakete".** While the POS is connected to the
  store account, that sync keeps online stock right and this push is paused.
- **Only new sales.** Sales made before the switch was turned on are not sent.
- **Refunds.** A refund of a sent sale is sent as well; stock comes back online
  only when the goods were put back on the shelf.
- **Idempotent.** Each sale is pushed once (stamped `mwaketePushedAt`); the hub
  also de-dupes by sale id, so a retry after a dropped connection is safe.
- **Money honesty.** Cash is reported `paid`; card/mobile are `recorded` (not
  verified by Mwakete).
- **To switch off:** set `mwaketeHubPush` to `false` (POS) or `POS_HUB` to `off`
  (marketplace). No data is deleted.
- Full event shapes and the signature formula: the marketplace
  `docs/pos-integration-setup.md` (§2 Events).
