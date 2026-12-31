# Offline and sync

## Offline
- The service worker caches the whole app on first visit; later visits open with no internet.
- Every sale, refund, register shift, stock move and quote is written to IndexedDB first.
- Cart in progress is saved on the device (`cartDraft`) and restored after a crash. Saving only starts after the draft was read at start-up, so a slow start cannot wipe it.
- Held sales (`heldSales`) and the receipt delivery queue (`deliveryQueue`) are also on the device.

## Sync states of a record
`pending` (waiting) -> `synced` (Firestore confirmed) or `rejected` (rules refused it; it stays on the device with the reason). A record is never marked `synced` on a guess.

## How a sync run goes
1. Collect unsynced records. 2. Write each to Firestore with its own id (same id = same document, so a retry is safe: rules accept an identical re-send). 3. Mark only the ids Firestore confirmed. 4. Pull the catalogue and trade customers. 5. On failure, back off 30 s doubling to 15 min (+-25%); "Verify your email" does not back off.

## Conflicts
- Sales and other ledger records cannot conflict: each has a unique id and never changes.
- Products: the newest edit wins (`updatedAt`); removal markers (tombstones) make deletes travel. The cloud account does not share stock counts between devices; linking the tills to mwakete.com does.
- A record refused by the rules is shown as "refused by the cloud" and can be retried after fixing it.

## Stock of tills linked to mwakete.com
A sale changes the till's copy at once, also without internet. The change waits on the product (`mwaketeSend`, with its own id) and is sent when the till is online: about a second after a sale, and the till asks for news every 5 to 15 seconds. It is sent again with the same id until it is answered, and counts once. The answer brings the true count. The rule: `MWAKETE_INTEGRATION.md`.

## What is not shared
Stock between tills that are not linked to mwakete.com, cost price, pictures, the PIN, the activity log, held sales and the delivery queue.
